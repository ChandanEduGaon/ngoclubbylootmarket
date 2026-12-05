'use strict';

// Deposits: the single owner of every deposit (zynk_orders row).
//
// Deposits are AMOUNT-based and MANUAL. The admin sets the options on the
// Payments page (settings keys deposit_min_amount / deposit_max_amount /
// deposit_presets) and the receiving accounts (payment_accounts). The user
// taps a preset or types any whole-rupee amount in [min, max], pays to the
// shown UPI / bank / crypto account and submits the reference (UTR / TxID).
// An admin verifies it on the Deposits page.
//
// Lifecycle (status column):
//
//   awaiting_approval ──admin approve──▶ completed   (balance credited)
//                     ├─admin reject───▶ rejected
//                     └─user cancel────▶ failed      (failure_reason = Cancelled by user)
//
// Rules every path follows:
//  - A transition is a guarded UPDATE (`WHERE status IN (...)`) inside a
//    transaction with the order row locked, so two admins (or an admin and a
//    user cancel) can never both win, and nothing is credited twice.
//  - Balances move with `balance = balance + ?` under a row lock, and the
//    ledger row's before / after match what was applied.
//  - Every transition is written to deposit_events (who, from, to).
//  - Side effects (referral commission, first-deposit bonus, unfreeze,
//    notification, socket balance push) run once, after commit, in one place,
//    and can never roll back a credited deposit.
//  - The client never decides an order's status; the amount is re-validated
//    against the admin's options on the server.

const db = require('../config/database');

const METHODS = ['upi', 'bank', 'crypto_btc', 'crypto_eth', 'crypto_usdt'];
// Legacy rows created by the removed package / gateway flows may still be
// 'pending'; admins can approve or reject those too.
const OPEN_STATUSES = ['pending', 'awaiting_approval'];

// Deposits a user may have waiting at once.
const MAX_OPEN_ORDERS = 3;

const DEFAULT_CONFIG = {
  minAmount: 100,
  maxAmount: 100000,
  presets: [100, 500, 1000, 2000, 5000, 10000],
};
const MAX_PRESETS = 12;
// zynk_orders.zynk_amount is INT; keep well inside it.
const HARD_MAX_AMOUNT = 10000000;

class DepositError extends Error {
  constructor(message, httpStatus = 400, code = 'DEPOSIT_ERROR') {
    super(message);
    this.httpStatus = httpStatus;
    this.code = code;
  }
}

function toWholeAmount(v) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.floor(n) : NaN;
}

function placeholders(list) {
  return list.map(() => '?').join(',');
}

class DepositService {
  constructor(io = null) {
    this.io = io;
    this.deps = {};
  }

  // referralService, bonusService, notificationService, telegramDashService
  setDeps(deps) {
    this.deps = { ...this.deps, ...deps };
  }

  // ───────────────────────── options (admin-set) ────────────────────────────

  async getConfig() {
    const [rows] = await db.pool.query(
      `SELECT setting_key, setting_value FROM settings
        WHERE setting_key IN ('deposit_min_amount', 'deposit_max_amount', 'deposit_presets')`
    );
    const map = Object.fromEntries(rows.map((r) => [r.setting_key, r.setting_value]));

    let minAmount = toWholeAmount(map.deposit_min_amount);
    let maxAmount = toWholeAmount(map.deposit_max_amount);
    if (!(minAmount >= 1)) minAmount = DEFAULT_CONFIG.minAmount;
    if (!(maxAmount >= minAmount)) maxAmount = Math.max(minAmount, DEFAULT_CONFIG.maxAmount);

    let presets = DEFAULT_CONFIG.presets;
    try {
      const parsed = JSON.parse(map.deposit_presets || 'null');
      if (Array.isArray(parsed)) presets = parsed;
    } catch (_) { /* keep defaults */ }
    presets = [...new Set(presets.map(toWholeAmount))]
      .filter((n) => n >= minAmount && n <= maxAmount)
      .sort((a, b) => a - b)
      .slice(0, MAX_PRESETS);

    return { minAmount, maxAmount, presets };
  }

