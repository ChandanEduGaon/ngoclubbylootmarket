const express = require('express');
const bcrypt = require('bcryptjs');
const { body, validationResult } = require('express-validator');
const db = require('../config/database');
const { authenticateToken } = require('../middleware/auth');

const router = express.Router();

// Lifetime completed-deposit threshold (in INR) below which withdrawals are
// blocked. Backend-only gate — the frontend has no UI for it; the user only
// learns about it via the popup shown when they try to withdraw.
const MIN_DEPOSIT_INR_FOR_WITHDRAWAL = 1000;

// All routes below require authentication
router.use(authenticateToken);

// Get wallet balance + withdrawal eligibility (lifetime completed deposits
// against the MIN_DEPOSIT_INR_FOR_WITHDRAWAL gate). The eligibility fields
// let the frontend render the "deposit ₹X more" hint in the withdraw modal
// without an extra round trip.
router.get('/balance', async (req, res) => {
  try {
    const [users] = await db.pool.query(
      'SELECT balance, total_spent, total_earned FROM users WHERE id = ?',
      [req.user.id]
    );

    if (users.length === 0) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    const [[depositRow]] = await db.pool.query(
      `SELECT COALESCE(SUM(zynk_amount), 0) AS total
         FROM zynk_orders
        WHERE user_id = ? AND status = 'completed'`,
      [req.user.id]
    );
    const totalDeposited = parseFloat(depositRow.total) || 0;
    const remaining = Math.max(0, MIN_DEPOSIT_INR_FOR_WITHDRAWAL - totalDeposited);

    res.json({
      success: true,
      data: {
        balance: parseFloat(users[0].balance),
        totalSpent: parseFloat(users[0].total_spent || 0),
        totalEarned: parseFloat(users[0].total_earned || 0),
        totalDeposited,
        minDepositForWithdrawal: MIN_DEPOSIT_INR_FOR_WITHDRAWAL,
        depositGapForWithdrawal: remaining,
        // Withdrawals are no longer gated behind a deposit threshold — a user
        // can withdraw as soon as the minimum withdrawal amount is met.
        canWithdraw: true,
      }
    });
  } catch (error) {
    console.error('Get balance error:', error);
    res.status(500).json({ success: false, message: 'Failed to get balance' });
  }
});

// ============ PAYMENT METHODS ============

// Get all payment methods for user
router.get('/payment-methods', async (req, res) => {
  try {
    const [methods] = await db.pool.query(
      `SELECT * FROM payment_methods WHERE user_id = ? ORDER BY is_primary DESC, created_at DESC`,
      [req.user.id]
    );

    res.json({ success: true, data: methods });
  } catch (error) {
    console.error('Get payment methods error:', error);
    res.status(500).json({ success: false, message: 'Failed to get payment methods' });
  }
});

// Add UPI payment method
router.post('/payment-methods/upi', [
  body('upi_id').notEmpty().matches(/^[\w.-]+@[\w]+$/i).withMessage('Invalid UPI ID format'),
  body('label').optional().isString().isLength({ max: 100 })
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ success: false, errors: errors.array() });
    }

    const { upi_id, label } = req.body;

    // Check if this UPI already exists for user
    const [existing] = await db.pool.query(
      'SELECT id FROM payment_methods WHERE user_id = ? AND type = ? AND upi_id = ?',
      [req.user.id, 'upi', upi_id]
    );

    if (existing.length > 0) {
      return res.status(400).json({ success: false, message: 'This UPI ID is already added' });
    }

    // Check if user has any payment method, make this primary if first
    const [count] = await db.pool.query(
      'SELECT COUNT(*) as total FROM payment_methods WHERE user_id = ?',
      [req.user.id]
    );
    const isPrimary = count[0].total === 0;

    const [result] = await db.pool.query(
      `INSERT INTO payment_methods (user_id, type, upi_id, label, is_primary) VALUES (?, 'upi', ?, ?, ?)`,
      [req.user.id, upi_id, label || `UPI - ${upi_id}`, isPrimary]
    );

    res.json({
      success: true,
      message: 'UPI added successfully',
      data: { id: result.insertId }
    });
  } catch (error) {
    console.error('Add UPI error:', error);
    res.status(500).json({ success: false, message: 'Failed to add UPI' });
  }
});

