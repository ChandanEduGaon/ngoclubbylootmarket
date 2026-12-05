const db = require('../config/database');

// Bonus module. Every amount is set by the admin in `settings` (0 = off).
//
//  Check-in (claim on a cooldown, needs one completed deposit):
//    daily / weekly / monthly: a flat amount.
//  Activity based (claim on a cooldown, amount computed from a window that
//  starts at the previous claim of the same type, at most `cooldown` hours
//  back, so two windows never overlap):
//    cashback: % of net game losses in the window, capped.
//    reload:   % of deposits completed in the window, capped; only once the
//              user has wagered at least those deposits in games in the
//              same window (stops deposit → claim → withdraw).
//  One-time:
//    milestone: a reward per lifetime wagering threshold (JSON ladder).
//    first_deposit: auto-credited by the deposit flow.
//
// Wagering = settled game stakes (game_bets), excluding pushes (a stake
// handed back, e.g. an Options Trade tie). Refunded / interrupted bets never
// reach game_bets. Lottery tickets are left out (they can be cashed out).
//
// Every claim locks the user row first, then re-reads the last claim and
// recomputes the amount under that lock, so double taps credit once.

const RECURRING_TYPES = {
  daily:   { amountKey: 'bonus_daily_amount',   cooldownKey: 'bonus_daily_cooldown_hours',   defaultCooldown: 24 },
  weekly:  { amountKey: 'bonus_weekly_amount',  cooldownKey: 'bonus_weekly_cooldown_hours',  defaultCooldown: 168 },
  monthly: { amountKey: 'bonus_monthly_amount', cooldownKey: 'bonus_monthly_cooldown_hours', defaultCooldown: 720 },
};

const ACTIVITY_TYPES = {
  cashback: {
    percentKey: 'bonus_cashback_percent', capKey: 'bonus_cashback_cap',
    minKey: 'bonus_cashback_min_loss', cooldownKey: 'bonus_cashback_cooldown_hours', defaultCooldown: 168,
  },
  reload: {
    percentKey: 'bonus_reload_percent', capKey: 'bonus_reload_cap',
    minKey: 'bonus_reload_min_deposit', cooldownKey: 'bonus_reload_cooldown_hours', defaultCooldown: 168,
  },
};

const FIRST_DEPOSIT = {
  multiplierKey: 'bonus_first_deposit_multiplier',
  capKey:        'bonus_first_deposit_cap',
};

const DEFAULT_MILESTONES = [
  { wager: 1000, reward: 10 },
  { wager: 5000, reward: 40 },
  { wager: 25000, reward: 150 },
  { wager: 100000, reward: 500 },
  { wager: 500000, reward: 2000 },
];

const CLAIMABLE_TYPES = [...Object.keys(RECURRING_TYPES), ...Object.keys(ACTIVITY_TYPES), 'milestone'];

const money = (n) => Math.floor(Number(n || 0) * 100) / 100;

class BonusError extends Error {}

class BonusService {
  constructor() {}

  // ── Settings helpers ────────────────────────────────────────────────────

  async _getSetting(key, fallback) {
    const [rows] = await db.pool.query(
      'SELECT setting_value FROM settings WHERE setting_key = ?',
      [key]
    );
    if (rows.length === 0) return fallback;
    const v = rows[0].setting_value;
    return v == null || v === '' ? fallback : v;
  }

  async _getNumberSetting(key, fallback) {
    const v = await this._getSetting(key, null);
    if (v == null) return fallback;
    const n = parseFloat(v);
    return Number.isFinite(n) ? n : fallback;
  }