  // Validates and stores the admin's deposit options. Returns the saved config.
  async saveConfig({ minAmount, maxAmount, presets }) {
    const min = Number(minAmount);
    const max = Number(maxAmount);
    if (!Number.isInteger(min) || min < 1) throw new DepositError('Minimum deposit must be a whole amount of at least 1');
    if (!Number.isInteger(max) || max < min) throw new DepositError('Maximum deposit must be a whole amount, at least the minimum');
    if (max > HARD_MAX_AMOUNT) throw new DepositError(`Maximum deposit cannot exceed ${HARD_MAX_AMOUNT}`);
    if (!Array.isArray(presets)) throw new DepositError('Options must be a list of amounts');

    const nums = presets.map(Number);
    if (nums.some((n) => !Number.isInteger(n) || n < 1)) {
      throw new DepositError('Every option must be a whole amount of at least 1');
    }
    const clean = [...new Set(nums)].sort((a, b) => a - b);
    const outside = clean.filter((n) => n < min || n > max);
    if (outside.length) {
      throw new DepositError(`Options must be between the minimum and maximum (check ${outside.join(', ')})`);
    }
    if (clean.length > MAX_PRESETS) throw new DepositError(`At most ${MAX_PRESETS} options`);

    const values = [
      ['deposit_min_amount', String(min), 'Deposit: minimum amount per deposit (INR)'],
      ['deposit_max_amount', String(max), 'Deposit: maximum amount per deposit (INR)'],
      ['deposit_presets', JSON.stringify(clean), 'Deposit: quick amount options shown to users (JSON array, INR)'],
    ];
    for (const [key, value, description] of values) {
      await db.pool.query(
        `INSERT INTO settings (setting_key, setting_value, description) VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)`,
        [key, value, description]
      );
    }
    return this.getConfig();
  }

  async validateAmount(rawAmount) {
    const config = await this.getConfig();
    const amount = Number(rawAmount);
    if (!Number.isInteger(amount)) throw new DepositError('Enter a whole amount');
    if (amount < config.minAmount) throw new DepositError(`Minimum deposit is ₹${config.minAmount}`);
    if (amount > config.maxAmount) throw new DepositError(`Maximum deposit is ₹${config.maxAmount}`);
    return amount;
  }

  // ───────────────────────── create (user) ──────────────────────────────────

  async _findByIdempotencyKey(userId, key) {
    if (!key) return null;
    const [rows] = await db.pool.query(
      'SELECT * FROM zynk_orders WHERE user_id = ? AND idempotency_key = ? LIMIT 1',
      [userId, key]
    );
    return rows[0] || null;
  }