// Add Crypto wallet
router.post('/payment-methods/crypto', [
  body('wallet_address').notEmpty().isLength({ min: 10, max: 255 }),
  body('wallet_type').notEmpty().isIn(['BTC', 'ETH', 'USDT', 'BNB', 'SOL', 'OTHER']),
  body('label').optional().isString().isLength({ max: 100 })
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ success: false, errors: errors.array() });
    }

    const { wallet_address, wallet_type, label } = req.body;

    // Check if this wallet already exists for user
    const [existing] = await db.pool.query(
      'SELECT id FROM payment_methods WHERE user_id = ? AND type = ? AND wallet_address = ?',
      [req.user.id, 'crypto', wallet_address]
    );

    if (existing.length > 0) {
      return res.status(400).json({ success: false, message: 'This wallet is already added' });
    }

    const [count] = await db.pool.query(
      'SELECT COUNT(*) as total FROM payment_methods WHERE user_id = ?',
      [req.user.id]
    );
    const isPrimary = count[0].total === 0;

    const [result] = await db.pool.query(
      `INSERT INTO payment_methods (user_id, type, wallet_address, wallet_type, label, is_primary) VALUES (?, 'crypto', ?, ?, ?, ?)`,
      [req.user.id, wallet_address, wallet_type, label || `${wallet_type} Wallet`, isPrimary]
    );

    res.json({
      success: true,
      message: 'Crypto wallet added successfully',
      data: { id: result.insertId }
    });
  } catch (error) {
    console.error('Add crypto wallet error:', error);
    res.status(500).json({ success: false, message: 'Failed to add crypto wallet' });
  }
});

// Add Bank account
router.post('/payment-methods/bank', [
  body('bank_name').optional({ checkFalsy: true }).isLength({ max: 100 }),
  body('account_number').notEmpty().isLength({ min: 8, max: 20 }),
  body('ifsc_code').notEmpty().matches(/^[A-Z]{4}0[A-Z0-9]{6}$/i).withMessage('Invalid IFSC code'),
  body('account_holder').notEmpty().isLength({ max: 100 }),
  body('label').optional().isString().isLength({ max: 100 })
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ success: false, errors: errors.array() });
    }

    const { bank_name, account_number, ifsc_code, account_holder, label } = req.body;

    // The "Bank Name" field was removed from the add-bank form, so bank_name
    // may be empty. Fall back to a derived name so the column (and the label
    // default below) stays populated.
    const bankName = (bank_name && bank_name.trim()) || `${account_holder}'s Bank`;

    // Check if this account already exists for user
    const [existing] = await db.pool.query(
      'SELECT id FROM payment_methods WHERE user_id = ? AND type = ? AND account_number = ?',
      [req.user.id, 'bank', account_number]
    );

    if (existing.length > 0) {
      return res.status(400).json({ success: false, message: 'This bank account is already added' });
    }

    const [count] = await db.pool.query(
      'SELECT COUNT(*) as total FROM payment_methods WHERE user_id = ?',
      [req.user.id]
    );
    const isPrimary = count[0].total === 0;

    const [result] = await db.pool.query(
      `INSERT INTO payment_methods (user_id, type, bank_name, account_number, ifsc_code, account_holder, label, is_primary)
       VALUES (?, 'bank', ?, ?, ?, ?, ?, ?)`,
      [req.user.id, bankName, account_number, ifsc_code.toUpperCase(), account_holder, label || `${bankName} Account`, isPrimary]
    );

    res.json({
      success: true,
      message: 'Bank account added successfully',
      data: { id: result.insertId }
    });
  } catch (error) {
    console.error('Add bank account error:', error);
    res.status(500).json({ success: false, message: 'Failed to add bank account' });
  }
});

// Set primary payment method
router.put('/payment-methods/:id/primary', async (req, res) => {
  try {
    // Verify ownership
    const [methods] = await db.pool.query(
      'SELECT id FROM payment_methods WHERE id = ? AND user_id = ?',
      [req.params.id, req.user.id]
    );

    if (methods.length === 0) {
      return res.status(404).json({ success: false, message: 'Payment method not found' });
    }

    // Remove primary from all other methods
    await db.pool.query(
      'UPDATE payment_methods SET is_primary = FALSE WHERE user_id = ?',
      [req.user.id]
    );

    // Set this one as primary
    await db.pool.query(
      'UPDATE payment_methods SET is_primary = TRUE WHERE id = ?',
      [req.params.id]
    );

    res.json({ success: true, message: 'Primary payment method updated' });
  } catch (error) {
    console.error('Set primary error:', error);
    res.status(500).json({ success: false, message: 'Failed to update primary method' });
  }
});

