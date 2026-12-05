const db = require('../config/database');
const { hashSeed, newServerSeed, animSeedFor } = require('../utils/liveFair');
const { nextRoundId } = require('../utils/roundId');

/**
 * Live Casino table engine, shared by every live table game (roulette, Big Six…). The server is the
 * single source of truth: one shared table per game, run on a fixed cycle.
 *
 *   betting (bettingMs) → spinning (spinMs, the animation) → settled (resultMs) → next round
 *
 * cfg = {
 *   key        'roulette'      socket room, event prefix ("<key>:betting" …)
 *   tag        '[ROULETTE]'    log prefix
 *   name       'Roulette'      shown in transactions
 *   gameType   'roulette'      game_bets.game_type
 *   migration  '076'           named in the "not started" log
 *   roundCode  '11'            2-digit game code of the round ids (utils/roundId.js)
 *   roundsTable / betsTable    same shape for every game (see migration 076)
 *   bettingMs, spinMs, resultMs
 *   minChip, maxPerPosition, maxTotal (per player per round), maxKeys (per request)
 *   rules: {
 *     isValidKey(key)          only the game's real betting spots
 *     evaluateBets(bets, r)    → { totalBet, totalReturn, net, winners: [{ key, return }] }
 *     resultFor(seed, periodId) the outcome (utils/liveFair.drawUniform)
 *     resultLabel(r)           short text for game_bets.result / transactions
 *     payouts                  sent to clients
 *   }
 * }
 *
 * Round ids: roundId is the internal row id (bets reference it, clients send it back); periodId is
 * the round id players see, YYYYMMDD + roundCode + 4-digit daily sequence (utils/roundId.js).
 *
 * Fairness: the outcome is derived from the secret seed and the periodId when the round opens (only SHA-256(seed) is
 * published); it goes out when betting closes, the seed when the round settles.
 *
 * Socket room <key> (clients join while on the game page):
 *   <key>:betting   { roundId, periodId, seedHash, bettingEndsAt, serverNow }
 *   <key>:spin      { roundId, periodId, result, animSeed, prevResult, spinStartedAt, settleAt, serverNow }
 *   <key>:settled   { roundId, periodId, result, serverSeed, serverNow }
 *   <key>:cancelled { roundId }   (the spin could not be recorded: every bet is refunded)
 *   <key>:bets      throttled table snapshot (players + stakes, ≤ every 400 ms)
 * To one player (user:<id>): balance:update, <key>:mine { roundId, bets, total } (after each
 * bet / undo / clear) and <key>:payout { roundId, result, totalBet, totalReturn, net }.
 *
 * Money safety:
 *  - every balance change is a DB transaction holding the user row (SELECT … FOR UPDATE);
 *  - bets are accepted only while the round is betting, re-checked right before commit, and the
 *    spin waits for any bet still being written, so the settled set is exactly what was committed;
 *  - per player, actions run one at a time (in-process lock) and their stakes are re-read from
 *    the database after every change: the database, not memory, is the truth;
 *  - the outcome goes public only after the round is recorded as spinning (else: cancel + refund);
 *  - settlement touches only rows still 'active' (UPDATE … WHERE status = 'active'): exactly once,
 *    also when a settlement is resumed after a restart (betting rounds are refunded instead).
 */

const LOCK_GRACE_MS = 250; // bets arriving this close to the lock are refused (network race)
const BOARD_FLUSH_MS = 400;
const HISTORY_SIZE = 40;

const roundMoney = (n) => Math.round(n * 100) / 100;
const maskName = (name = '') => (name.length <= 2 ? `${name[0] || '*'}***` : `${name[0]}***${name[name.length - 1]}`);

class LiveTableService {
  /** @param cfg see the header comment */
  constructor(io, cfg) {
    this.io = io;
    this.cfg = cfg;
    this.running = false;
    this.round = null;
    this.history = []; // [{ roundId, periodId, result }], newest first
    this.timer = null;
    this.boardDirty = false;
    this.boardTimer = null;
    this.userLocks = new Map(); // userId → promise chain (one action at a time per player)
  }