  // The user has paid to one of our accounts and submits the reference.
  // Returns { order, created }. A retried request with the same
  // Idempotency-Key returns the first order instead of a duplicate.
  async createDeposit({ userId, amount, method, accountId, reference, idempotencyKey }) {
    const existing = await this._findByIdempotencyKey(userId, idempotencyKey);
    if (existing) return { order: existing, created: false };

    if (!METHODS.includes(method)) throw new DepositError('Invalid payment method');
    const value = await this.validateAmount(amount);
    const ref = String(reference || '').trim().slice(0, 100);
    if (ref.length < 4) throw new DepositError('Enter a valid payment reference');

    const conn = await db.getConnection();
    try {
      await conn.beginTransaction();

      // Lock the user row so the open-deposit cap and the duplicate-reference
      // check can't be raced by parallel submits.
      await conn.execute('SELECT id FROM users WHERE id = ? FOR UPDATE', [userId]);

      // Re-check under the lock: a concurrent submit with the same key may have
      // just committed; return its deposit instead of a duplicate-reference error.
      if (idempotencyKey) {
        const [same] = await conn.execute(
          'SELECT * FROM zynk_orders WHERE user_id = ? AND idempotency_key = ? LIMIT 1',
          [userId, idempotencyKey]
        );
        if (same.length) {
          await conn.rollback();
          return { order: same[0], created: false };
        }
      }

      // Only deposits waiting for an admin count. Legacy unpaid 'pending' rows
      // (removed package / gateway flows) must never block a user.
      const [[open]] = await conn.execute(
        `SELECT COUNT(*) AS n FROM zynk_orders
          WHERE user_id = ? AND status = 'awaiting_approval'`,
        [userId]
      );
      if (Number(open.n) >= MAX_OPEN_ORDERS) {
        throw new DepositError(
          `You already have ${MAX_OPEN_ORDERS} deposits waiting for verification. Please wait for them or cancel one.`,
          429, 'TOO_MANY_OPEN'
        );
      }

      // The same UTR / TxID can back only one waiting or credited deposit.
      const [dupes] = await conn.execute(
        `SELECT id FROM zynk_orders
          WHERE payment_reference = ? AND status IN ('pending', 'awaiting_approval', 'completed') LIMIT 1`,
        [ref]
      );
      if (dupes.length) {
        throw new DepositError('This payment reference has already been submitted', 409, 'DUPLICATE_REFERENCE');
      }

      // Only accept an account that is active and of the chosen method.
      let accId = null;
      if (accountId) {
        const [acc] = await conn.execute(
          'SELECT id FROM payment_accounts WHERE id = ? AND type = ? AND is_active = TRUE',
          [accountId, method]
        );
        if (acc.length) {
          accId = acc[0].id;
          await conn.execute(
            `UPDATE payment_accounts
                SET usage_count = usage_count + 1, daily_used = daily_used + ?, last_used_at = NOW()
              WHERE id = ?`,
            [value, accId]
          );
        }
      }

      const [res] = await conn.execute(
        `INSERT INTO zynk_orders
           (user_id, package_id, zynk_amount, bonus_amount, price, payment_currency, payment_amount,
            payment_method, payment_account_id, payment_reference, status, idempotency_key)
         VALUES (?, NULL, ?, 0, ?, 'INR', ?, ?, ?, ?, 'awaiting_approval', ?)`,
        [userId, value, value, value, method, accId, ref, idempotencyKey || null]
      );
      await this._event(conn, res.insertId, null, 'awaiting_approval', 'user', userId, `Submitted via ${method}`);
      await conn.commit();

      const [rows] = await db.pool.query('SELECT * FROM zynk_orders WHERE id = ?', [res.insertId]);
      const order = rows[0];
      this._afterCreated(order);
      return { order, created: true };
    } catch (err) {
      await conn.rollback();
      if (err.code === 'ER_DUP_ENTRY' && idempotencyKey) {
        const again = await this._findByIdempotencyKey(userId, idempotencyKey);
        if (again) return { order: again, created: false };
      }
      throw err;
    } finally {
      conn.release();
    }
  }

  // ───────────────────────── approve (admin) ────────────────────────────────