// Delete payment method
router.delete('/payment-methods/:id', async (req, res) => {
  try {
    // Verify ownership
    const [methods] = await db.pool.query(
      'SELECT id, is_primary FROM payment_methods WHERE id = ? AND user_id = ?',
      [req.params.id, req.user.id]
    );

    if (methods.length === 0) {
      return res.status(404).json({ success: false, message: 'Payment method not found' });
    }

    // Check if there are pending withdrawals using this method
    const [pending] = await db.pool.query(
      'SELECT id FROM withdrawals WHERE payment_method_id = ? AND status = ?',
      [req.params.id, 'pending']
    );

    if (pending.length > 0) {
      return res.status(400).json({
        success: false,
        message: 'Cannot delete: this method has pending withdrawals'
      });
    }

    await db.pool.query('DELETE FROM payment_methods WHERE id = ?', [req.params.id]);

    // If deleted method was primary, make another one primary
    if (methods[0].is_primary) {
      await db.pool.query(
        'UPDATE payment_methods SET is_primary = TRUE WHERE user_id = ? LIMIT 1',
        [req.user.id]
      );
    }

    res.json({ success: true, message: 'Payment method deleted' });
  } catch (error) {
    console.error('Delete payment method error:', error);
    res.status(500).json({ success: false, message: 'Failed to delete payment method' });
  }
});

// ============ DEPOSITS (amount-based, manual) ============
//
// All deposit logic lives in services/depositService.js. These routes only
// validate input, call the service and shape the response. The amount options
// (presets, min, max) and the receiving accounts are set by the admin; the
// client never decides an order's status, and its amount is re-validated here.

function depositService(req) {
  return req.app.get('depositService');
}

function sendDepositError(res, err, fallback) {
  if (err && err.httpStatus) {
    return res.status(err.httpStatus).json({ success: false, message: err.message, code: err.code });
  }
  console.error(fallback, err);
  return res.status(500).json({ success: false, message: fallback });
}

// Optional client-generated key so a retried submit returns the same deposit.
function idempotencyKey(req) {
  const k = String(req.get('Idempotency-Key') || '').trim();
  return /^[A-Za-z0-9_-]{8,64}$/.test(k) ? k : null;
}

// Everything the deposit screens need: the admin's amount options and one
// receiving account per method (weighted by priority, so load spreads out).
router.get('/deposit-config', async (req, res) => {
  try {
    const options = await depositService(req).getConfig();

    const [accounts] = await db.pool.query(
      `SELECT * FROM payment_accounts
        WHERE is_active = TRUE
          AND (daily_limit IS NULL OR daily_used < daily_limit)
        ORDER BY type, priority DESC`
    );

    const pick = (type) => {
      const list = accounts.filter((a) => a.type === type);
      if (list.length <= 1) return list[0] || null;
      const total = list.reduce((sum, a) => sum + (a.priority || 1), 0);
      let r = Math.random() * total;
      for (const a of list) {
        r -= (a.priority || 1);
        if (r <= 0) return a;
      }
      return list[0];
    };

    const upi = pick('upi');
    const bank = pick('bank');
    const btc = pick('crypto_btc');
    const eth = pick('crypto_eth');
    const usdt = pick('crypto_usdt');

    res.json({
      success: true,
      data: {
        ...options, // minAmount, maxAmount, presets
        methods: {
          upi: upi ? { accountId: upi.id, id: upi.upi_id || '', name: upi.upi_name || upi.label || '' } : null,
          bank: bank ? {
            accountId: bank.id,
            name: bank.bank_name || '',
            account: bank.bank_account || '',
            ifsc: bank.bank_ifsc || '',
            holder: bank.bank_holder || '',
          } : null,
          crypto_btc: btc ? { accountId: btc.id, address: btc.wallet_address || '', network: btc.wallet_network || 'BTC' } : null,
          crypto_eth: eth ? { accountId: eth.id, address: eth.wallet_address || '', network: eth.wallet_network || 'ERC20' } : null,
          crypto_usdt: usdt ? { accountId: usdt.id, address: usdt.wallet_address || '', network: usdt.wallet_network || 'TRC20' } : null,
        },
      },
    });
  } catch (error) {
    sendDepositError(res, error, 'Failed to load deposit options');
  }
});

