const db = require('../config/database');

// Idempotent boot-time schema for the amount-based manual deposit system
// (services/depositService.js). Safe to run on every start, and safe on a
// database where some of these columns were already added by hand.
//
//  1. zynk_orders.failure_reason: why an order ended failed / rejected
//     (user cancel or the admin's rejection reason).
//  2. zynk_orders.idempotency_key + UNIQUE (user_id, idempotency_key): a
//     retried create request (double tap, flaky network) returns the same
//     order instead of creating a second one.
//  3. deposit_events: append-only audit trail of every status change, who
//     made it (user / admin).
//  4. Roles with the removed "orders" permission get "deposits".
//  5. Default deposit options in `settings` (admin edits them on the
//     Payments page): minimum, maximum and the preset amounts.

async function columnExists(table, column) {
  const [rows] = await db.pool.query(
    `SELECT COUNT(*) AS c FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
    [table, column]
  );
  return Number(rows[0].c) > 0;
}

async function indexExists(table, index) {
  const [rows] = await db.pool.query(
    `SELECT COUNT(*) AS c FROM information_schema.STATISTICS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ?`,
    [table, index]
  );
  return Number(rows[0].c) > 0;
}

const ORDER_COLUMNS = [
  ['failure_reason', 'VARCHAR(255) NULL'],
  ['idempotency_key', 'VARCHAR(64) NULL'],
];

const DEFAULT_SETTINGS = [
  ['deposit_min_amount', '100', 'Deposit: minimum amount per deposit (INR)'],
  ['deposit_max_amount', '100000', 'Deposit: maximum amount per deposit (INR)'],
  ['deposit_presets', '[100,500,1000,2000,5000,10000]', 'Deposit: quick amount options shown to users (JSON array, INR)'],
];

const ensureDepositSchema = async () => {
  for (const [name, def] of ORDER_COLUMNS) {
    if (!(await columnExists('zynk_orders', name))) {
      await db.pool.query(`ALTER TABLE zynk_orders ADD COLUMN ${name} ${def}`);
      console.log(`[Deposits] Added zynk_orders.${name}`);
    }
  }

  if (!(await indexExists('zynk_orders', 'uniq_user_idempotency'))) {
    await db.pool.query(
      'ALTER TABLE zynk_orders ADD UNIQUE KEY uniq_user_idempotency (user_id, idempotency_key)'
    );
  }
  if (!(await indexExists('zynk_orders', 'idx_payment_reference'))) {
    await db.pool.query('ALTER TABLE zynk_orders ADD INDEX idx_payment_reference (payment_reference)');
  }

  await db.pool.query(`
    CREATE TABLE IF NOT EXISTS deposit_events (
      id BIGINT AUTO_INCREMENT PRIMARY KEY,
      order_id INT NOT NULL,
      from_status VARCHAR(32) NULL,
      to_status VARCHAR(32) NOT NULL,
      actor_type VARCHAR(16) NOT NULL,
      actor_id INT NULL,
      note VARCHAR(255) NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_order (order_id, created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  // The Orders admin page was merged into Deposits: roles that could approve
  // orders keep that ability through the deposits module.
  try {
    await db.pool.query(
      `UPDATE admin_roles
          SET permissions = JSON_ARRAY_APPEND(permissions, '$', 'deposits')
        WHERE JSON_CONTAINS(permissions, '"orders"')
          AND NOT JSON_CONTAINS(permissions, '"deposits"')`
    );
  } catch (err) {
    console.warn('[Deposits] Could not migrate orders role permissions:', err.message);
  }

  for (const [key, value, description] of DEFAULT_SETTINGS) {
    await db.pool.query(
      'INSERT IGNORE INTO settings (setting_key, setting_value, description) VALUES (?, ?, ?)',
      [key, value, description]
    );
  }
};

module.exports = ensureDepositSchema;
