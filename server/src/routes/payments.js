'use strict';

// Inbound callback from Mentra for Razorpay deposits.
//
// Flow: user deposit (Razorpay switch ON) → Loot asks Mentra to create a payment link →
// user pays on Razorpay → Razorpay webhooks Mentra → Mentra POSTs a SIGNED result here.
// We verify the HMAC signature, then credit (on success) or mark failed the matching
// zynk_orders row. The handler is idempotent: a repeat callback for an already-completed
// order is acknowledged without double-crediting.
//
// No user auth — authenticity is the `x-mentra-signature` HMAC over the RAW body, so this
// router is mounted with express.raw BEFORE the global express.json in index.js.

const express = require('express');
const db = require('../config/database');
const { verifyCallbackSignature } = require('../lib/mentraClient');

const router = express.Router();

router.post('/mentra/callback', async (req, res) => {
  // req.body is a Buffer here (express.raw). Verify the signature over the raw bytes.
  const signature = req.get('x-mentra-signature');
  if (!verifyCallbackSignature(req.body, signature)) {
    return res.status(401).json({ success: false, message: 'Invalid signature' });
  }

  let payload;
  try {
    payload = JSON.parse(Buffer.isBuffer(req.body) ? req.body.toString('utf8') : String(req.body || ''));
  } catch (_) {
    return res.status(400).json({ success: false, message: 'Invalid body' });
  }

  const lootOrderId = Number(payload.lootOrderId);
  const status = String(payload.status || '').toLowerCase();
  if (!Number.isInteger(lootOrderId) || lootOrderId <= 0) {
    return res.status(400).json({ success: false, message: 'Missing lootOrderId' });
  }

  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();

    const [orders] = await connection.execute(
      'SELECT * FROM zynk_orders WHERE id = ? FOR UPDATE',
      [lootOrderId]
    );
    const order = orders[0];
    if (!order) {
      await connection.rollback();
      // Ack so Mentra/Razorpay stop retrying an order we don't have.
      return res.json({ success: true, message: 'Order not found' });
    }

    // Persist the Mentra/Razorpay references for traceability regardless of outcome.
    await connection.execute(
      `UPDATE zynk_orders
          SET mentra_order_id = COALESCE(?, mentra_order_id),
              payment_id = COALESCE(?, payment_id)
        WHERE id = ?`,
      [payload.mentraOrderId || null, payload.razorpayPaymentId || null, lootOrderId]
    );

    // Already finalized → idempotent ack, no balance change.
    if (order.status === 'completed') {
      await connection.commit();
      return res.json({ success: true, message: 'Already completed' });
    }

    if (status === 'success') {
      const totalZynk = Number(order.zynk_amount) + Number(order.bonus_amount || 0);

      const [users] = await connection.execute(
        'SELECT balance FROM users WHERE id = ? FOR UPDATE',
        [order.user_id]
      );
      if (!users.length) {
        await connection.rollback();
        return res.json({ success: true, message: 'User missing' });
      }
      const currentBalance = parseFloat(users[0].balance);
      const newBalance = currentBalance + totalZynk;

      await connection.execute('UPDATE users SET balance = ? WHERE id = ?', [newBalance, order.user_id]);
      await connection.execute(
        `UPDATE zynk_orders SET status = 'completed', completed_at = NOW() WHERE id = ?`,
        [lootOrderId]
      );
      const [txnResult] = await connection.execute(
        `INSERT INTO transactions (user_id, type, amount, balance_before, balance_after, reference_type, reference_id, description)
         VALUES (?, 'deposit', ?, ?, ?, 'admin', ?, ?)`,
        [order.user_id, order.zynk_amount, currentBalance, newBalance, lootOrderId,
         `Razorpay deposit of ${order.zynk_amount}`]
      );

      await connection.commit();

      // Post-commit side effects (same as the legacy complete-purchase flow). Failures
      // here must not roll back a credited deposit.
      const referralService = req.app.get('referralService');
      if (referralService) {
        referralService.processReferralCommission(order.user_id, txnResult.insertId, 'deposit', order.zynk_amount);
      }
      const bonusService = req.app.get('bonusService');
      if (bonusService) {
        bonusService.creditFirstDepositBonus(order.user_id, order.zynk_amount).catch(() => {});
      }

      // Telegram dashboard ping — ONLY on a confirmed-paid Razorpay deposit. Fire-and-forget.
      const telegramDashService = req.app.get('telegramDashService');
      if (telegramDashService) {
        db.pool.query('SELECT id, username, email, phone FROM users WHERE id = ?', [order.user_id])
          .then(([urows]) => {
            if (urows[0]) {
              telegramDashService.notifyDepositPaid({
                user: urows[0],
                amount: order.zynk_amount,
                bonusAmount: order.bonus_amount || 0,
                priceLabel: `${parseFloat(order.price)} INR`,
                orderId: lootOrderId,
                paymentId: payload.razorpayPaymentId || null,
              }).catch(() => {});
            }
          })
          .catch(() => {});
      }

      return res.json({ success: true, message: 'Deposit credited' });
    }

    // Any non-success result → mark the order failed (only from a non-terminal state).
    if (['pending', 'awaiting_approval', 'approved'].includes(order.status)) {
      await connection.execute(
        `UPDATE zynk_orders SET status = 'failed' WHERE id = ?`,
        [lootOrderId]
      );
    }
    await connection.commit();
    return res.json({ success: true, message: 'Marked failed' });
  } catch (error) {
    await connection.rollback();
    console.error('Mentra callback error:', error);
    return res.status(500).json({ success: false, message: 'Callback processing failed' });
  } finally {
    connection.release();
  }
});

module.exports = router;