// Submit a deposit: the user has paid `amount` to the shown account and sends
// the reference (UTR / TxID). It waits for admin verification.
router.post('/deposit', [
  body('amount').isInt({ min: 1 }).withMessage('Enter a whole amount').toInt(),
  body('payment_method').isIn(['upi', 'bank', 'crypto_btc', 'crypto_eth', 'crypto_usdt']).withMessage('Choose a payment method'),
  body('payment_account_id').optional({ nullable: true }).isInt({ min: 1 }).toInt(),
  body('payment_reference').isString().trim().isLength({ min: 4, max: 100 }).withMessage('Enter a valid payment reference'),
], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ success: false, message: errors.array()[0].msg, errors: errors.array() });
  }

  try {
    const { amount, payment_method, payment_account_id, payment_reference } = req.body;
    const { order } = await depositService(req).createDeposit({
      userId: req.user.id,
      amount,
      method: payment_method,
      accountId: payment_account_id || null,
      reference: payment_reference,
      idempotencyKey: idempotencyKey(req),
    });

    res.json({
      success: true,
      message: 'Deposit submitted! It is awaiting verification.',
      data: { depositId: order.id, amount: Number(order.zynk_amount), status: order.status },
    });
  } catch (error) {
    sendDepositError(res, error, 'Failed to submit deposit');
  }
});

// The user's deposits, newest first.
router.get('/deposits', async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page) || 1);
    const limit = 10;
    const offset = (page - 1) * limit;

    const [deposits] = await db.pool.query(
      `SELECT id, zynk_amount, bonus_amount, payment_method, payment_reference,
              status, failure_reason, admin_note, created_at, completed_at
         FROM zynk_orders
        WHERE user_id = ?
        ORDER BY created_at DESC
        LIMIT ? OFFSET ?`,
      [req.user.id, limit, offset]
    );

    const [[{ total }]] = await db.pool.query(
      'SELECT COUNT(*) AS total FROM zynk_orders WHERE user_id = ?',
      [req.user.id]
    );

    res.json({
      success: true,
      data: {
        deposits,
        pagination: { page, limit, total, pages: Math.ceil(total / limit) },
      },
    });
  } catch (error) {
    console.error('Get deposits error:', error);
    res.status(500).json({ success: false, message: 'Failed to get deposits' });
  }
});

// Cancel a deposit the admin hasn't processed yet.
router.post('/deposits/:id/cancel', async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ success: false, message: 'Invalid deposit id' });
    }
    const { changed } = await depositService(req).cancelByUser(id, req.user.id);
    if (!changed) {
      return res.status(404).json({ success: false, message: 'Deposit not found or cannot be cancelled' });
    }
    res.json({ success: true, message: 'Deposit cancelled' });
  } catch (error) {
    sendDepositError(res, error, 'Failed to cancel deposit');
  }
});

// ============ WITHDRAWALS ============

// Get user's withdrawals
router.get('/withdrawals', async (req, res) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const limit = Math.min(parseInt(req.query.limit) || 20, 100);
    const offset = (page - 1) * limit;

    const [withdrawals] = await db.pool.query(
      `SELECT w.*, pm.type as payment_type, pm.label as payment_label,
              pm.upi_id, pm.wallet_address, pm.wallet_type, pm.bank_name, pm.account_number
       FROM withdrawals w
       JOIN payment_methods pm ON w.payment_method_id = pm.id
       WHERE w.user_id = ?
       ORDER BY w.created_at DESC
       LIMIT ? OFFSET ?`,
      [req.user.id, parseInt(limit), parseInt(offset)]
    );

    const [countResult] = await db.pool.query(
      'SELECT COUNT(*) as total FROM withdrawals WHERE user_id = ?',
      [req.user.id]
    );

    res.json({
      success: true,
      data: {
        withdrawals,
        pagination: {
          page,
          limit,
          total: countResult[0].total,
          pages: Math.ceil(countResult[0].total / limit)
        }
      }
    });
  } catch (error) {
    console.error('Get withdrawals error:', error);
    res.status(500).json({ success: false, message: 'Failed to get withdrawals' });
  }
});