  // ── lifecycle ────────────────────────────────────────────────────────────

  /** Never throws: a failure here must not take down the backend. */
  async start() {
    if (this.running) return;
    this.running = true;
    try {
      await this._recover();
      const [rows] = await db.pool.query(
        `SELECT id, period_id, result FROM ${this.cfg.roundsTable} WHERE status = 'settled' ORDER BY id DESC LIMIT ?`,
        [HISTORY_SIZE]
      );
      this.history = rows.map((r) => ({ roundId: r.id, periodId: r.period_id, result: r.result }));
      console.log(this.cfg.tag + ' Service started');
      await this._openRound();
    } catch (e) {
      this.running = false;
      console.error(`${this.cfg.tag} Not started (has migration ${this.cfg.migration} been applied?), retrying in 30 s:`, e.message);
      // e.g. the migration ran after the server started: pick it up without a restart
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this.start(), 30000);
    }
  }

  stop() {
    this.running = false;
    clearTimeout(this.timer);
    clearTimeout(this.boardTimer);
  }

  /**
   * After a restart: rounds still betting are cancelled and refunded (the number was never shown);
   * rounds already spinning are settled with their stored number (it was public, so refunding
   * would take a win away from its winners).
   */
  async _recover() {
    const [stale] = await db.pool.query(`SELECT id, status, result FROM ${this.cfg.roundsTable} WHERE status IN ('betting', 'spinning')`);
    for (const r of stale) {
      if (r.status === 'spinning' && r.result != null) {
        await this._settleRound(r.id, r.result, { quiet: true });
        continue;
      }
      await this._refundRound(r.id, 'interrupted');
    }
  }

  /** Cancels a round that never spun and gives every player their stakes back. */
  async _refundRound(roundId, why) {
    const [users] = await db.pool.query(
      `SELECT DISTINCT user_id FROM ${this.cfg.betsTable} WHERE round_id = ? AND status = 'active'`,
      [roundId]
    );
    for (const u of users) {
      const conn = await db.getConnection();
      try {
        await conn.beginTransaction();
        const [ur] = await conn.execute('SELECT balance FROM users WHERE id = ? FOR UPDATE', [u.user_id]);
        const [rows] = await conn.execute(
          `SELECT id, amount FROM ${this.cfg.betsTable} WHERE round_id = ? AND user_id = ? AND status = 'active' FOR UPDATE`,
          [roundId, u.user_id]
        );
        let after = null;
        if (ur.length && rows.length) {
          const total = roundMoney(rows.reduce((acc, x) => acc + parseFloat(x.amount), 0));
          const before = parseFloat(ur[0].balance);
          after = roundMoney(before + total);
          await conn.execute('UPDATE users SET balance = ? WHERE id = ?', [after.toFixed(2), u.user_id]);
          await conn.execute(
            `UPDATE ${this.cfg.betsTable} SET status = 'refunded', settled_at = NOW(3) WHERE round_id = ? AND user_id = ? AND status = 'active'`,
            [roundId, u.user_id]
          );
          await conn.execute(
            `INSERT INTO transactions (user_id, type, amount, balance_before, balance_after, reference_type, reference_id, description)
             VALUES (?, 'refund', ?, ?, ?, 'game_bet', ?, ?)`,
            [u.user_id, total.toFixed(2), before.toFixed(2), after.toFixed(2), roundId, `${this.cfg.name} round ${await this._label(roundId)} ${why} — bets refunded`]
          );
        }
        await conn.commit();
        if (after != null) this.io?.to(`user:${u.user_id}`).emit('balance:update', { balance: after });
      } catch (e) {
        await conn.rollback();
        console.error(this.cfg.tag + ' refund failed', roundId, u.user_id, e.message);
      } finally {
        conn.release();
      }
    }
    await db.pool.query(`UPDATE ${this.cfg.roundsTable} SET status = 'cancelled' WHERE id = ? AND status = 'betting'`, [roundId]);
    if (users.length) console.log(`${this.cfg.tag} Refunded ${users.length} player(s) from ${why} round #${roundId}`);
  }

  async _openRound() {
    if (!this.running) return;
    try {
      const seed = newServerSeed();
      const seedHash = hashSeed(seed);
      const bettingEndsAt = Date.now() + this.cfg.bettingMs;
      const periodId = await nextRoundId((q, p) => db.pool.query(q, p), this.cfg.roundsTable, this.cfg.roundCode);
      const [res] = await db.pool.query(
        `INSERT INTO ${this.cfg.roundsTable} (period_id, seed_hash, server_seed, status, betting_ends_at) VALUES (?, ?, ?, 'betting', ?)`,
        [periodId, seedHash, seed, new Date(bettingEndsAt)]
      );
      const roundId = res.insertId;
      // the draw is keyed on the round id players see, so they can verify it from that id
      const result = this.cfg.rules.resultFor(seed, periodId);
      const animSeed = animSeedFor(seed, periodId);
      await db.pool.query(`UPDATE ${this.cfg.roundsTable} SET result = ?, anim_seed = ? WHERE id = ?`, [result, animSeed, roundId]);

      this.round = {
        id: roundId,
        periodId,
        seed,
        seedHash,
        result,
        animSeed,
        // where the previous spin stopped: wheel games plan their path from it, so every viewer
        // (also one who joins late) starts the animation from the same position
        prevResult: this.history[0]?.result ?? null,
        status: 'betting',
        bettingEndsAt,
        spinStartedAt: null,
        settleAt: null,
        players: new Map(), // userId → { name, bets: {key: amount}, total, win }
        inFlight: new Set(), // bet writes not yet committed or rolled back
      };
      this._emit(`${this.cfg.key}:betting`, { roundId, periodId, seedHash, bettingEndsAt, serverNow: Date.now() });
      this._markBoardDirty();
      this.timer = setTimeout(() => this._spin(), this.cfg.bettingMs);
    } catch (e) {
      console.error(this.cfg.tag + ' Failed to open round:', e.message);
      this.timer = setTimeout(() => this._openRound(), 5000);
    }
  }

  async _spin() {
    const r = this.round;
    if (!r || r.status !== 'betting') return;
    r.status = 'locking'; // no new bets from here on
    // Wait for bets that passed their checks before the lock: each one re-checks the round right
    // before commit and rolls back if it is late, so after this the committed set is final.
    await Promise.allSettled([...r.inFlight]);
    // The number must not go public unless the round is recorded as spinning: a restart would
    // otherwise refund a round whose winners had already seen their number.
    let saved = false;
    for (let attempt = 0; attempt < 3 && !saved; attempt++) {
      try {
        await db.pool.query(`UPDATE ${this.cfg.roundsTable} SET status = 'spinning', spin_started_at = ? WHERE id = ?`, [new Date(), r.id]);
        saved = true;
      } catch (e) {
        console.error(`${this.cfg.tag} spin update failed (attempt ${attempt + 1})`, r.id, e.message);
        await new Promise((ok) => setTimeout(ok, 300));
      }
    }
    if (!saved) {
      r.status = 'cancelled';
      this._emit(`${this.cfg.key}:cancelled`, { roundId: r.id, periodId: r.periodId, serverNow: Date.now() });
      await this._refundRound(r.id, 'cancelled').catch((e) => console.error(this.cfg.tag + ' cancel refund failed', r.id, e.message));
      this.timer = setTimeout(() => this._openRound(), this.cfg.resultMs);
      return;
    }
    r.status = 'spinning'; // the number becomes visible (getState) only from here
    r.spinStartedAt = Date.now();
    r.settleAt = r.spinStartedAt + this.cfg.spinMs;
    this._emit(`${this.cfg.key}:spin`, {
      roundId: r.id,
      periodId: r.periodId,
      result: r.result,
      animSeed: r.animSeed,
      prevResult: r.prevResult,
      spinStartedAt: r.spinStartedAt,
      settleAt: r.settleAt,
      serverNow: Date.now(),
    });
    this._markBoardDirty();
    this.timer = setTimeout(() => this._finishRound(), this.cfg.spinMs);
  }

  async _finishRound() {
    const r = this.round;
    if (!r || r.status !== 'spinning') return;
    await this._settleRound(r.id, r.result);
    r.status = 'settled';
    this.history.unshift({ roundId: r.id, periodId: r.periodId, result: r.result });
    if (this.history.length > HISTORY_SIZE) this.history.length = HISTORY_SIZE;
    this._emit(`${this.cfg.key}:settled`, { roundId: r.id, periodId: r.periodId, result: r.result, serverSeed: r.seed, serverNow: Date.now() });
    this._markBoardDirty();
    this.timer = setTimeout(() => this._openRound(), this.cfg.resultMs);
  }

  /** Pays every player of a round from the database rows. Safe to run more than once. */
  async _settleRound(roundId, result, { quiet = false } = {}) {
    const [users] = await db.pool.query(
      `SELECT DISTINCT user_id FROM ${this.cfg.betsTable} WHERE round_id = ? AND status = 'active'`,
      [roundId]
    );
    let wager = 0;
    let payout = 0;
    for (const u of users) {
      try {
        const out = await this._settlePlayer(roundId, u.user_id, result);
        if (!out) continue;
        wager += out.totalBet;
        payout += out.totalReturn;
        const p = this.round?.id === roundId ? this.round.players.get(u.user_id) : null;
        if (p) p.win = out.totalReturn;
        if (!quiet) {
          this.io?.to(`user:${u.user_id}`).emit('balance:update', { balance: out.newBalance });
          this.io?.to(`user:${u.user_id}`).emit(`${this.cfg.key}:payout`, {
            roundId, result, totalBet: out.totalBet, totalReturn: out.totalReturn, net: out.net,
          });
        }
      } catch (e) {
        console.error(this.cfg.tag + ' settle player failed', roundId, u.user_id, e.message);
      }
    }
    try {
      // Totals over everything settled for the round (also correct after a resumed settlement).
      const [[t]] = await db.pool.query(
        `SELECT COALESCE(SUM(amount), 0) AS wager, COALESCE(SUM(win_amount), 0) AS payout, COUNT(DISTINCT user_id) AS players
           FROM ${this.cfg.betsTable} WHERE round_id = ? AND status IN ('won', 'lost')`,
        [roundId]
      );
      await db.pool.query(
        `UPDATE ${this.cfg.roundsTable} SET status = 'settled', settled_at = NOW(3), total_wager = ?, total_payout = ?, player_count = ? WHERE id = ?`,
        [parseFloat(t.wager).toFixed(2), parseFloat(t.payout).toFixed(2), t.players, roundId]
      );
    } catch (e) {
      console.error(this.cfg.tag + ' round totals failed', roundId, e.message);
    }
    if (users.length) console.log(`${this.cfg.tag} Round #${roundId} → ${result}: ${users.length} player(s), wager ${roundMoney(wager)}, paid ${roundMoney(payout)}`);
  }

  async _settlePlayer(roundId, userId, result) {
    const conn = await db.getConnection();
    try {
      await conn.beginTransaction();
      const [ur] = await conn.execute('SELECT balance FROM users WHERE id = ? FOR UPDATE', [userId]);
      const [rows] = await conn.execute(
        `SELECT id, bet_key, amount FROM ${this.cfg.betsTable} WHERE round_id = ? AND user_id = ? AND status = 'active' FOR UPDATE`,
        [roundId, userId]
      );
      if (!ur.length || !rows.length) {
        await conn.commit();
        return null;
      }
      const bets = {};
      for (const x of rows) bets[x.bet_key] = parseFloat(x.amount);
      const ev = this.cfg.rules.evaluateBets(bets, result);
      const winByKey = new Map(ev.winners.map((w) => [w.key, w.return]));
      for (const x of rows) {
        const win = winByKey.get(x.bet_key) || 0;
        await conn.execute(
          `UPDATE ${this.cfg.betsTable} SET status = ?, win_amount = ?, settled_at = NOW(3) WHERE id = ? AND status = 'active'`,
          [win > 0 ? 'won' : 'lost', win.toFixed(2), x.id]
        );
      }
      const before = parseFloat(ur[0].balance);
      const after = roundMoney(before + ev.totalReturn);
      const multiplier = ev.totalBet > 0 ? ev.totalReturn / ev.totalBet : 0;
      const [gb] = await conn.execute(
        `INSERT INTO game_bets (user_id, game_type, bet_amount, win_amount, multiplier, result, is_win, details)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          userId,
          this.cfg.gameType,
          ev.totalBet.toFixed(2),
          ev.totalReturn.toFixed(2),
          multiplier.toFixed(2),
          this.cfg.rules.resultLabel(result),
          ev.totalReturn > ev.totalBet ? 1 : 0,
          JSON.stringify({ roundId, periodId: await this._label(roundId), result, bets }),
        ]
      );
      if (ev.totalReturn > 0) {
        await conn.execute('UPDATE users SET balance = ? WHERE id = ?', [after.toFixed(2), userId]);
        await conn.execute(
          `INSERT INTO transactions (user_id, type, amount, balance_before, balance_after, reference_type, reference_id, description)
           VALUES (?, 'game_win', ?, ?, ?, 'game_bet', ?, ?)`,
          [userId, ev.totalReturn.toFixed(2), before.toFixed(2), after.toFixed(2), gb.insertId, `${this.cfg.name} win on ${this.cfg.rules.resultLabel(result)} — round ${await this._label(roundId)}`]
        );
      }
      await conn.commit();
      return { ...ev, newBalance: after };
    } catch (e) {
      await conn.rollback();
      throw e;
    } finally {
      conn.release();
    }
  }

  /** The round id players see (period id), from memory or the database; '#<row id>' for old rounds. */
  async _label(roundId) {
    if (this.round?.id === roundId && this.round.periodId) return this.round.periodId;
    const h = this.history.find((x) => x.roundId === roundId);
    if (h?.periodId) return h.periodId;
    try {
      const [rows] = await db.pool.query(`SELECT period_id FROM ${this.cfg.roundsTable} WHERE id = ?`, [roundId]);
      if (rows[0]?.period_id) return rows[0].period_id;
    } catch { /* label only */ }
    return `#${roundId}`;
  }

  // ── player actions ───────────────────────────────────────────────────────

  /** Runs fn with this player's actions serialised (a double-tap can't interleave two writes). */
  _withUserLock(userId, fn) {
    const prev = this.userLocks.get(userId) || Promise.resolve();
    const next = prev.catch(() => {}).then(fn);
    const tail = next.catch(() => {});
    this.userLocks.set(userId, tail);
    tail.then(() => { if (this.userLocks.get(userId) === tail) this.userLocks.delete(userId); });
    return next;
  }

  _assertBetting(r, roundId) {
    if (!r || r.status !== 'betting' || Date.now() >= r.bettingEndsAt - LOCK_GRACE_MS) {
      throw new Error('Betting is closed — wait for the next round');
    }
    if (roundId != null && Number(roundId) !== r.id) throw new Error('That round has ended — wait for the next round');
  }

  /** Validates a { key: amount } map from the client. */
  _parseBets(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('No bets');
    const entries = Object.entries(input);
    if (!entries.length) throw new Error('No bets');
    if (entries.length > this.cfg.maxKeys) throw new Error('Too many positions');
    const bets = {};
    let total = 0;
    for (const [key, raw] of entries) {
      if (!this.cfg.rules.isValidKey(key)) throw new Error('Invalid bet position');
      const amount = roundMoney(parseFloat(raw));
      if (!Number.isFinite(amount) || amount < this.cfg.minChip) throw new Error(`Minimum chip is ${this.cfg.minChip}`);
      if (amount > this.cfg.maxPerPosition) throw new Error(`Position limit is ${this.cfg.maxPerPosition}`);
      bets[key] = amount;
      total += amount;
    }
    return { bets, total: roundMoney(total) };
  }

  /** Tracks an in-flight write so the spin waits for it. */
  _track(r, promise) {
    r.inFlight.add(promise);
    promise.finally(() => r.inFlight.delete(promise)).catch(() => {});
    return promise;
  }

  async _readMine(conn, roundId, userId) {
    const [rows] = await conn.execute(
      `SELECT bet_key, amount FROM ${this.cfg.betsTable} WHERE round_id = ? AND user_id = ? AND status = 'active'`,
      [roundId, userId]
    );
    const bets = {};
    let total = 0;
    for (const x of rows) {
      bets[x.bet_key] = parseFloat(x.amount);
      total += parseFloat(x.amount);
    }
    return { bets, total: roundMoney(total) };
  }

  _remember(r, userId, username, mine) {
    let p = r.players.get(userId);
    if (!p) {
      p = { name: maskName(username || ''), bets: {}, total: 0, win: null };
      r.players.set(userId, p);
    }
    if (username) p.name = maskName(username);
    p.bets = mine.bets;
    p.total = mine.total;
    if (!p.total) r.players.delete(userId);
    this._markBoardDirty();
    this.io?.to(`user:${userId}`).emit(`${this.cfg.key}:mine`, { roundId: r.id, bets: mine.bets, total: mine.total });
  }

  /** Adds chips: { roundId?, bets: { key: amount } }. Returns the player's whole layout. */
  placeBets(userId, input = {}) {
    const r = this.round;
    this._assertBetting(r, input.roundId);
    const { bets, total } = this._parseBets(input.bets);
    return this._withUserLock(userId, () => this._track(r, this._placeBets(r, userId, bets, total)));
  }

  async _placeBets(r, userId, bets, total) {
    this._assertBetting(r);
    const conn = await db.getConnection();
    try {
      await conn.beginTransaction();
      const [users] = await conn.execute('SELECT username, balance FROM users WHERE id = ? FOR UPDATE', [userId]);
      if (!users.length) throw new Error('User not found');
      const balance = parseFloat(users[0].balance);
      if (balance < total) throw new Error('Insufficient balance');

      const current = await this._readMine(conn, r.id, userId);
      if (roundMoney(current.total + total) > this.cfg.maxTotal) throw new Error(`Table limit is ${this.cfg.maxTotal} per round`);
      for (const [key, amount] of Object.entries(bets)) {
        if (roundMoney((current.bets[key] || 0) + amount) > this.cfg.maxPerPosition) {
          throw new Error(`Position limit is ${this.cfg.maxPerPosition}`);
        }
      }

      const after = roundMoney(balance - total);
      await conn.execute('UPDATE users SET balance = ? WHERE id = ?', [after.toFixed(2), userId]);
      for (const [key, amount] of Object.entries(bets)) {
        await conn.execute(
          `INSERT INTO ${this.cfg.betsTable} (round_id, user_id, bet_key, amount, status) VALUES (?, ?, ?, ?, 'active')
           ON DUPLICATE KEY UPDATE amount = amount + ?`,
          [r.id, userId, key, amount.toFixed(2), amount.toFixed(2)]
        );
      }
      await conn.execute(
        `INSERT INTO transactions (user_id, type, amount, balance_before, balance_after, reference_type, reference_id, description)
         VALUES (?, 'game_bet', ?, ?, ?, 'game_bet', ?, ?)`,
        [userId, total.toFixed(2), balance.toFixed(2), after.toFixed(2), r.id, `${this.cfg.name} bet — round ${r.periodId || `#${r.id}`}`]
      );
      const mine = await this._readMine(conn, r.id, userId);
      // Re-check right before committing: late bets roll back instead of joining a spun round.
      if (this.round !== r || r.status !== 'betting' || Date.now() >= r.bettingEndsAt) {
        throw new Error('Betting is closed — wait for the next round');
      }
      await conn.commit();
      this._remember(r, userId, users[0].username, mine);
      this.io?.to(`user:${userId}`).emit('balance:update', { balance: after });
      return { roundId: r.id, bets: mine.bets, total: mine.total, placed: total, newBalance: after };
    } catch (e) {
      await conn.rollback();
      throw e;
    } finally {
      conn.release();
    }
  }

  /** Takes back chips: { roundId, bets: { key: amount } } (the client's last tap). Refunds them. */
  undo(userId, input = {}) {
    const r = this.round;
    this._assertBetting(r, input.roundId);
    const { bets } = this._parseBets(input.bets);
    return this._withUserLock(userId, () => this._track(r, this._refund(r, userId, 'undo', bets)));
  }

  /** Takes back all of the player's chips this round (refund). */
  clear(userId, input = {}) {
    const r = this.round;
    this._assertBetting(r, input.roundId);
    return this._withUserLock(userId, () => this._track(r, this._refund(r, userId, 'clear')));
  }

  async _refund(r, userId, mode, take = null) {
    this._assertBetting(r);
    const conn = await db.getConnection();
    try {
      await conn.beginTransaction();
      const [users] = await conn.execute('SELECT username, balance FROM users WHERE id = ? FOR UPDATE', [userId]);
      if (!users.length) throw new Error('User not found');
      const current = await this._readMine(conn, r.id, userId);
      let refund = 0;
      if (mode === 'clear') {
        refund = current.total;
        await conn.execute(`DELETE FROM ${this.cfg.betsTable} WHERE round_id = ? AND user_id = ? AND status = 'active'`, [r.id, userId]);
      } else {
        for (const [key, amount] of Object.entries(take)) {
          const [upd] = await conn.execute(
            `UPDATE ${this.cfg.betsTable} SET amount = amount - ? WHERE round_id = ? AND user_id = ? AND bet_key = ? AND status = 'active' AND amount >= ?`,
            [amount.toFixed(2), r.id, userId, key, amount.toFixed(2)]
          );
          if (upd.affectedRows !== 1) throw new Error('Nothing to undo');
          refund += amount;
        }
        await conn.execute(`DELETE FROM ${this.cfg.betsTable} WHERE round_id = ? AND user_id = ? AND status = 'active' AND amount <= 0`, [r.id, userId]);
      }
      refund = roundMoney(refund);
      if (refund <= 0) throw new Error('No bets to take back');
      const before = parseFloat(users[0].balance);
      const after = roundMoney(before + refund);
      await conn.execute('UPDATE users SET balance = ? WHERE id = ?', [after.toFixed(2), userId]);
      await conn.execute(
        `INSERT INTO transactions (user_id, type, amount, balance_before, balance_after, reference_type, reference_id, description)
         VALUES (?, 'refund', ?, ?, ?, 'game_bet', ?, ?)`,
        [userId, refund.toFixed(2), before.toFixed(2), after.toFixed(2), r.id, `${this.cfg.name} bet ${mode === 'clear' ? 'cleared' : 'undone'} — round ${r.periodId || `#${r.id}`}`]
      );
      const mine = await this._readMine(conn, r.id, userId);
      if (this.round !== r || r.status !== 'betting' || Date.now() >= r.bettingEndsAt) {
        throw new Error('Betting is closed — wait for the next round');
      }
      await conn.commit();
      this._remember(r, userId, users[0].username, mine);
      this.io?.to(`user:${userId}`).emit('balance:update', { balance: after });
      return { roundId: r.id, bets: mine.bets, total: mine.total, refunded: refund, newBalance: after };
    } catch (e) {
      await conn.rollback();
      throw e;
    } finally {
      conn.release();
    }
  }

  // ── read models / broadcasting ───────────────────────────────────────────

  _emit(event, payload) {
    this.io?.to(this.cfg.key).emit(event, payload);
  }

  _publicRound() {
    const r = this.round;
    if (!r) return null;
    const shown = r.status === 'spinning' || r.status === 'settled';
    return {
      roundId: r.id,
      periodId: r.periodId,
      status: r.status === 'locking' ? 'betting' : r.status,
      seedHash: r.seedHash,
      bettingEndsAt: r.bettingEndsAt,
      spinStartedAt: r.spinStartedAt,
      settleAt: r.settleAt,
      result: shown ? r.result : null,
      animSeed: shown ? r.animSeed : null,
      prevResult: r.prevResult,
      serverSeed: r.status === 'settled' ? r.seed : null,
    };
  }

  _publicBoard() {
    const r = this.round;
    if (!r) return { roundId: null, players: [], count: 0, totalWager: 0 };
    const list = [...r.players.values()].filter((p) => p.total > 0);
    list.sort((a, b) => (b.win || 0) - (a.win || 0) || b.total - a.total);
    return {
      roundId: r.id,
      count: list.length,
      totalWager: roundMoney(list.reduce((s, p) => s + p.total, 0)),
      players: list.slice(0, 100).map((p, i) => ({
        id: `${r.id}-${i}`,
        name: p.name,
        amount: p.total,
        positions: Object.keys(p.bets).length,
        win: p.win,
      })),
    };
  }

  _markBoardDirty() {
    this.boardDirty = true;
    if (this.boardTimer) return;
    this.boardTimer = setTimeout(() => {
      this.boardTimer = null;
      if (!this.boardDirty) return;
      this.boardDirty = false;
      this._emit(`${this.cfg.key}:bets`, this._publicBoard());
    }, BOARD_FLUSH_MS);
  }

  /** Full snapshot for a client joining the page (or reconnecting). */
  getState(userId = null) {
    const r = this.round;
    const p = r && userId ? r.players.get(userId) : null;
    return {
      serverNow: Date.now(),
      round: this._publicRound(),
      history: this.history,
      board: this._publicBoard(),
      mine: { roundId: r?.id ?? null, bets: p ? p.bets : {}, total: p ? p.total : 0 },
      limits: { minChip: this.cfg.minChip, maxPerPosition: this.cfg.maxPerPosition, maxTotal: this.cfg.maxTotal },
      timing: { bettingMs: this.cfg.bettingMs, spinMs: this.cfg.spinMs, resultMs: this.cfg.resultMs },
      payouts: this.cfg.rules.payouts,
    };
  }

  /** The player's finished rounds (one line per round). */
  async getMyRounds(userId, limit = 30) {
    const [rows] = await db.pool.query(
      `SELECT b.round_id, r.period_id, SUM(b.amount) AS amount, SUM(b.win_amount) AS win, COUNT(*) AS positions,
              MAX(b.status = 'refunded') AS refunded, r.result, MAX(b.settled_at) AS settled_at
         FROM ${this.cfg.betsTable} b JOIN ${this.cfg.roundsTable} r ON r.id = b.round_id
        WHERE b.user_id = ? AND b.status IN ('won', 'lost', 'refunded')
        GROUP BY b.round_id, r.period_id, r.result
        ORDER BY b.round_id DESC LIMIT ?`,
      [userId, Math.min(50, Math.max(1, parseInt(limit, 10) || 30))]
    );
    return rows.map((x) => ({
      roundId: x.round_id,
      periodId: x.period_id,
      amount: parseFloat(x.amount),
      win: parseFloat(x.win),
      positions: Number(x.positions),
      refunded: !!Number(x.refunded),
      result: x.result,
      settledAt: x.settled_at,
    }));
  }

  /** Fairness data for a round (the seed only once the round has settled). */
  async getRound(roundId) {
    const [rows] = await db.pool.query(
      `SELECT id, period_id, seed_hash, server_seed, result, anim_seed, status, settled_at FROM ${this.cfg.roundsTable} WHERE id = ?`,
      [roundId]
    );
    if (!rows.length) throw new Error('Round not found');
    const x = rows[0];
    const done = x.status === 'settled';
    const shown = done || x.status === 'spinning';
    return {
      roundId: x.id,
      periodId: x.period_id,
      status: x.status,
      seedHash: x.seed_hash,
      serverSeed: done ? x.server_seed : null,
      result: shown ? x.result : null,
      settledAt: x.settled_at,
    };
  }
}

module.exports = LiveTableService;