  // Credits a waiting deposit exactly once.
  // Returns { credited, order, depositAmount, bonusAmount, newBalance, reason }.
  async approve(orderId, { adminId, note = null }) {
    const conn = await db.getConnection();
    let result;
    try {
      await conn.beginTransaction();

      const [orders] = await conn.execute('SELECT * FROM zynk_orders WHERE id = ? FOR UPDATE', [orderId]);
      const order = orders[0];
      if (!order) {
        await conn.rollback();
        return { credited: false, reason: 'not_found' };
      }
      if (!OPEN_STATUSES.includes(order.status)) {
        await conn.rollback();
        return { credited: false, order, reason: `already_${order.status}` };
      }

      const depositAmount = Number(order.zynk_amount) || 0;
      // Only legacy package orders can carry a bonus; new deposits have 0.
      const bonusAmount = Number(order.bonus_amount) || 0;
      const total = depositAmount + bonusAmount;

      const [users] = await conn.execute('SELECT balance FROM users WHERE id = ? FOR UPDATE', [order.user_id]);
      if (!users.length) {
        await conn.rollback();
        return { credited: false, order, reason: 'user_missing' };
      }
      const before = parseFloat(users[0].balance) || 0;
      const afterDeposit = before + depositAmount;
      const after = afterDeposit + bonusAmount;
      const cleanNote = note ? String(note).slice(0, 255) : null;

      const [upd] = await conn.execute(
        `UPDATE zynk_orders
            SET status = 'completed', completed_at = NOW(), processed_at = NOW(),
                admin_id = ?, admin_note = ?, failure_reason = NULL
          WHERE id = ? AND status IN (${placeholders(OPEN_STATUSES)})`,
        [adminId || null, cleanNote, order.id, ...OPEN_STATUSES]
      );
      if (upd.affectedRows !== 1) {
        await conn.rollback();
        return { credited: false, order, reason: 'race_lost' };
      }

      await conn.execute('UPDATE users SET balance = balance + ? WHERE id = ?', [total, order.user_id]);

      const [txn] = await conn.execute(
        `INSERT INTO transactions (user_id, type, amount, balance_before, balance_after, reference_type, reference_id, description)
         VALUES (?, 'deposit', ?, ?, ?, 'admin', ?, ?)`,
        [order.user_id, depositAmount, before, afterDeposit, order.id, `Deposit #${order.id} (₹${depositAmount})`]
      );
      if (bonusAmount > 0) {
        await conn.execute(
          `INSERT INTO transactions (user_id, type, amount, balance_before, balance_after, reference_type, reference_id, description)
           VALUES (?, 'bonus', ?, ?, ?, 'admin', ?, ?)`,
          [order.user_id, bonusAmount, afterDeposit, after, order.id, `Deposit #${order.id} bonus`]
        );
      }

      await this._event(conn, order.id, order.status, 'completed', 'admin', adminId, cleanNote);
      await conn.commit();

      result = {
        credited: true,
        order: { ...order, status: 'completed' },
        depositAmount,
        bonusAmount,
        newBalance: after,
        txnId: txn.insertId,
        note: cleanNote,
      };
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }

    this._afterCredit(result).catch((e) => console.error('[Deposits] post-credit hook error:', e.message));
    return result;
  }

  // ───────────────────────── reject (admin) / cancel (user) ─────────────────

  async reject(orderId, { adminId, reason = null }) {
    return this._close(orderId, {
      toStatus: 'rejected', reason: reason || 'Rejected', actor: 'admin', actorId: adminId,
    });
  }

  async cancelByUser(orderId, userId) {
    return this._close(orderId, {
      toStatus: 'failed', reason: 'Cancelled by user', actor: 'user', actorId: userId, userId,
    });
  }

  // Returns { changed, order }.
  async _close(orderId, { toStatus, reason, actor, actorId, userId = null }) {
    const conn = await db.getConnection();
    let changed = false;
    let order = null;
    try {
      await conn.beginTransaction();
      const [rows] = await conn.execute('SELECT * FROM zynk_orders WHERE id = ? FOR UPDATE', [orderId]);
      order = rows[0] || null;
      if (!order || (userId != null && order.user_id !== userId) || !OPEN_STATUSES.includes(order.status)) {
        await conn.rollback();
        return { changed: false, order: userId != null && order && order.user_id !== userId ? null : order };
      }

      const cleanReason = reason ? String(reason).slice(0, 255) : null;
      const [upd] = await conn.execute(
        `UPDATE zynk_orders
            SET status = ?, failure_reason = ?, processed_at = NOW(),
                admin_id = COALESCE(?, admin_id), admin_note = COALESCE(?, admin_note)
          WHERE id = ? AND status IN (${placeholders(OPEN_STATUSES)})`,
        [toStatus, cleanReason,
         actor === 'admin' ? actorId : null, actor === 'admin' ? cleanReason : null,
         order.id, ...OPEN_STATUSES]
      );
      changed = upd.affectedRows === 1;
      if (changed) await this._event(conn, order.id, order.status, toStatus, actor, actorId, cleanReason);
      await conn.commit();
      if (changed) order = { ...order, status: toStatus, failure_reason: cleanReason };
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }

    if (changed) this._afterClose(order, { actor, reason });
    return { changed, order };
  }

  // ───────────────────────── internals ──────────────────────────────────────