// Request withdrawal
router.post('/withdraw-request', [
  body('amount').isFloat({ min: 50000 }),
  body('payment_method_id').isInt({ min: 1 }),
  body('password').isString().isLength({ min: 1 })
], async (req, res) => {
  const connection = await db.getConnection();

  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ success: false, errors: errors.array() });
    }

    const { amount, payment_method_id, password } = req.body;

    // Verify account password before doing any withdrawal work.
    const [pwRows] = await db.pool.query(
      'SELECT password_hash FROM users WHERE id = ?',
      [req.user.id]
    );
    if (pwRows.length === 0) {
      return res.status(401).json({ success: false, message: 'User not found' });
    }
    const passwordOk = await bcrypt.compare(password, pwRows[0].password_hash);
    if (!passwordOk) {
      return res.status(401).json({ success: false, message: 'Incorrect password' });
    }

    await connection.beginTransaction();

    // Verify payment method belongs to user
    const [methods] = await connection.execute(
      'SELECT id, type, label FROM payment_methods WHERE id = ? AND user_id = ?',
      [payment_method_id, req.user.id]
    );

    if (methods.length === 0) {
      await connection.rollback();
      return res.status(404).json({ success: false, message: 'Payment method not found' });
    }

    // Deposit gate: a user may only withdraw once their lifetime completed
    // deposits reach MIN_DEPOSIT_INR_FOR_WITHDRAWAL. This is enforced here (not
    // just on the client) so the gate can't be bypassed. Sum `zynk_amount`
    // (the INR amount) rather than the legacy `price` (USD) column.
    const [depositSum] = await connection.execute(
      `SELECT COALESCE(SUM(zynk_amount), 0) AS total_inr
         FROM zynk_orders
        WHERE user_id = ? AND status = 'completed'`,
      [req.user.id]
    );
    const totalDepositedInr = parseFloat(depositSum[0]?.total_inr) || 0;
    if (totalDepositedInr < MIN_DEPOSIT_INR_FOR_WITHDRAWAL) {
      await connection.rollback();
      return res.status(400).json({
        success: false,
        message: `Withdrawals unlock after you've deposited a total of ₹${MIN_DEPOSIT_INR_FOR_WITHDRAWAL}. You've deposited ₹${Math.floor(totalDepositedInr)} so far.`,
      });
    }

    // Check balance
    const [users] = await connection.execute(
      'SELECT balance FROM users WHERE id = ? FOR UPDATE',
      [req.user.id]
    );

    const currentBalance = parseFloat(users[0].balance);

    if (currentBalance < amount) {
      await connection.rollback();
      return res.status(400).json({ success: false, message: 'Insufficient balance' });
    }

    // Deduct balance (held until approved/rejected)
    const newBalance = currentBalance - amount;
    await connection.execute(
      'UPDATE users SET balance = ? WHERE id = ?',
      [newBalance, req.user.id]
    );

    // Create withdrawal request
    const [result] = await connection.execute(
      'INSERT INTO withdrawals (user_id, payment_method_id, amount, status) VALUES (?, ?, ?, ?)',
      [req.user.id, payment_method_id, amount, 'pending']
    );

    // Create transaction record
    const [txnResult] = await connection.execute(
      `INSERT INTO transactions (user_id, type, amount, balance_before, balance_after, reference_type, reference_id, description)
       VALUES (?, 'withdrawal', ?, ?, ?, 'admin', ?, ?)`,
      [req.user.id, amount, currentBalance, newBalance, result.insertId, `Withdrawal request - ${methods[0].label}`]
    );

    await connection.commit();

    // Process referral commission
    const referralService = req.app.get('referralService');
    if (referralService) {
      referralService.processReferralCommission(req.user.id, txnResult.insertId, 'withdrawal', amount);
    }

    res.json({
      success: true,
      message: 'Withdrawal request submitted. Awaiting admin approval.',
      data: {
        withdrawalId: result.insertId,
        amount,
        newBalance
      }
    });
  } catch (error) {
    await connection.rollback();
    console.error('Withdrawal request error:', error);
    res.status(500).json({ success: false, message: 'Failed to submit withdrawal request' });
  } finally {
    connection.release();
  }
});

// Get transaction history
router.get('/transactions', async (req, res) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const limit = Math.min(parseInt(req.query.limit) || 20, 100);
    const offset = (page - 1) * limit;

    const [transactions] = await db.pool.query(
      `SELECT * FROM transactions
       WHERE user_id = ?
       ORDER BY created_at DESC
       LIMIT ? OFFSET ?`,
      [req.user.id, parseInt(limit), parseInt(offset)]
    );

    const [countResult] = await db.pool.query(
      'SELECT COUNT(*) as total FROM transactions WHERE user_id = ?',
      [req.user.id]
    );

    res.json({
      success: true,
      data: {
        transactions,
        pagination: {
          page,
          limit,
          total: countResult[0].total,
          pages: Math.ceil(countResult[0].total / limit)
        }
      }
    });
  } catch (error) {
    console.error('Get transactions error:', error);
    res.status(500).json({ success: false, message: 'Failed to get transactions' });
  }
});

// ============ ANALYTICS ============
// Wallet analytics for one period, aggregated in SQL so it covers every row
// (not just the latest page of transactions).
//   cash flow  (transactions): deposits in, withdrawals out (minus rejected
//              withdrawals refunded by an admin), bonuses + referral rewards.
//   play       (transactions): wagered = game bets + lottery tickets;
//              returned = game wins + prizes + ticket cash-outs + game refunds.
//   games      (game_bets):    bets, wins, wagered and won per game.
// Days are grouped in the server's time zone; the client fills empty days.
const ANALYTICS_RANGES = { 7: 7, 30: 30, 90: 90, all: null };

