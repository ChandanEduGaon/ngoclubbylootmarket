const crypto = require('crypto');
const db = require('../config/database');

/**
 * Options Trade: the server is the single source of truth for the price.
 *
 * Price feed: one tick every TICK_MS, a ZERO-DRIFT random walk driven by crypto randomness: every
 * move is independent of past prices, so no strategy can predict the direction (no mean reversion,
 * no momentum; a pull toward an average made "bet back toward the average" win 62% at 30s). Only the
 * SIZE of moves varies (slow volatility regimes, for a lively chart). It NEVER looks at open trades.
 * Each tick has a sequence number `seq`.
 *   options:tick   { seq, t, p }                      to the "options" room only
 *   options:state  { ticks, tickMs, payout, durations, serverNow, open }   on join
 *   options:settled { trade }                         to user:<id>
 *
 * Trades: the player sends { direction, amount, duration }. The entry price is the server's latest
 * tick (never a client price); expiry is exactly entry_seq + duration / tick length, so settlement
 * reads the price of one exact tick. Up wins if exit > entry, Down if exit < entry; an equal price
 * is a tie and the stake is refunded.
 *
 * Money safety (same patterns as crashService): user row locked FOR UPDATE, each trade settled
 * exactly once with UPDATE … WHERE status = 'open', open trades refunded after a restart.
 */

const TICK_MS = 250;
const DURATIONS = [3, 5, 10, 15, 30];          // seconds
const PAYOUT = 1.9;                             // total return on a win (stake included)
const HISTORY_TICKS = (10 * 60 * 1000) / TICK_MS; // 10 minutes of chart history
const START_PRICE = 1000;
const VOL = 0.00035;                             // base per-tick volatility (fraction of price)
const MIN_BET = 1;
const MAX_BET = 10_000;
const MAX_OPEN_PER_USER = 10;
const ROOM = 'options';

const roundMoney = (n) => Math.round(n * 100) / 100;
const floorPay = (n) => Math.floor(n * 100 + 1e-7) / 100;
const roundPrice = (n) => Math.round(n * 10000) / 10000;

