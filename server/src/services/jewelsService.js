const crypto = require('crypto');
const db = require('../config/database');
const { REELS, STRIP_LENGTH, FREE_SPINS, evaluateSpin } = require('../utils/jewelsRules');

/**
 * Live Casino: Jewels slot (5 reels × 3 rows, 20 fixed lines). The server is the single source of
 * truth: it draws the five reel stops (crypto RNG, every stop equally likely), settles the spin and
 * keeps the player's free spins. The client only animates the reels onto the stops it is sent.
 *
 * Maths: utils/jewelsRules.js (a copy of the client's engine/slotRules.js; tests pin RTP 96.46 %).
 * Largest possible spin: 66.25 × stake (198.75 × in free spins), measured over all 32^5 stops.
 *
 * Free spins (3+ scatters: 10 at ×3, can retrigger) are owed to the player, so they live in
 * jewels_sessions, not in memory. While a player has free spins left, every spin request plays the
 * next one at the bet that triggered it (the request's amount is ignored, nothing is debited).
 *
 * One spin = one DB transaction holding the user row (SELECT … FOR UPDATE) and then the session
 * row, so two requests from one player can never play the same free spin or overdraw.
 * No balance:update is emitted: the page shows the new balance when the reels stop, so the header
 * never gives the result away early.
 */

const MIN_BET = 1;
const MAX_BET = 1000;
const GAME = 'Jewels';
const r2 = (n) => Math.round(n * 100) / 100;

const freeState = (row) => ({
  remaining: row ? Number(row.free_remaining) : 0,
  total: row ? Number(row.free_total) : 0,
  played: row ? Number(row.free_played) : 0,
  bet: row ? parseFloat(row.free_bet) : 0,
  win: row ? parseFloat(row.free_win) : 0,
  active: !!row && Number(row.free_remaining) > 0,
});

class JewelsService {
  constructor(io) {
    this.io = io;
  }

  static get limits() {
    return { minBet: MIN_BET, maxBet: MAX_BET };
  }

  /** Free spins waiting for the player (a reload resumes them). */
  async getState(userId) {
    const [rows] = await db.pool.query('SELECT * FROM jewels_sessions WHERE user_id = ?', [userId]);
    return { free: freeState(rows[0]), limits: JewelsService.limits, freeSpins: FREE_SPINS };
  }

  _drawStops() {
    const stops = [];
    for (let r = 0; r < REELS; r++) stops.push(crypto.randomInt(STRIP_LENGTH));
    return stops;
  }