router.get('/analytics', async (req, res) => {
  try {
    const key = String(req.query.days || '30');
    if (!(key in ANALYTICS_RANGES)) {
      return res.status(400).json({ success: false, message: 'days must be 7, 30, 90 or all' });
    }
    const days = ANALYTICS_RANGES[key];
    // Day N back at 00:00, so "7 days" is today plus the six before it.
    const since = days ? 'AND created_at >= CURDATE() - INTERVAL ? DAY' : '';
    const sinceArgs = days ? [days - 1] : [];

    const flowSql = `
      SELECT DATE_FORMAT(created_at, '%Y-%m-%d') AS day,
        SUM(CASE WHEN type = 'deposit' THEN ABS(amount) ELSE 0 END) AS deposits,
        SUM(CASE WHEN type = 'withdrawal' THEN ABS(amount)
                 WHEN type = 'refund' AND reference_type = 'admin' THEN -ABS(amount)
                 ELSE 0 END) AS withdrawals,
        SUM(CASE WHEN type IN ('bonus', 'referral_commission') THEN ABS(amount) ELSE 0 END) AS rewards,
        SUM(CASE WHEN type IN ('game_bet', 'purchase') THEN ABS(amount) ELSE 0 END) AS wagered,
        SUM(CASE WHEN type IN ('game_win', 'prize', 'cashout') THEN ABS(amount)
                 WHEN type = 'refund' AND reference_type = 'game_bet' THEN ABS(amount)
                 ELSE 0 END) AS returned,
        SUM(CASE WHEN type IN ('game_bet', 'purchase') THEN 1 ELSE 0 END) AS plays
      FROM transactions
      WHERE user_id = ? ${since}
      GROUP BY day
      ORDER BY day`;

    const gamesSql = `
      SELECT game_type,
        COUNT(*) AS bets,
        SUM(is_win = 1) AS wins,
        SUM(bet_amount) AS wagered,
        SUM(win_amount) AS won
      FROM game_bets
      WHERE user_id = ? ${since}
      GROUP BY game_type
      ORDER BY wagered DESC`;

    const [[flowRows], [gameRows], [firstRow]] = await Promise.all([
      db.pool.query(flowSql, [req.user.id, ...sinceArgs]),
      db.pool.query(gamesSql, [req.user.id, ...sinceArgs]),
      db.pool.query('SELECT MIN(created_at) AS first FROM transactions WHERE user_id = ?', [req.user.id]),
    ]);

    const num = (v) => Math.round(Number(v || 0) * 100) / 100;
    const daily = flowRows.map((r) => ({
      day: r.day,
      deposits: num(r.deposits),
      withdrawals: num(r.withdrawals),
      rewards: num(r.rewards),
      wagered: num(r.wagered),
      returned: num(r.returned),
      plays: Number(r.plays || 0),
    }));
    const totals = daily.reduce((t, d) => {
      for (const k of Object.keys(t)) t[k] += d[k];
      return t;
    }, { deposits: 0, withdrawals: 0, rewards: 0, wagered: 0, returned: 0, plays: 0 });
    for (const k of Object.keys(totals)) if (k !== 'plays') totals[k] = num(totals[k]);

    const games = gameRows.map((g) => ({
      game: g.game_type,
      bets: Number(g.bets || 0),
      wins: Number(g.wins || 0),
      wagered: num(g.wagered),
      won: num(g.won),
    }));
    const bets = games.reduce((n, g) => n + g.bets, 0);
    const wins = games.reduce((n, g) => n + g.wins, 0);

    res.json({
      success: true,
      data: {
        range: key,
        days,
        firstActivity: firstRow[0]?.first || null,
        totals: { ...totals, netPlay: num(totals.returned - totals.wagered), bets, wins },
        daily,
        games,
      },
    });
  } catch (error) {
    console.error('Wallet analytics error:', error);
    res.status(500).json({ success: false, message: 'Failed to load analytics' });
  }
});

// ============ USER TRANSFERS (P2P) ============