  async _event(conn, orderId, fromStatus, toStatus, actorType, actorId, note = null) {
    try {
      await conn.execute(
        `INSERT INTO deposit_events (order_id, from_status, to_status, actor_type, actor_id, note)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [orderId, fromStatus, toStatus, actorType, actorId || null, note ? String(note).slice(0, 255) : null]
      );
    } catch (err) {
      // The audit trail must never block money movement.
      console.error('[Deposits] audit write failed:', err.message);
    }
  }

  _emitAdmin(event, data) {
    if (this.io) this.io.to('order:admin').emit(event, data);
  }

  _afterCreated(order) {
    const amount = Number(order.zynk_amount);
    db.pool.query('SELECT id, username, email, phone FROM users WHERE id = ?', [order.user_id])
      .then(([rows]) => {
        const user = rows[0];
        this._emitAdmin('deposit:new', {
          id: order.id,
          userId: order.user_id,
          username: user?.username || 'Unknown',
          amount,
          paymentMethod: order.payment_method,
          paymentReference: order.payment_reference,
          status: order.status,
          createdAt: new Date().toISOString(),
        });
        const tg = this.deps.telegramDashService;
        if (tg && user) {
          tg.notifyDeposit({
            user,
            amount,
            priceLabel: `${amount} INR`,
            paymentMethod: order.payment_method,
            paymentCurrency: 'INR',
            paymentAmount: amount,
            paymentReference: order.payment_reference,
            orderId: order.id,
            source: '/wallet/deposit',
            status: order.status,
          }).catch(() => {});
        }
      })
      .catch(() => {});
  }

  async _afterCredit(r) {
    const { order, depositAmount, bonusAmount, newBalance, txnId, note } = r;
    const userId = order.user_id;
    const { referralService, bonusService, notificationService } = this.deps;

    if (this.io) {
      this.io.to(`user:${userId}`).emit('balance:update', { balance: newBalance });
      this.io.to(`user:${userId}`).emit('deposit:updated', { orderId: order.id, status: 'completed' });
    }
    this._emitAdmin('deposit:updated', { id: order.id, status: 'completed', processedAt: new Date().toISOString() });

    // Commission and the first-deposit bonus are based on the money paid only.
    if (referralService) {
      try { await referralService.processReferralCommission(userId, txnId, 'deposit', depositAmount); } catch (_) {}
    }
    if (bonusService) {
      bonusService.creditFirstDepositBonus(userId, depositAmount).catch(() => {});
    }

    // A credited deposit clears an active account freeze.
    try {
      const [unfrozen] = await db.pool.query(
        `UPDATE users SET is_frozen = 0, freeze_note = NULL, frozen_at = NULL, frozen_by = NULL
          WHERE id = ? AND is_frozen = 1`,
        [userId]
      );
      if (unfrozen.affectedRows > 0) {
        console.log(`[FREEZE] User ${userId} auto-unfrozen by deposit #${order.id}`);
        if (notificationService) {
          notificationService.create({
            userId, type: 'personal',
            title: '✅ Account Unfrozen',
            message: 'Your deposit was approved and your account has been unfrozen.',
          }).catch(() => {});
        }
      }
    } catch (_) {}

    if (notificationService) {
      notificationService.create({
        userId, type: 'personal',
        title: 'Deposit Approved',
        message: `Your deposit of ₹${depositAmount}${bonusAmount ? ` (+₹${bonusAmount} bonus)` : ''} has been added to your balance.${note ? ' Note: ' + note : ''}`,
      }).catch(() => {});
    }
  }

  _afterClose(order, { actor, reason }) {
    if (this.io) {
      this.io.to(`user:${order.user_id}`).emit('deposit:updated', { orderId: order.id, status: order.status });
    }
    this._emitAdmin('deposit:updated', {
      id: order.id, status: order.status, note: reason, processedAt: new Date().toISOString(),
    });
    const { notificationService } = this.deps;
    if (actor === 'admin' && notificationService) {
      notificationService.create({
        userId: order.user_id, type: 'personal',
        title: 'Deposit Rejected',
        message: `Your deposit of ₹${Number(order.zynk_amount)} was rejected.${reason ? ' Reason: ' + reason : ''}`,
      }).catch(() => {});
    }
  }
}

DepositService.DepositError = DepositError;
DepositService.METHODS = METHODS;

module.exports = DepositService;