// standard normal from crypto randomness (Box-Muller)
function gauss() {
  const u = (crypto.randomInt(1, 2 ** 31) / 2 ** 31);
  const v = (crypto.randomInt(1, 2 ** 31) / 2 ** 31);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

class OptionsService {
  constructor(io) {
    this.io = io;
    this.running = false;
    this.ticks = [];       // [{ seq, t, p }], oldest first, at most HISTORY_TICKS
    this.seq = 0;
    this.price = START_PRICE;
    this.volZ = 0; // log-volatility regime (slow AR(1)); affects move size only, never direction
    this.open = new Map(); // tradeId -> trade (in memory, accepted and not settled)
    this.timer = null;
    this.startedAt = 0;
  }

  /** Never throws: a failure here must not take down the backend. */
  async start() {
    if (this.running) return;
    try {
      await this._refundStale();
    } catch (e) {
      console.error('[OPTIONS] Not started (has migration 074 been applied?):', e.message);
      return;
    }
    this.running = true;
    this.startedAt = Date.now();
    // seed some history so the chart is not empty on the first visit
    const now = Date.now();
    const seedCount = 240;
    for (let i = seedCount; i > 0; i--) this._advance(now - i * TICK_MS, false);
    this._loop();
    console.log('[OPTIONS] Price feed started');
  }

  stop() {
    this.running = false;
    clearTimeout(this.timer);
  }

  // drift-corrected tick loop
  _loop() {
    if (!this.running) return;
    const tick = this._advance(Date.now(), true);
    this._settleDue(tick).catch((e) => console.error('[OPTIONS] settle failed:', e.message));
    const next = this.startedAt + Math.ceil((Date.now() - this.startedAt + 1) / TICK_MS) * TICK_MS;
    this.timer = setTimeout(() => this._loop(), Math.max(1, next - Date.now()));
  }

  _advance(t, emit) {
    // zero-mean move; the volatility regime drifts slowly (calm and busy spells)
    this.volZ = this.volZ * 0.998 + gauss() * 0.02;
    const vol = VOL * Math.exp(Math.max(-1, Math.min(1, this.volZ)));
    this.price = roundPrice(Math.max(1, this.price * Math.exp(gauss() * vol - (vol * vol) / 2)));
    this.seq += 1;
    const tick = { seq: this.seq, t, p: this.price };
    this.ticks.push(tick);
    if (this.ticks.length > HISTORY_TICKS) this.ticks.shift();
    if (emit) this.io?.to(ROOM).emit('options:tick', tick);
    return tick;
  }

  _tickAt(seq) {
    const first = this.ticks[0];
    if (!first) return null;
    return this.ticks[seq - first.seq] || null;
  }

  /** Open trades from before a restart cannot be settled (their ticks are gone): refund them. */
  async _refundStale() {
    const [rows] = await db.pool.query(`SELECT id, user_id, amount FROM options_trades WHERE status = 'open'`);
    for (const r of rows) {
      const conn = await db.getConnection();
      try {
        await conn.beginTransaction();
        const [upd] = await conn.execute(
          `UPDATE options_trades SET status = 'refunded', settled_at = NOW(3) WHERE id = ? AND status = 'open'`, [r.id]);
        if (upd.affectedRows === 1) {
          const [u] = await conn.execute('SELECT balance FROM users WHERE id = ? FOR UPDATE', [r.user_id]);
          if (u.length) {
            const before = parseFloat(u[0].balance);
            const after = roundMoney(before + parseFloat(r.amount));
            await conn.execute('UPDATE users SET balance = ? WHERE id = ?', [after.toFixed(2), r.user_id]);
            await conn.execute(
              `INSERT INTO transactions (user_id, type, amount, balance_before, balance_after, reference_type, reference_id, description)
               VALUES (?, 'refund', ?, ?, ?, 'game_bet', ?, ?)`,
              [r.user_id, parseFloat(r.amount).toFixed(2), before.toFixed(2), after.toFixed(2), r.id, `Options trade #${r.id} interrupted — refunded`]);
          }
        }
        await conn.commit();
      } catch (e) {
        await conn.rollback();
        console.error('[OPTIONS] refund failed', r.id, e.message);
      } finally {
        conn.release();
      }
    }
    if (rows.length) console.log(`[OPTIONS] Refunded ${rows.length} interrupted trade(s)`);
  }

  // ── state ────────────────────────────────────────────────────────────────

  getState(userId = null) {
    return {
      ticks: this.ticks,
      tickMs: TICK_MS,
      payout: PAYOUT,
      durations: DURATIONS,
      minBet: MIN_BET,
      maxBet: MAX_BET,
      serverNow: Date.now(),
      running: this.running,
      open: userId ? [...this.open.values()].filter((t) => t.userId === userId).map((t) => this._view(t)) : [],
    };
  }

  _view(t) {
    return {
      id: t.id, direction: t.direction, amount: t.amount, duration: t.duration, payout: t.payout,
      entrySeq: t.entrySeq, expirySeq: t.expirySeq, entryPrice: t.entryPrice, entryAt: t.entryAt, expiryAt: t.expiryAt,
      status: t.status, exitPrice: t.exitPrice ?? null, winAmount: t.winAmount ?? 0,
    };
  }

  // ── player actions ───────────────────────────────────────────────────────

  async placeTrade(userId, input = {}) {
    if (!this.running) throw new Error('Trading is paused, try again shortly');
    const direction = input.direction === 'up' || input.direction === 'down' ? input.direction : null;
    if (!direction) throw new Error('Choose Up or Down');
    const duration = parseInt(input.duration, 10);
    if (!DURATIONS.includes(duration)) throw new Error('Invalid duration');
    const amount = roundMoney(parseFloat(input.amount));
    if (!Number.isFinite(amount) || amount < MIN_BET) throw new Error(`Minimum trade is ${MIN_BET}`);
    if (amount > MAX_BET) throw new Error(`Maximum trade is ${MAX_BET}`);
    let openCount = 0;
    for (const t of this.open.values()) if (t.userId === userId) openCount++;
    if (openCount >= MAX_OPEN_PER_USER) throw new Error(`At most ${MAX_OPEN_PER_USER} open trades at once`);

    // entry = the server's latest tick at the moment the request arrives
    const entry = this.ticks[this.ticks.length - 1];
    const expirySeq = entry.seq + (duration * 1000) / TICK_MS;
    const entryAt = entry.t;
    const expiryAt = entry.t + duration * 1000;

    const conn = await db.getConnection();
    try {
      await conn.beginTransaction();
      const [users] = await conn.execute('SELECT balance FROM users WHERE id = ? FOR UPDATE', [userId]);
      if (!users.length) throw new Error('User not found');
      const balance = parseFloat(users[0].balance);
      if (balance < amount) throw new Error('Insufficient balance');
      const newBalance = roundMoney(balance - amount);
      await conn.execute('UPDATE users SET balance = ? WHERE id = ?', [newBalance.toFixed(2), userId]);
      const [ins] = await conn.execute(
        `INSERT INTO options_trades (user_id, direction, amount, duration_s, payout, entry_seq, expiry_seq, entry_price, entry_at, expiry_at, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open')`,
        [userId, direction, amount.toFixed(2), duration, PAYOUT, entry.seq, expirySeq, entry.p.toFixed(4), new Date(entryAt), new Date(expiryAt)]);
      await conn.execute(
        `INSERT INTO transactions (user_id, type, amount, balance_before, balance_after, reference_type, reference_id, description)
         VALUES (?, 'game_bet', ?, ?, ?, 'game_bet', ?, ?)`,
        [userId, amount.toFixed(2), balance.toFixed(2), newBalance.toFixed(2), ins.insertId, `Options ${direction.toUpperCase()} ${duration}s — trade #${ins.insertId}`]);
      await conn.commit();

      const trade = {
        id: ins.insertId, userId, direction, amount, duration, payout: PAYOUT,
        entrySeq: entry.seq, expirySeq, entryPrice: entry.p, entryAt, expiryAt, status: 'open', settling: false,
      };
      this.open.set(trade.id, trade);
      this.io?.to(`user:${userId}`).emit('balance:update', { balance: newBalance });
      return { trade: this._view(trade), newBalance };
    } catch (e) {
      await conn.rollback();
      throw e;
    } finally {
      conn.release();
    }
  }

  // ── settlement ───────────────────────────────────────────────────────────

  async _settleDue(tick) {
    const due = [];
    for (const t of this.open.values()) if (!t.settling && t.expirySeq <= tick.seq) due.push(t);
    await Promise.all(due.map((t) => this._settle(t)));
  }

  async _settle(t) {
    if (t.settling) return;
    t.settling = true;
    const exitTick = this._tickAt(t.expirySeq);
    if (!exitTick) { t.settling = false; return; } // cannot happen while running; retried next tick
    const exit = exitTick.p;
    const outcome = exit === t.entryPrice ? 'tie'
      : (t.direction === 'up' ? exit > t.entryPrice : exit < t.entryPrice) ? 'won' : 'lost';
    const credit = outcome === 'won' ? floorPay(t.amount * t.payout) : outcome === 'tie' ? t.amount : 0;

    const conn = await db.getConnection();
    try {
      await conn.beginTransaction();
      const [upd] = await conn.execute(
        `UPDATE options_trades SET status = ?, exit_price = ?, win_amount = ?, settled_at = NOW(3) WHERE id = ? AND status = 'open'`,
        [outcome, exit.toFixed(4), credit.toFixed(2), t.id]);
      if (upd.affectedRows !== 1) { await conn.rollback(); this.open.delete(t.id); return; } // already settled
      let after = null;
      if (credit > 0) {
        const [u] = await conn.execute('SELECT balance FROM users WHERE id = ? FOR UPDATE', [t.userId]);
        const before = parseFloat(u[0].balance);
        after = roundMoney(before + credit);
        await conn.execute('UPDATE users SET balance = ? WHERE id = ?', [after.toFixed(2), t.userId]);
        await conn.execute(
          `INSERT INTO transactions (user_id, type, amount, balance_before, balance_after, reference_type, reference_id, description)
           VALUES (?, ?, ?, ?, ?, 'game_bet', ?, ?)`,
          [t.userId, outcome === 'won' ? 'game_win' : 'refund', credit.toFixed(2), before.toFixed(2), after.toFixed(2), t.id,
            outcome === 'won' ? `Options trade #${t.id} won` : `Options trade #${t.id} tie — stake returned`]);
      }
      if (outcome !== 'tie') {
        await conn.execute(
          `INSERT INTO game_bets (user_id, game_type, bet_amount, win_amount, multiplier, result, is_win, details)
           VALUES (?, 'options', ?, ?, ?, ?, ?, ?)`,
          [t.userId, t.amount.toFixed(2), credit.toFixed(2), outcome === 'won' ? t.payout : 0, t.direction,
            outcome === 'won' ? 1 : 0,
            JSON.stringify({ tradeId: t.id, direction: t.direction, duration: t.duration, entryPrice: t.entryPrice, exitPrice: exit })]);
      }
      await conn.commit();
      t.status = outcome;
      t.exitPrice = exit;
      t.winAmount = credit;
      this.open.delete(t.id);
      if (after != null) this.io?.to(`user:${t.userId}`).emit('balance:update', { balance: after });
      this.io?.to(`user:${t.userId}`).emit('options:settled', { trade: this._view(t) });
    } catch (e) {
      await conn.rollback();
      t.settling = false; // retried on the next tick
      console.error('[OPTIONS] settle trade failed', t.id, e.message);
    } finally {
      conn.release();
    }
  }

  async getMyTrades(userId, limit = 30) {
    const n = Math.min(100, Math.max(1, parseInt(limit, 10) || 30));
    const [rows] = await db.pool.query(
      `SELECT id, direction, amount, duration_s, payout, entry_price, exit_price, status, win_amount, entry_at, expiry_at
         FROM options_trades WHERE user_id = ? ORDER BY id DESC LIMIT ?`, [userId, n]);
    return rows;
  }
}

OptionsService.TICK_MS = TICK_MS;
OptionsService.DURATIONS = DURATIONS;
OptionsService.PAYOUT = PAYOUT;
module.exports = OptionsService;