// Transfer ZYNK to another user
router.post('/transfer', [
  body('recipient_id').isInt({ min: 1 }),
  body('amount').isFloat({ min: 1 }),
  body('note').optional().isString().isLength({ max: 200 })
], async (req, res) => {
  const connection = await db.getConnection();

  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ success: false, errors: errors.array() });
    }

    const { recipient_id, amount, note } = req.body;

    // Cannot transfer to self
    if (recipient_id === req.user.id) {
      return res.status(400).json({ success: false, message: 'Cannot transfer to yourself' });
    }

    await connection.beginTransaction();

    // Get sender's current balance
    const [senders] = await connection.execute(
      'SELECT id, username, balance FROM users WHERE id = ? FOR UPDATE',
      [req.user.id]
    );

    if (senders.length === 0) {
      await connection.rollback();
      return res.status(404).json({ success: false, message: 'Sender not found' });
    }

    const sender = senders[0];
    const senderBalance = parseFloat(sender.balance);

    if (senderBalance < amount) {
      await connection.rollback();
      return res.status(400).json({ success: false, message: 'Insufficient balance' });
    }

    // Get recipient
    const [recipients] = await connection.execute(
      'SELECT id, username, balance FROM users WHERE id = ? AND role = ? FOR UPDATE',
      [recipient_id, 'user']
    );

    if (recipients.length === 0) {
      await connection.rollback();
      return res.status(404).json({ success: false, message: 'Recipient not found' });
    }

    const recipient = recipients[0];
    const recipientBalance = parseFloat(recipient.balance);

    // Calculate new balances
    const newSenderBalance = senderBalance - amount;
    const newRecipientBalance = recipientBalance + amount;

    // Update sender balance
    await connection.execute(
      'UPDATE users SET balance = ?, total_spent = total_spent + ? WHERE id = ?',
      [newSenderBalance, amount, req.user.id]
    );

    // Update recipient balance
    await connection.execute(
      'UPDATE users SET balance = ?, total_earned = total_earned + ? WHERE id = ?',
      [newRecipientBalance, amount, recipient_id]
    );

    // Create transfer record
    const [transferResult] = await connection.execute(
      `INSERT INTO transfers (sender_id, recipient_id, amount, note, status)
       VALUES (?, ?, ?, ?, 'completed')`,
      [req.user.id, recipient_id, amount, note || null]
    );

    const transferId = transferResult.insertId;

    // Create transaction record for sender
    const [senderTxn] = await connection.execute(
      `INSERT INTO transactions (user_id, type, amount, balance_before, balance_after, reference_type, reference_id, description)
       VALUES (?, 'transfer_out', ?, ?, ?, 'transfer', ?, ?)`,
      [req.user.id, amount, senderBalance, newSenderBalance, transferId, `Transfer to ${recipient.username}${note ? ': ' + note : ''}`]
    );

    // Create transaction record for recipient
    const [recipientTxn] = await connection.execute(
      `INSERT INTO transactions (user_id, type, amount, balance_before, balance_after, reference_type, reference_id, description)
       VALUES (?, 'transfer_in', ?, ?, ?, 'transfer', ?, ?)`,
      [recipient_id, amount, recipientBalance, newRecipientBalance, transferId, `Transfer from ${sender.username}${note ? ': ' + note : ''}`]
    );

    await connection.commit();

    // Process referral commissions for both parties
    const referralService = req.app.get('referralService');
    if (referralService) {
      referralService.processReferralCommission(req.user.id, senderTxn.insertId, 'transfer_out', amount);
      referralService.processReferralCommission(recipient_id, recipientTxn.insertId, 'transfer_in', amount);
    }

    res.json({
      success: true,
      message: `Successfully transferred ${amount} ZYNK to ${recipient.username}`,
      data: {
        transferId,
        amount,
        recipient: recipient.username,
        newBalance: newSenderBalance
      }
    });
  } catch (error) {
    await connection.rollback();
    console.error('Transfer error:', error);
    res.status(500).json({ success: false, message: 'Transfer failed' });
  } finally {
    connection.release();
  }
});