  /**
   * One spin: the next free spin if the player has any, else a paid spin of `amount`.
   * expectFree: the page is playing its free-spin series by itself; if none are left (stale page)
   * the request is refused instead of becoming a paid spin the player never asked for.
   */
  async spin(userId, amount, { drawStops, expectFree = false } = {}) {
    const conn = await db.getConnection();
    try {
      await conn.beginTransaction();
      const [users] = await conn.execute('SELECT username, balance FROM users WHERE id = ? FOR UPDATE', [userId]);
      if (!users.length) throw new Error('User not found');
      await conn.execute('INSERT IGNORE INTO jewels_sessions (user_id) VALUES (?)', [userId]);
      const [sess] = await conn.execute('SELECT * FROM jewels_sessions WHERE user_id = ? FOR UPDATE', [userId]);
      const before = freeState(sess[0]);
      const isFree = before.remaining > 0;
      if (expectFree && !isFree) {
        const err = new Error('No free spins left');
        err.free = before;
        throw err;
      }

      let bet;
      if (isFree) {
        bet = before.bet;
      } else {
        bet = r2(parseFloat(amount));
        if (!Number.isFinite(bet) || bet < MIN_BET) throw new Error(`Minimum bet is ${MIN_BET}`);
        if (bet > MAX_BET) throw new Error(`Maximum bet is ${MAX_BET.toLocaleString('en-US')}`);
      }
      const balance = parseFloat(users[0].balance);
      if (!isFree && balance < bet) throw new Error('Insufficient balance');

      const multiplier = isFree ? FREE_SPINS.multiplier : 1;
      const stops = (drawStops || (() => this._drawStops()))();
      const ev = evaluateSpin(stops, bet, multiplier);
      const win = ev.totalWin;
      const stake = isFree ? 0 : bet;
      const afterBet = r2(balance - stake);
      const after = r2(afterBet + win);
      if (stake > 0 || win > 0) await conn.execute('UPDATE users SET balance = ? WHERE id = ?', [after.toFixed(2), userId]);

      // free-spin bookkeeping (a retrigger adds to the running series)
      const next = { ...before };
      let summary = null;
      if (isFree) {
        next.remaining -= 1;
        next.played += 1;
        next.win = r2(next.win + win);
      }
      if (ev.freeSpins) {
        if (isFree) {
          next.remaining += ev.freeSpins;
          next.total += ev.freeSpins;
        } else {
          Object.assign(next, { remaining: ev.freeSpins, total: ev.freeSpins, played: 0, win: 0, bet });
        }
      }
      if (isFree && next.remaining === 0) {
        summary = { total: next.total, win: next.win, bet: next.bet };
        Object.assign(next, { remaining: 0, total: 0, played: 0, win: 0, bet: 0 });
      }
      next.active = next.remaining > 0;
      await conn.execute(
        `UPDATE jewels_sessions SET free_remaining = ?, free_total = ?, free_played = ?, free_bet = ?, free_win = ? WHERE user_id = ?`,
        [next.remaining, next.total, next.played, next.bet.toFixed(2), next.win.toFixed(2), userId]
      );

      const label = isFree
        ? `Free spin ×${multiplier}${win > 0 ? ` · ${ev.xBet.toFixed(2)}x` : ''}`
        : win > 0 ? `${ev.xBet.toFixed(2)}x` : 'No win';
      const isWin = win > stake;
      const [gb] = await conn.execute(
        `INSERT INTO game_bets (user_id, game_type, bet_amount, win_amount, multiplier, result, is_win, details)
         VALUES (?, 'jewels', ?, ?, ?, ?, ?, ?)`,
        [
          userId,
          stake.toFixed(2),
          win.toFixed(2),
          Math.min(ev.xBet, 99999999).toFixed(2),
          ev.freeSpins ? `${label} · ${ev.freeSpins} free spins` : label,
          isWin ? 1 : 0,
          JSON.stringify({
            stops, free: isFree, bet, multiplier, lines: ev.lines.length, scatters: ev.scatters, freeSpinsAwarded: ev.freeSpins,
          }),
        ]
      );
      if (stake > 0) {
        await conn.execute(
          `INSERT INTO transactions (user_id, type, amount, balance_before, balance_after, reference_type, reference_id, description)
           VALUES (?, 'game_bet', ?, ?, ?, 'game_bet', ?, ?)`,
          [userId, stake.toFixed(2), balance.toFixed(2), afterBet.toFixed(2), gb.insertId, `${GAME} spin: ${stake} Z`]
        );
      }
      if (win > 0) {
        await conn.execute(
          `INSERT INTO transactions (user_id, type, amount, balance_before, balance_after, reference_type, reference_id, description)
           VALUES (?, 'game_win', ?, ?, ?, 'game_bet', ?, ?)`,
          [userId, win.toFixed(2), afterBet.toFixed(2), after.toFixed(2), gb.insertId, `${GAME} ${isFree ? 'free spin ' : ''}win: ${win} Z`]
        );
      }
      await conn.commit();

      return {
        betId: gb.insertId,
        game_type: 'jewels',
        bet_amount: stake,
        win_amount: win,
        is_win: isWin,
        isFree,
        bet,
        multiplier,
        stops,
        lines: ev.lines,
        scatters: ev.scatters,
        scatterCells: ev.scatterCells,
        scatterWin: ev.scatterWin,
        freeSpinsAwarded: ev.freeSpins,
        xBet: ev.xBet,
        totalWin: win,
        free: next,
        freeSummary: summary,
        newBalance: after,
      };
    } catch (e) {
      await conn.rollback();
      throw e;
    } finally {
      conn.release();
    }
  }
}

module.exports = JewelsService;