  // Milestone ladder from settings; bad JSON falls back to the defaults.
  // Sorted by threshold, non-positive or duplicate thresholds dropped.
  async _getMilestones() {
    const raw = await this._getSetting('bonus_milestones', null);
    let list = DEFAULT_MILESTONES;
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) list = parsed;
      } catch {
        console.warn('[Bonus] bonus_milestones is not valid JSON, using defaults');
      }
    }
    const seen = new Set();
    return list
      .map((m) => ({ wager: Math.floor(Number(m?.wager)), reward: money(m?.reward) }))
      .filter((m) => Number.isFinite(m.wager) && m.wager > 0 && m.reward > 0 && !seen.has(m.wager) && seen.add(m.wager))
      .sort((a, b) => a.wager - b.wager)
      .slice(0, 20);
  }

  async _activityConfig(type) {
    const cfg = ACTIVITY_TYPES[type];
    const [percent, cap, min, cooldownHours] = await Promise.all([
      this._getNumberSetting(cfg.percentKey, 0),
      this._getNumberSetting(cfg.capKey, 0),
      this._getNumberSetting(cfg.minKey, 0),
      this._getNumberSetting(cfg.cooldownKey, cfg.defaultCooldown),
    ]);
    return { percent: Math.max(0, percent), cap: Math.max(0, cap), min: Math.max(0, min), cooldownHours };
  }

  // ── Queries (q = pool or a transaction connection) ─────────────────────

  async _lastClaimAt(q, userId, type) {
    const [rows] = await q.query(
      'SELECT MAX(claimed_at) AS last FROM bonus_claims WHERE user_id = ? AND type = ?',
      [userId, type]
    );
    return rows[0]?.last ? new Date(rows[0].last) : null;
  }

  async _userCreatedAt(userId) {
    const [rows] = await db.pool.query('SELECT created_at FROM users WHERE id = ?', [userId]);
    return rows[0]?.created_at ? new Date(rows[0].created_at) : null;
  }

  async _hasCompletedDeposit(q, userId) {
    const [rows] = await q.query(
      `SELECT 1 FROM zynk_orders WHERE user_id = ? AND status = 'completed' LIMIT 1`,
      [userId]
    );
    return rows.length > 0;
  }

  // Settled game stakes (pushes excluded) and net loss since `since` (or ever).
  async _gameTotals(q, userId, since = null) {
    const [rows] = await q.query(
      `SELECT COALESCE(SUM(bet_amount), 0) AS wagered,
              COALESCE(SUM(bet_amount - win_amount), 0) AS netLoss
         FROM game_bets
        WHERE user_id = ?
          AND NOT (is_win = 0 AND win_amount >= bet_amount)
          ${since ? 'AND created_at >= ?' : ''}`,
      since ? [userId, since] : [userId]
    );
    return { wagered: money(rows[0].wagered), netLoss: money(rows[0].netLoss) };
  }

  async _depositsSince(q, userId, since) {
    const [rows] = await q.query(
      `SELECT COALESCE(SUM(zynk_amount), 0) AS total
         FROM zynk_orders
        WHERE user_id = ? AND status = 'completed'
          AND COALESCE(completed_at, processed_at, created_at) >= ?`,
      [userId, since]
    );
    return money(rows[0].total);
  }

  // Window + amount for cashback / reload, read through `q`.
  async _computeActivity(q, userId, type, cfg, now = Date.now()) {
    const last = await this._lastClaimAt(q, userId, type);
    const cooldownMs = cfg.cooldownHours * 3600 * 1000;
    const nextAt = last ? last.getTime() + cooldownMs : 0;
    const windowStart = new Date(Math.max(last ? last.getTime() : 0, now - cooldownMs));

    let base = 0;
    let wagered = 0;
    let eligible;
    if (type === 'cashback') {
      const t = await this._gameTotals(q, userId, windowStart);
      base = Math.max(0, t.netLoss);
      wagered = t.wagered;
      eligible = base >= Math.max(cfg.min, 0.01);
    } else {
      base = await this._depositsSince(q, userId, windowStart);
      wagered = (await this._gameTotals(q, userId, windowStart)).wagered;
      eligible = base >= Math.max(cfg.min, 0.01) && wagered >= base;
    }
    const amount = eligible ? money(Math.min((base * cfg.percent) / 100, cfg.cap || Infinity)) : 0;
    return {
      last,
      cooldownReady: now >= nextAt,
      nextClaimAt: now >= nextAt ? null : new Date(nextAt).toISOString(),
      windowStart: windowStart.toISOString(),
      base,
      wagered,
      amount,
    };
  }

  // ── Status ──────────────────────────────────────────────────────────────

  // Weekly/monthly are gated by a full cooldown after registration so a
  // brand-new account can't grab the long-cycle bonuses on day zero. Daily
  // remains claimable immediately on signup.
  _hasRegistrationDelay(type) {
    return type === 'weekly' || type === 'monthly';
  }

  async _statusForRecurring(userId, type, hasDeposit) {
    const cfg = RECURRING_TYPES[type];
    const amount = await this._getNumberSetting(cfg.amountKey, 0);
    const cooldownHours = await this._getNumberSetting(cfg.cooldownKey, cfg.defaultCooldown);
    const last = await this._lastClaimAt(db.pool, userId, type);

    let anchor = last;
    if (!anchor && this._hasRegistrationDelay(type)) {
      anchor = await this._userCreatedAt(userId);
    }

    const cooldownReady = !anchor || Date.now() >= anchor.getTime() + cooldownHours * 3600 * 1000;
    const claimable = cooldownReady && amount > 0 && hasDeposit;

    return {
      type,
      enabled: amount > 0,
      amount,
      claimable,
      lastClaimedAt: last ? last.toISOString() : null,
      nextClaimAt: !anchor || cooldownReady
        ? null
        : new Date(anchor.getTime() + cooldownHours * 3600 * 1000).toISOString(),
      cooldownHours,
      requiresDeposit: !hasDeposit,
    };
  }

  async _statusForActivity(userId, type, hasDeposit) {
    const cfg = await this._activityConfig(type);
    const enabled = cfg.percent > 0;
    const c = enabled ? await this._computeActivity(db.pool, userId, type, cfg) : null;
    return {
      type,
      enabled,
      percent: cfg.percent,
      cap: cfg.cap,
      min: cfg.min,
      cooldownHours: cfg.cooldownHours,
      base: c?.base ?? 0,           // net loss (cashback) or deposits (reload) in the window
      wagered: c?.wagered ?? 0,     // game stakes in the window
      amount: c?.amount ?? 0,       // what a claim right now would pay
      windowStart: c?.windowStart ?? null,
      lastClaimedAt: c?.last ? c.last.toISOString() : null,
      nextClaimAt: c?.nextClaimAt ?? null,
      claimable: !!(enabled && hasDeposit && c.cooldownReady && c.amount > 0),
      requiresDeposit: !hasDeposit,
    };
  }

  async _statusForMilestones(userId, hasDeposit) {
    const tiers = await this._getMilestones();
    const { wagered } = await this._gameTotals(db.pool, userId);
    const [rows] = await db.pool.query(
      `SELECT ref FROM bonus_claims WHERE user_id = ? AND type = 'milestone'`,
      [userId]
    );
    const claimedRefs = new Set(rows.map((r) => String(r.ref)));
    return {
      type: 'milestone',
      enabled: tiers.length > 0,
      wagered,
      requiresDeposit: !hasDeposit,
      tiers: tiers.map((t) => {
        const claimed = claimedRefs.has(String(t.wager));
        const reached = wagered >= t.wager;
        return { ...t, reached, claimed, claimable: reached && !claimed && hasDeposit };
      }),
    };
  }

  async _statusForFirstDeposit(userId) {
    const [rows] = await db.pool.query(
      'SELECT first_deposit_bonus_claimed FROM users WHERE id = ?',
      [userId]
    );
    const claimed = rows.length > 0 && Number(rows[0].first_deposit_bonus_claimed) === 1;
    const multiplier = await this._getNumberSetting(FIRST_DEPOSIT.multiplierKey, 2);
    const cap = await this._getNumberSetting(FIRST_DEPOSIT.capKey, 1000);
    return {
      type: 'first_deposit',
      enabled: multiplier > 1 && cap > 0,
      claimed,
      multiplier,
      cap,
      // No user-claim action — it's auto-credited on first deposit completion.
      claimable: false,
    };
  }

  async _summary(userId) {
    const [[totals], [recent]] = await Promise.all([
      db.pool.query(
        `SELECT COALESCE(SUM(amount), 0) AS total, COUNT(*) AS count
           FROM bonus_claims WHERE user_id = ?`,
        [userId]
      ),
      db.pool.query(
        `SELECT id, type, ref, amount, claimed_at
           FROM bonus_claims WHERE user_id = ?
          ORDER BY claimed_at DESC, id DESC LIMIT 8`,
        [userId]
      ),
    ]);
    return {
      totalEarned: money(totals[0].total),
      claimCount: Number(totals[0].count || 0),
      recent: recent.map((r) => ({
        id: r.id, type: r.type, ref: r.ref, amount: money(r.amount),
        claimedAt: new Date(r.claimed_at).toISOString(),
      })),
    };
  }

  async getStatus(userId) {
    const hasDeposit = await this._hasCompletedDeposit(db.pool, userId);
    const [daily, weekly, monthly, cashback, reload, milestones, firstDeposit, summary] = await Promise.all([
      this._statusForRecurring(userId, 'daily', hasDeposit),
      this._statusForRecurring(userId, 'weekly', hasDeposit),
      this._statusForRecurring(userId, 'monthly', hasDeposit),
      this._statusForActivity(userId, 'cashback', hasDeposit),
      this._statusForActivity(userId, 'reload', hasDeposit),
      this._statusForMilestones(userId, hasDeposit),
      this._statusForFirstDeposit(userId),
      this._summary(userId),
    ]);
    return { daily, weekly, monthly, cashback, reload, milestones, firstDeposit, summary, hasDeposit };
  }

  // ── Claim flow ──────────────────────────────────────────────────────────

  async claim(userId, type, ref = null) {
    if (!CLAIMABLE_TYPES.includes(type)) throw new BonusError('Invalid bonus type');

    const conn = await db.getConnection();
    try {
      await conn.beginTransaction();

      // Lock the user row first: every claim for this user queues here.
      const [users] = await conn.execute(
        'SELECT balance, created_at FROM users WHERE id = ? FOR UPDATE',
        [userId]
      );
      if (users.length === 0) throw new BonusError('User not found');

      // Bonuses are gated on at least one completed deposit — keeps them
      // tied to real funded users instead of pure signups.
      if (!(await this._hasCompletedDeposit(conn, userId))) {
        throw new BonusError('Make at least one deposit to unlock bonus claims');
      }

      let amount;
      let claimRef = null;
      let description;
      let nextClaimAt = null;

      if (RECURRING_TYPES[type]) {
        const cfg = RECURRING_TYPES[type];
        amount = money(await this._getNumberSetting(cfg.amountKey, 0));
        const cooldownHours = await this._getNumberSetting(cfg.cooldownKey, cfg.defaultCooldown);
        if (amount <= 0) throw new BonusError('Bonus is currently disabled');

        let anchor = await this._lastClaimAt(conn, userId, type);
        if (!anchor && this._hasRegistrationDelay(type)) {
          anchor = users[0].created_at ? new Date(users[0].created_at) : null;
        }
        if (anchor && Date.now() < anchor.getTime() + cooldownHours * 3600 * 1000) {
          throw new BonusError('Bonus not yet available');
        }
        description = `${type.charAt(0).toUpperCase() + type.slice(1)} bonus`;
        nextClaimAt = new Date(Date.now() + cooldownHours * 3600 * 1000).toISOString();
      } else if (ACTIVITY_TYPES[type]) {
        const cfg = await this._activityConfig(type);
        if (cfg.percent <= 0) throw new BonusError('Bonus is currently disabled');
        const c = await this._computeActivity(conn, userId, type, cfg);
        if (!c.cooldownReady) throw new BonusError('Bonus not yet available');
        if (c.amount <= 0) {
          throw new BonusError(type === 'reload' && c.base > 0 && c.wagered < c.base
            ? 'Play through your recent deposits to unlock the reload bonus'
            : 'Nothing to claim yet');
        }
        amount = c.amount;
        description = type === 'cashback' ? `Cashback bonus (${cfg.percent}% of losses)` : `Reload bonus (${cfg.percent}% of deposits)`;
        nextClaimAt = new Date(Date.now() + cfg.cooldownHours * 3600 * 1000).toISOString();
      } else {
        // milestone
        const wager = Math.floor(Number(ref));
        const tier = (await this._getMilestones()).find((t) => t.wager === wager);
        if (!tier) throw new BonusError('Unknown milestone');
        const [done] = await conn.query(
          `SELECT 1 FROM bonus_claims WHERE user_id = ? AND type = 'milestone' AND ref = ? LIMIT 1`,
          [userId, String(wager)]
        );
        if (done.length) throw new BonusError('Milestone already claimed');
        const { wagered } = await this._gameTotals(conn, userId);
        if (wagered < tier.wager) throw new BonusError('Milestone not reached yet');
        amount = tier.reward;
        claimRef = String(wager);
        description = `Wager milestone ${wager.toLocaleString('en-IN')}`;
      }

      const balanceBefore = money(users[0].balance);
      await conn.execute('UPDATE users SET balance = balance + ? WHERE id = ?', [amount, userId]);
      const [after] = await conn.execute('SELECT balance FROM users WHERE id = ?', [userId]);
      const balanceAfter = money(after[0].balance);

      // UNIQUE (user_id, type, ref) also stops a second milestone credit.
      const [claimResult] = await conn.execute(
        'INSERT INTO bonus_claims (user_id, type, ref, amount) VALUES (?, ?, ?, ?)',
        [userId, type, claimRef, amount]
      );

      await conn.execute(
        `INSERT INTO transactions
           (user_id, type, amount, balance_before, balance_after, reference_type, reference_id, description)
         VALUES (?, 'bonus', ?, ?, ?, 'bonus', ?, ?)`,
        [userId, amount, balanceBefore.toFixed(2), balanceAfter.toFixed(2), claimResult.insertId, description]
      );

      await conn.commit();
      return { type, ref: claimRef, amount, balanceAfter, nextClaimAt };
    } catch (e) {
      await conn.rollback();
      if (e.code === 'ER_DUP_ENTRY') throw new BonusError('Milestone already claimed');
      throw e;
    } finally {
      conn.release();
    }
  }

  // ── First-deposit bonus (auto-credited from the deposit flow) ──────────

  // Idempotent: if the user already claimed (or was credited), this is a
  // no-op and returns null. Caller passes the deposit amount; bonus =
  // min(deposit * multiplier - deposit, cap)  i.e. the *extra* on top of
  // what the user already got from their deposit.
  async creditFirstDepositBonus(userId, depositAmount) {
    if (!userId || !(depositAmount > 0)) return null;

    const conn = await db.getConnection();
    try {
      await conn.beginTransaction();

      const [users] = await conn.execute(
        'SELECT balance, first_deposit_bonus_claimed FROM users WHERE id = ? FOR UPDATE',
        [userId]
      );
      if (users.length === 0) {
        await conn.rollback();
        return null;
      }
      if (Number(users[0].first_deposit_bonus_claimed) === 1) {
        await conn.rollback();
        return null;
      }

      const multiplier = await this._getNumberSetting(FIRST_DEPOSIT.multiplierKey, 2);
      const cap        = await this._getNumberSetting(FIRST_DEPOSIT.capKey, 1000);

      // "2x bonus" means total credited = 2 × deposit; the bonus *extra* on
      // top of the deposit the user already received is therefore
      // (multiplier - 1) × deposit, then capped.
      let bonusAmount = Math.max(0, (multiplier - 1) * Number(depositAmount));
      bonusAmount = Math.min(bonusAmount, cap);
      bonusAmount = Math.floor(bonusAmount * 100) / 100;

      // Mark the flag even if the bonus is zero (e.g. multiplier set to 1)
      // — we still consider the first-deposit slot consumed so we don't
      // re-evaluate on every future deposit.
      await conn.execute(
        'UPDATE users SET first_deposit_bonus_claimed = 1 WHERE id = ?',
        [userId]
      );

      if (bonusAmount <= 0) {
        await conn.commit();
        return { credited: 0, claimed: true };
      }

      const balanceBefore = parseFloat(users[0].balance);
      const balanceAfter = Math.floor((balanceBefore + bonusAmount) * 100) / 100;

      await conn.execute(
        'UPDATE users SET balance = ? WHERE id = ?',
        [balanceAfter, userId]
      );

      const [claimResult] = await conn.execute(
        `INSERT INTO bonus_claims (user_id, type, amount) VALUES (?, 'first_deposit', ?)`,
        [userId, bonusAmount]
      );

      await conn.execute(
        `INSERT INTO transactions
           (user_id, type, amount, balance_before, balance_after, reference_type, reference_id, description)
         VALUES (?, 'bonus', ?, ?, ?, 'bonus', ?, 'First deposit bonus')`,
        [userId, bonusAmount, balanceBefore.toFixed(2), balanceAfter.toFixed(2), claimResult.insertId]
      );

      await conn.commit();
      return { credited: bonusAmount, balanceAfter, claimed: true };
    } catch (e) {
      await conn.rollback();
      console.error('First-deposit bonus error:', e);
      return null;
    } finally {
      conn.release();
    }
  }
}

BonusService.BonusError = BonusError;
BonusService.CLAIMABLE_TYPES = CLAIMABLE_TYPES;
BonusService.DEFAULT_MILESTONES = DEFAULT_MILESTONES;
module.exports = BonusService;