// Get transfer history
router.get('/transfers', async (req, res) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const limit = Math.min(parseInt(req.query.limit) || 20, 100);
    const offset = (page - 1) * limit;
    const type = req.query.type; // 'sent', 'received', or empty for all

    let whereClause = '(t.sender_id = ? OR t.recipient_id = ?)';
    let params = [req.user.id, req.user.id];

    if (type === 'sent') {
      whereClause = 't.sender_id = ?';
      params = [req.user.id];
    } else if (type === 'received') {
      whereClause = 't.recipient_id = ?';
      params = [req.user.id];
    }

    const [transfers] = await db.pool.query(
      `SELECT t.*,
              sender.username as sender_username,
              recipient.username as recipient_username,
              CASE WHEN t.sender_id = ? THEN 'sent' ELSE 'received' END as direction
       FROM transfers t
       JOIN users sender ON t.sender_id = sender.id
       JOIN users recipient ON t.recipient_id = recipient.id
       WHERE ${whereClause}
       ORDER BY t.created_at DESC
       LIMIT ? OFFSET ?`,
      [req.user.id, ...params, parseInt(limit), parseInt(offset)]
    );

    const [countResult] = await db.pool.query(
      `SELECT COUNT(*) as total FROM transfers t WHERE ${whereClause}`,
      params
    );

    // Format transfers for frontend
    const formattedTransfers = transfers.map(t => ({
      id: t.id,
      amount: parseFloat(t.amount),
      note: t.note,
      status: t.status,
      direction: t.direction,
      sender: t.sender_username,
      recipient: t.recipient_username,
      created_at: t.created_at
    }));

    res.json({
      success: true,
      data: {
        transfers: formattedTransfers,
        pagination: {
          page,
          limit,
          total: countResult[0].total,
          pages: Math.ceil(countResult[0].total / limit)
        }
      }
    });
  } catch (error) {
    console.error('Get transfers error:', error);
    res.status(500).json({ success: false, message: 'Failed to get transfers' });
  }
});

// Withdraw funds (for demo)
router.post('/withdraw', [
  body('amount').isFloat({ min: 50000 })
], async (req, res) => {
  const connection = await db.getConnection();

  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ success: false, errors: errors.array() });
    }

    const { amount } = req.body;

    await connection.beginTransaction();

    // Same deposit-gate as /withdraw-request.
    // Sum `zynk_amount` (the INR amount under the INR-only refactor) rather
    // than the legacy `price` column (which stored a USD value = zynk_amount
    // × 0.10 for orders placed before the refactor). Mixing the two scales
    // would underreport historic deposits by ~100×.
    const [depositSum] = await connection.execute(
      `SELECT COUNT(*) AS deposit_count, COALESCE(SUM(zynk_amount), 0) AS total_inr
         FROM zynk_orders
        WHERE user_id = ? AND status = 'completed'`,
      [req.user.id]
    );
    const depositCount = parseInt(depositSum[0]?.deposit_count, 10) || 0;
    const totalDepositedInr = parseFloat(depositSum[0]?.total_inr) || 0;
    if (depositCount === 0) {
      await connection.rollback();
      return res.status(400).json({
        success: false,
        message: `You haven't made any deposits yet. Add funds first to unlock withdrawals.`,
      });
    }
    if (totalDepositedInr < MIN_DEPOSIT_INR_FOR_WITHDRAWAL) {
      await connection.rollback();
      return res.status(400).json({
        success: false,
        message: `Withdrawals unlock after you've deposited at least ₹${MIN_DEPOSIT_INR_FOR_WITHDRAWAL}. You've deposited ₹${Math.floor(totalDepositedInr)} so far — deposit ₹${Math.max(0, Math.ceil(MIN_DEPOSIT_INR_FOR_WITHDRAWAL - totalDepositedInr))} more to unlock withdrawals.`,
      });
    }

    // Get current balance
    const [users] = await connection.execute(
      'SELECT balance FROM users WHERE id = ? FOR UPDATE',
      [req.user.id]
    );

    const currentBalance = parseFloat(users[0].balance);

    if (currentBalance < amount) {
      await connection.rollback();
      return res.status(400).json({ success: false, message: 'Insufficient balance' });
    }

    const newBalance = currentBalance - amount;

    // Update balance
    await connection.execute(
      'UPDATE users SET balance = ? WHERE id = ?',
      [newBalance, req.user.id]
    );

    // Record transaction
    const [txnResult] = await connection.execute(
      `INSERT INTO transactions (user_id, type, amount, balance_before, balance_after, reference_type, description)
       VALUES (?, 'withdrawal', ?, ?, ?, 'admin', ?)`,
      [req.user.id, amount, currentBalance, newBalance, `Withdrawal of ${amount} coins`]
    );

    await connection.commit();

    // Process referral commission
    const referralService = req.app.get('referralService');
    if (referralService) {
      referralService.processReferralCommission(req.user.id, txnResult.insertId, 'withdrawal', amount);
    }

    res.json({
      success: true,
      message: 'Withdrawal initiated',
      data: {
        amount,
        newBalance
      }
    });
  } catch (error) {
    await connection.rollback();
    console.error('Withdraw error:', error);
    res.status(500).json({ success: false, message: 'Withdrawal failed' });
  } finally {
    connection.release();
  }
});

module.exports = router;
