const db = require('../config/database');
const {
  RATE,
  MAX_MULTIPLIER,
  multiplierAt,
  timeForMultiplier,
  hashSeed,
  newServerSeed,
  crashPointFor,
} = require('../utils/crashMath');
const { ROUND_CODES, nextRoundId } = require('../utils/roundId');

/**
 * Crash game ("Sky Jet") — the server is the single source of truth.
 *
 * Round lifecycle:  betting (BETTING_MS) → running (until crash) → crashed (PAUSE_MS) → next
 *
 * Efficiency: the multiplier is a fixed function of time, m(t) = e^(RATE·t),
 * so the server never streams ticks. Per round it emits three small events to
 * the "crash" room only (clients join while on the game page):
 *   crash:betting { roundId, periodId, seedHash, bettingEndsAt, serverNow }
 *   crash:start   { roundId, startedAt, rate, serverNow }
 *   crash:crash   { roundId, crashPoint, serverSeed, serverNow }
 * Clients draw the curve locally from startedAt + their clock offset.
 * The bets list is pushed as a throttled snapshot (crash:bets, ≤ every 300ms).
 *
 * Fairness: the crash point is derived from a random server seed that is
 * committed (SHA-256 published) before betting and revealed after the crash.
 *
 * Money safety:
 *  - every balance change runs in a DB transaction with SELECT … FOR UPDATE;
 *  - a bet is settled with UPDATE … WHERE status = 'active' (exactly once);
 *  - a manual cash-out is valid only if the server clock is still before the
 *    crash moment — independent of when the crash timer actually fires.
 */

const BETTING_MS = 7000;
const PAUSE_MS = 3500;
const BETS_FLUSH_MS = 300;
const HISTORY_SIZE = 30;
const MIN_BET = 1;
const MAX_BET = 10_000;
const MIN_AUTO = 1.01;
const SLOTS = [0, 1];
const ROOM = 'crash';

// Money: amounts/balances round to the nearest cent (Math.floor would turn
// 2.30 into 2.29 because of binary floats); payouts floor with a tiny epsilon so
// 10 × 1.13 pays 11.30, never more than the exact product.
const roundMoney = (n) => Math.round(n * 100) / 100;
const floorPay = (n) => Math.floor(n * 100 + 1e-7) / 100;
const maskName = (name = '') => (name.length <= 2 ? `${name[0] || '*'}***` : `${name[0]}***${name[name.length - 1]}`);
const toSqlTime = (ms) => new Date(ms);

class CrashService {
  constructor(io) {
    this.io = io;
    this.running = false;
    this.round = null; // current in-memory round
    this.history = []; // [{ roundId, periodId, crashPoint }], newest first
    this.timers = { phase: null, auto: null };
    this.betsDirty = false;
    this.betsFlushTimer = null;
  }

  // ── lifecycle ────────────────────────────────────────────────────────────

  /** Never throws: a failure here must not take down the whole backend. */
  async start() {
    if (this.running) return;
    this.running = true;
    try {
      await this._recoverStaleRounds();
      const [rows] = await db.pool.query(
        `SELECT id, period_id, crash_point FROM crash_rounds WHERE status = 'crashed' ORDER BY id DESC LIMIT ?`,
        [HISTORY_SIZE]
      );
      this.history = rows.map((r) => ({ roundId: r.id, periodId: r.period_id, crashPoint: parseFloat(r.crash_point) }));
      console.log('[CRASH] Service started');
      await this._openRound();
    } catch (e) {
      this.running = false;
      console.error('[CRASH] Not started (have migrations 073 + 080 been applied?), retrying in 30 s:', e.message);
      // e.g. the migration ran after the server started: pick it up without a restart
      clearTimeout(this.timers.phase);
      this.timers.phase = setTimeout(() => this.start(), 30000);
    }
  }

  stop() {
    this.running = false;
    clearTimeout(this.timers.phase);
    clearTimeout(this.timers.auto);
    clearTimeout(this.betsFlushTimer);
  }

  /** Refund active bets of rounds interrupted by a restart. */
  async _recoverStaleRounds() {
    const [stale] = await db.pool.query(`SELECT id, period_id FROM crash_rounds WHERE status IN ('betting', 'running')`);
    for (const r of stale) {
      const conn = await db.getConnection();
      try {
        await conn.beginTransaction();
        const [bets] = await conn.execute(
          `SELECT id, user_id, amount FROM crash_bets WHERE round_id = ? AND status = 'active' FOR UPDATE`,
          [r.id]
        );
        for (const b of bets) {
          const [u] = await conn.execute('SELECT balance FROM users WHERE id = ? FOR UPDATE', [b.user_id]);
          if (!u.length) continue;
          const before = parseFloat(u[0].balance);
          const after = roundMoney(before + parseFloat(b.amount));
          await conn.execute('UPDATE users SET balance = ? WHERE id = ?', [after.toFixed(2), b.user_id]);
          await conn.execute(`UPDATE crash_bets SET status = 'refunded', settled_at = NOW(3) WHERE id = ?`, [b.id]);
          await conn.execute(
            `INSERT INTO transactions (user_id, type, amount, balance_before, balance_after, reference_type, reference_id, description)
             VALUES (?, 'refund', ?, ?, ?, 'game_bet', ?, ?)`,
            [b.user_id, parseFloat(b.amount).toFixed(2), before.toFixed(2), after.toFixed(2), b.id, `Sky Jet round ${r.period_id || `#${r.id}`} interrupted — bet refunded`]
          );
        }
        await conn.execute(`UPDATE crash_rounds SET status = 'cancelled' WHERE id = ?`, [r.id]);
        await conn.commit();
        if (bets.length) console.log(`[CRASH] Refunded ${bets.length} bet(s) from interrupted round ${r.period_id || `#${r.id}`}`);
      } catch (e) {
        await conn.rollback();
        console.error('[CRASH] Failed to recover round', r.id, e.message);
      } finally {
        conn.release();
      }
    }
  }

  async _openRound() {
    if (!this.running) return;
    try {
      const seed = newServerSeed();
      const seedHash = hashSeed(seed);
      const bettingEndsAt = Date.now() + BETTING_MS;

      // Round id players see: YYYYMMDD + 12 + daily sequence (utils/roundId.js). The crash point is
      // derived from it, so it can be verified from the id shown.
      const periodId = await nextRoundId((q, p) => db.pool.query(q, p), 'crash_rounds', ROUND_CODES.crash);
      const [res] = await db.pool.query(
        `INSERT INTO crash_rounds (period_id, seed_hash, server_seed, crash_point, status, betting_ends_at)
         VALUES (?, ?, ?, 1.00, 'betting', ?)`,
        [periodId, seedHash, seed, toSqlTime(bettingEndsAt)]
      );
      const roundId = res.insertId;
      const crashPoint = crashPointFor(seed, periodId);
      await db.pool.query('UPDATE crash_rounds SET crash_point = ? WHERE id = ?', [crashPoint.toFixed(2), roundId]);

      this.round = {
        id: roundId,
        periodId,
        seed,
        seedHash,
        crashPoint,
        status: 'betting',
        bettingEndsAt,
        startedAt: null,
        crashAt: null,
        bets: new Map(), // betId → bet
      };

      this._emit('crash:betting', { roundId, periodId, seedHash, bettingEndsAt, serverNow: Date.now() });
      this._markBetsDirty();
      this.timers.phase = setTimeout(() => this._startFlight(), BETTING_MS);
    } catch (e) {
      console.error('[CRASH] Failed to open round:', e.message);
      this.timers.phase = setTimeout(() => this._openRound(), 5000); // retry
    }
  }

  async _startFlight() {
    const r = this.round;
    if (!r || r.status !== 'betting') return;
    r.status = 'running';
    r.startedAt = Date.now();
    r.crashAt = r.startedAt + timeForMultiplier(r.crashPoint);

    db.pool
      .query(`UPDATE crash_rounds SET status = 'running', started_at = ? WHERE id = ?`, [toSqlTime(r.startedAt), r.id])
      .catch((e) => console.error('[CRASH] start update failed:', e.message));

    this._emit('crash:start', { roundId: r.id, periodId: r.periodId, startedAt: r.startedAt, rate: RATE, serverNow: Date.now() });

    this._scheduleNextAuto();
    this.timers.phase = setTimeout(() => this._crash(), Math.max(0, r.crashAt - Date.now()));
  }

  /** One timer at a time, always pointing at the next auto cash-out target below the crash point. */
  _scheduleNextAuto() {
    clearTimeout(this.timers.auto);
    const r = this.round;
    if (!r || r.status !== 'running') return;
    let next = null;
    for (const b of r.bets.values()) {
      if (b.status !== 'active' || !b.autoCashout || b.autoCashout >= r.crashPoint || b.autoFailed) continue;
      if (!next || b.autoCashout < next) next = b.autoCashout;
    }
    if (next == null) return;
    const at = r.startedAt + timeForMultiplier(next);
    this.timers.auto = setTimeout(() => this._runDueAutos(), Math.max(0, at - Date.now()));
  }

  /** Active auto cash-out bets whose target time has passed (targets are always below the crash point). */
  _dueAutos(r, now) {
    const due = [];
    for (const b of r.bets.values()) {
      if (b.status !== 'active' || b.pending || b.autoFailed || !b.autoCashout || b.autoCashout >= r.crashPoint) continue;
      if (r.startedAt + timeForMultiplier(b.autoCashout) <= now) due.push(b);
    }
    return due;
  }

  /** Auto cash-outs pay exactly their target multiplier. A failure is logged and not retried in a loop. */
  _settleAutos(bets) {
    return Promise.all(
      bets.map((b) =>
        this._settleCashout(b, b.autoCashout).catch((e) => {
          b.autoFailed = true;
          console.error('[CRASH] auto cashout failed', b.id, e.message);
        })
      )
    );
  }

  async _runDueAutos() {
    const r = this.round;
    if (!r || r.status !== 'running') return;
    await this._settleAutos(this._dueAutos(r, Date.now()));
    this._scheduleNextAuto();
  }

  async _crash() {
    const r = this.round;
    if (!r || r.status !== 'running') return;

    // 1) Collect auto cash-outs that are due (targets below the crash point)
    //    while still running, then flip to crashed and tell clients at once:
    //    screens must not keep flying while the database work runs.
    clearTimeout(this.timers.auto);
    const dueAutos = this._dueAutos(r, r.crashAt);
    r.status = 'crashed';
    const crashedAt = Date.now();
    this._emit('crash:crash', { roundId: r.id, periodId: r.periodId, crashPoint: r.crashPoint, serverSeed: r.seed, serverNow: Date.now() });
    this.history.unshift({ roundId: r.id, periodId: r.periodId, crashPoint: r.crashPoint });
    if (this.history.length > HISTORY_SIZE) this.history.length = HISTORY_SIZE;
    this.timers.phase = setTimeout(() => this._openRound(), PAUSE_MS);

    // 2) Settle those autos (cash-out validity is time-gated, so this is safe
    //    after the status flip) and wait for manual cash-outs already in flight.
    await this._settleAutos(dueAutos);
    await Promise.allSettled([...r.bets.values()].filter((b) => b.pending).map((b) => b.pending));

    // 3) Everything still active lost. Persist in one transaction.
    const lost = [...r.bets.values()].filter((b) => b.status === 'active');
    let totalWager = 0;
    let totalPayout = 0;
    for (const b of r.bets.values()) {
      if (b.status === 'refunded' || b.status === 'refunding') continue;
      totalWager += b.amount;
      totalPayout += b.winAmount || 0;
    }

    try {
      const conn = await db.getConnection();
      try {
        await conn.beginTransaction();
        await conn.execute(
          "UPDATE crash_bets SET status = 'lost', settled_at = NOW(3) WHERE round_id = ? AND status = 'active'",
          [r.id]
        );
        if (lost.length) {
          // One multi-row insert into the shared game history for all lost bets.
          const values = lost.map(() => "(?, 'crash', ?, 0, 0, ?, 0, ?)").join(', ');
          const params = lost.flatMap((b) => [
            b.userId,
            b.amount.toFixed(2),
            r.crashPoint.toFixed(2) + 'x',
            JSON.stringify({ roundId: r.id, periodId: r.periodId, betId: b.id, crashPoint: r.crashPoint, autoCashout: b.autoCashout || null }),
          ]);
          await conn.execute(
            'INSERT INTO game_bets (user_id, game_type, bet_amount, win_amount, multiplier, result, is_win, details) VALUES ' + values,
            params
          );
        }
        await conn.execute(
          "UPDATE crash_rounds SET status = 'crashed', crashed_at = ?, total_wager = ?, total_payout = ?, bet_count = ? WHERE id = ?",
          [toSqlTime(crashedAt), roundMoney(totalWager).toFixed(2), roundMoney(totalPayout).toFixed(2), r.bets.size, r.id]
        );
        await conn.commit();
      } catch (e) {
        await conn.rollback();
        throw e;
      } finally {
        conn.release();
      }
    } catch (e) {
      console.error('[CRASH] settle round failed', r.id, e.message);
    }

    for (const b of lost) b.status = 'lost';
    // Final snapshot only if this round is still the current one.
    if (this.round === r) this._markBetsDirty();
  }

  // ── player actions ───────────────────────────────────────────────────────

  async placeBet(userId, input = {}) {
    const r = this.round;
    if (!r || r.status !== 'betting' || Date.now() >= r.bettingEndsAt) {
      throw new Error('Betting is closed — wait for the next round');
    }
    const slot = parseInt(input.slot ?? 0, 10);
    if (!SLOTS.includes(slot)) throw new Error('Invalid bet slot');
    const amount = roundMoney(parseFloat(input.amount));
    if (!Number.isFinite(amount) || amount < MIN_BET) throw new Error(`Minimum bet is ${MIN_BET}`);
    if (amount > MAX_BET) throw new Error(`Maximum bet is ${MAX_BET}`);
    let autoCashout = null;
    if (input.autoCashout != null && input.autoCashout !== '') {
      autoCashout = roundMoney(parseFloat(input.autoCashout));
      if (!Number.isFinite(autoCashout) || autoCashout < MIN_AUTO || autoCashout > MAX_MULTIPLIER) {
        throw new Error(`Auto cash-out must be between ${MIN_AUTO}x and ${MAX_MULTIPLIER}x`);
      }
    }
    for (const b of r.bets.values()) {
      if (b.userId === userId && b.slot === slot && b.status !== 'refunded' && b.status !== 'refunding') {
        throw new Error('You already have a bet in this slot');
      }
    }

    const conn = await db.getConnection();
    let bet;
    try {
      await conn.beginTransaction();
      const [users] = await conn.execute('SELECT username, balance FROM users WHERE id = ? FOR UPDATE', [userId]);
      if (!users.length) throw new Error('User not found');
      const balance = parseFloat(users[0].balance);
      if (balance < amount) throw new Error('Insufficient balance');
      // The user row is locked (FOR UPDATE), so this check can't race with
      // another bet from the same player.
      const [dup] = await conn.execute(
        "SELECT id FROM crash_bets WHERE round_id = ? AND user_id = ? AND slot = ? AND status = 'active' LIMIT 1",
        [r.id, userId, slot]
      );
      if (dup.length) throw new Error('You already have a bet in this slot');
      const newBalance = roundMoney(balance - amount);

      await conn.execute('UPDATE users SET balance = ? WHERE id = ?', [newBalance.toFixed(2), userId]);
      const [ins] = await conn.execute(
        `INSERT INTO crash_bets (round_id, user_id, slot, amount, auto_cashout, status) VALUES (?, ?, ?, ?, ?, 'active')`,
        [r.id, userId, slot, amount.toFixed(2), autoCashout]
      );
      await conn.execute(
        `INSERT INTO transactions (user_id, type, amount, balance_before, balance_after, reference_type, reference_id, description)
         VALUES (?, 'game_bet', ?, ?, ?, 'game_bet', ?, ?)`,
        [userId, amount.toFixed(2), balance.toFixed(2), newBalance.toFixed(2), ins.insertId, `Sky Jet bet — round ${r.periodId || `#${r.id}`}`]
      );
      // Re-check right before committing: the round may have taken off while
      // the writes above ran. Rolling back keeps late bets out of a live flight.
      if (this.round !== r || r.status !== 'betting' || Date.now() >= r.bettingEndsAt) {
        throw new Error('Betting is closed — wait for the next round');
      }
      await conn.commit();

      bet = {
        id: ins.insertId,
        userId,
        name: maskName(users[0].username),
        slot,
        amount,
        autoCashout,
        status: 'active',
        cashoutMultiplier: null,
        winAmount: 0,
        pending: null,
      };
      // The round may have moved on while we were writing — only track it if it's still this round.
      if (this.round === r) r.bets.set(bet.id, bet);
      this.io?.to(`user:${userId}`).emit('balance:update', { balance: newBalance });
      this._markBetsDirty();
      return { bet: this._myBet(bet), roundId: r.id, newBalance };
    } catch (e) {
      await conn.rollback();
      throw e;
    } finally {
      conn.release();
    }
  }

  /** Cancel a bet while betting is still open (full refund). */
  async cancelBet(userId, betId) {
    const r = this.round;
    const b = r?.bets.get(Number(betId));
    if (!b || b.userId !== userId) throw new Error('Bet not found');
    if (r.status !== 'betting' || Date.now() >= r.bettingEndsAt) throw new Error('The round has already started');
    if (b.status !== 'active' || b.pending) throw new Error('Bet can no longer be cancelled');

    b.status = 'refunding';
    const conn = await db.getConnection();
    try {
      await conn.beginTransaction();
      const [upd] = await conn.execute(
        `UPDATE crash_bets SET status = 'refunded', settled_at = NOW(3) WHERE id = ? AND status = 'active'`,
        [b.id]
      );
      if (upd.affectedRows !== 1) throw new Error('Bet can no longer be cancelled');
      const [u] = await conn.execute('SELECT balance FROM users WHERE id = ? FOR UPDATE', [userId]);
      const before = parseFloat(u[0].balance);
      const after = roundMoney(before + b.amount);
      await conn.execute('UPDATE users SET balance = ? WHERE id = ?', [after.toFixed(2), userId]);
      await conn.execute(
        `INSERT INTO transactions (user_id, type, amount, balance_before, balance_after, reference_type, reference_id, description)
         VALUES (?, 'refund', ?, ?, ?, 'game_bet', ?, ?)`,
        [userId, b.amount.toFixed(2), before.toFixed(2), after.toFixed(2), b.id, `Sky Jet bet cancelled — round ${r.periodId || `#${r.id}`}`]
      );
      await conn.commit();
      b.status = 'refunded';
      r.bets.delete(b.id);
      this.io?.to(`user:${userId}`).emit('balance:update', { balance: after });
      this._markBetsDirty();
      return { betId: b.id, newBalance: after };
    } catch (e) {
      await conn.rollback();
      if (b.status === 'refunding') b.status = 'active';
      throw e;
    } finally {
      conn.release();
    }
  }

  /** Manual cash-out at the server's current multiplier. */
  async cashout(userId, betId) {
    const r = this.round;
    const b = r?.bets.get(Number(betId));
    if (!b || b.userId !== userId) throw new Error('Bet not found');
    if (r.status !== 'running') throw new Error('The jet is not flying');
    if (b.status !== 'active' || b.pending) throw new Error('This bet is already settled');

    // Validity is judged by the server clock vs the crash moment — not by
    // whether the crash timer has fired yet.
    const now = Date.now();
    if (now >= r.crashAt) throw new Error('Too late — it flew away');
    let m = multiplierAt(now - r.startedAt);
    if (m >= r.crashPoint) throw new Error('Too late — it flew away');
    // If an auto target was already passed, honour it (it's lower than m).
    if (b.autoCashout && b.autoCashout <= m) m = b.autoCashout;
    if (m < 1) m = 1;

    return this._settleCashout(b, m);
  }

  /** Pays out a bet exactly once. Returns the player's view of the bet. */
  _settleCashout(b, multiplier) {
    if (b.pending) return b.pending;
    const r = this.round;
    b.pending = (async () => {
      const winAmount = floorPay(b.amount * multiplier);
      const conn = await db.getConnection();
      try {
        await conn.beginTransaction();
        const [upd] = await conn.execute(
          `UPDATE crash_bets SET status = 'cashed', cashout_multiplier = ?, win_amount = ?, settled_at = NOW(3)
            WHERE id = ? AND status = 'active'`,
          [multiplier.toFixed(2), winAmount.toFixed(2), b.id]
        );
        if (upd.affectedRows !== 1) throw new Error('This bet is already settled');
        const [u] = await conn.execute('SELECT balance FROM users WHERE id = ? FOR UPDATE', [b.userId]);
        const before = parseFloat(u[0].balance);
        const after = roundMoney(before + winAmount);
        await conn.execute('UPDATE users SET balance = ? WHERE id = ?', [after.toFixed(2), b.userId]);
        const [gb] = await conn.execute(
          `INSERT INTO game_bets (user_id, game_type, bet_amount, win_amount, multiplier, result, is_win, details)
           VALUES (?, 'crash', ?, ?, ?, ?, 1, ?)`,
          [
            b.userId,
            b.amount.toFixed(2),
            winAmount.toFixed(2),
            multiplier.toFixed(2),
            `${multiplier.toFixed(2)}x`,
            JSON.stringify({ roundId: r.id, periodId: r.periodId, betId: b.id, crashPoint: r.crashPoint, autoCashout: b.autoCashout || null }),
          ]
        );
        await conn.execute(
          `INSERT INTO transactions (user_id, type, amount, balance_before, balance_after, reference_type, reference_id, description)
           VALUES (?, 'game_win', ?, ?, ?, 'game_bet', ?, ?)`,
          [b.userId, winAmount.toFixed(2), before.toFixed(2), after.toFixed(2), gb.insertId, `Sky Jet cash-out ${multiplier.toFixed(2)}x — round ${r.periodId || `#${r.id}`}`]
        );
        await conn.commit();

        b.status = 'cashed';
        b.cashoutMultiplier = multiplier;
        b.winAmount = winAmount;
        this.io?.to(`user:${b.userId}`).emit('balance:update', { balance: after });
        this.io?.to(`user:${b.userId}`).emit('crash:cashed', { betId: b.id, slot: b.slot, multiplier, winAmount, roundId: r.id });
        this._markBetsDirty();
        return { bet: this._myBet(b), newBalance: after };
      } catch (e) {
        await conn.rollback();
        throw e;
      } finally {
        conn.release();
        b.pending = null;
      }
    })();
    return b.pending;
  }

  // ── read models / broadcasting ───────────────────────────────────────────

  _emit(event, payload) {
    this.io?.to(ROOM).emit(event, payload);
  }

  _publicRound() {
    const r = this.round;
    if (!r) return null;
    return {
      roundId: r.id,
      periodId: r.periodId,
      status: r.status,
      seedHash: r.seedHash,
      bettingEndsAt: r.bettingEndsAt,
      startedAt: r.startedAt,
      rate: RATE,
      // Only revealed once crashed.
      crashPoint: r.status === 'crashed' ? r.crashPoint : null,
      serverSeed: r.status === 'crashed' ? r.seed : null,
    };
  }

  _publicBets() {
    const r = this.round;
    if (!r) return { roundId: null, bets: [], count: 0, totalWager: 0, totalWin: 0 };
    const list = [...r.bets.values()].filter((b) => b.status !== 'refunded' && b.status !== 'refunding');
    list.sort((a, b) => (b.winAmount || 0) - (a.winAmount || 0) || b.amount - a.amount);
    return {
      roundId: r.id,
      count: list.length,
      totalWager: roundMoney(list.reduce((s, b) => s + b.amount, 0)),
      totalWin: roundMoney(list.reduce((s, b) => s + (b.winAmount || 0), 0)),
      bets: list.slice(0, 100).map((b) => ({
        id: b.id,
        name: b.name,
        amount: b.amount,
        status: b.status,
        multiplier: b.cashoutMultiplier,
        win: b.winAmount || 0,
      })),
    };
  }

  _myBet(b) {
    return {
      id: b.id,
      slot: b.slot,
      amount: b.amount,
      autoCashout: b.autoCashout,
      status: b.status,
      multiplier: b.cashoutMultiplier,
      winAmount: b.winAmount || 0,
    };
  }

  /** Coalesce bets-list updates into one snapshot per BETS_FLUSH_MS. */
  _markBetsDirty() {
    this.betsDirty = true;
    if (this.betsFlushTimer) return;
    this.betsFlushTimer = setTimeout(() => {
      this.betsFlushTimer = null;
      if (!this.betsDirty) return;
      this.betsDirty = false;
      this._emit('crash:bets', this._publicBets());
    }, BETS_FLUSH_MS);
  }

  /** Full snapshot for a client joining the game page (or reconnecting). */
  getState(userId = null) {
    const r = this.round;
    const myBets = r && userId
      ? [...r.bets.values()].filter((b) => b.userId === userId && b.status !== 'refunded').map((b) => this._myBet(b))
      : [];
    return {
      serverNow: Date.now(),
      round: this._publicRound(),
      history: this.history,
      bets: this._publicBets(),
      myBets,
      limits: { minBet: MIN_BET, maxBet: MAX_BET, minAuto: MIN_AUTO, maxMultiplier: MAX_MULTIPLIER },
    };
  }

  async getMyBets(userId, limit = 20) {
    const [rows] = await db.pool.query(
      `SELECT b.id, b.round_id, r.period_id, b.amount, b.auto_cashout, b.status, b.cashout_multiplier, b.win_amount, b.created_at, r.crash_point
         FROM crash_bets b JOIN crash_rounds r ON r.id = b.round_id
        WHERE b.user_id = ? AND b.status <> 'active'
        ORDER BY b.id DESC LIMIT ?`,
      [userId, Math.min(50, Math.max(1, parseInt(limit, 10) || 20))]
    );
    return rows.map((x) => ({
      id: x.id,
      roundId: x.round_id,
      periodId: x.period_id,
      amount: parseFloat(x.amount),
      autoCashout: x.auto_cashout != null ? parseFloat(x.auto_cashout) : null,
      status: x.status,
      multiplier: x.cashout_multiplier != null ? parseFloat(x.cashout_multiplier) : null,
      winAmount: parseFloat(x.win_amount),
      crashPoint: parseFloat(x.crash_point),
      createdAt: x.created_at,
    }));
  }

  /** Fairness data for a finished round (seed is only returned once crashed). */
  async getRound(roundId) {
    const [rows] = await db.pool.query(
      `SELECT id, period_id, seed_hash, server_seed, crash_point, status, crashed_at FROM crash_rounds WHERE id = ?`,
      [roundId]
    );
    if (!rows.length) throw new Error('Round not found');
    const x = rows[0];
    const done = x.status === 'crashed';
    return {
      roundId: x.id,
      periodId: x.period_id,
      status: x.status,
      seedHash: x.seed_hash,
      serverSeed: done ? x.server_seed : null,
      crashPoint: done ? parseFloat(x.crash_point) : null,
      crashedAt: x.crashed_at,
    };
  }
}

module.exports = CrashService;
