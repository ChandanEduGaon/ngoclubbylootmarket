const db = require('../config/database');

// Idempotent boot-time schema for the bonus module (services/bonusService.js).
//  1. bonus_claims.type gains 'cashback', 'reload' and 'milestone' (existing
//     values are kept; the column is only changed when something is missing).
//  2. bonus_claims.ref + UNIQUE (user_id, type, ref): which milestone a claim
//     was for, so a milestone can only ever be credited once. Other types
//     leave ref NULL, and NULLs never collide.
//  3. Default settings for the new types (admin edits them in Settings;
//     0 turns a bonus off).

const NEEDED_TYPES = ['daily', 'weekly', 'monthly', 'first_deposit', 'cashback', 'reload', 'milestone'];

const DEFAULT_SETTINGS = [
  ['bonus_cashback_percent', '5', 'Weekly cashback: % of net game losses returned (0 = off)'],
  ['bonus_cashback_cap', '500', 'Weekly cashback: maximum paid per claim'],
  ['bonus_cashback_min_loss', '100', 'Weekly cashback: minimum net loss to qualify'],
  ['bonus_cashback_cooldown_hours', '168', 'Cashback: hours between claims (also the loss window)'],
  ['bonus_reload_percent', '5', 'Reload: % of deposits in the window, once wagered 1x (0 = off)'],
  ['bonus_reload_cap', '250', 'Reload: maximum paid per claim'],
  ['bonus_reload_min_deposit', '500', 'Reload: minimum deposits in the window to qualify'],
  ['bonus_reload_cooldown_hours', '168', 'Reload: hours between claims (also the deposit window)'],
  ['bonus_milestones',
    '[{"wager":1000,"reward":10},{"wager":5000,"reward":40},{"wager":25000,"reward":150},{"wager":100000,"reward":500},{"wager":500000,"reward":2000}]',
    'Wager milestones: JSON list of {wager, reward}, each paid once'],
];

async function columnInfo(table, column) {
  const [rows] = await db.pool.query(
    `SELECT COLUMN_TYPE AS type FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
    [table, column]
  );
  return rows[0] || null;
}

async function indexExists(table, index) {
  const [rows] = await db.pool.query(
    `SELECT COUNT(*) AS c FROM information_schema.STATISTICS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ?`,
    [table, index]
  );
  return Number(rows[0].c) > 0;
}

const ensureBonusSchema = async () => {
  const typeCol = await columnInfo('bonus_claims', 'type');
  if (!typeCol) {
    console.warn('[Bonus] bonus_claims table missing (run migration 051); skipping bonus schema');
    return;
  }

  // Keep every value already in the ENUM, add the missing ones.
  const current = (typeCol.type.match(/'((?:[^']|'')*)'/g) || []).map((v) => v.slice(1, -1));
  const missing = NEEDED_TYPES.filter((t) => !current.includes(t));
  if (missing.length) {
    const all = [...current, ...missing].map((v) => `'${v.replace(/'/g, "''")}'`).join(', ');
    await db.pool.query(`ALTER TABLE bonus_claims MODIFY COLUMN type ENUM(${all}) NOT NULL`);
    console.log(`[Bonus] bonus_claims.type now allows: ${missing.join(', ')}`);
  }

  if (!(await columnInfo('bonus_claims', 'ref'))) {
    await db.pool.query('ALTER TABLE bonus_claims ADD COLUMN ref VARCHAR(32) NULL AFTER type');
    console.log('[Bonus] Added bonus_claims.ref');
  }
  if (!(await indexExists('bonus_claims', 'uniq_user_type_ref'))) {
    await db.pool.query('ALTER TABLE bonus_claims ADD UNIQUE KEY uniq_user_type_ref (user_id, type, ref)');
  }

  for (const [key, value, description] of DEFAULT_SETTINGS) {
    await db.pool.query(
      'INSERT IGNORE INTO settings (setting_key, setting_value, description) VALUES (?, ?, ?)',
      [key, value, description]
    );
  }
};

module.exports = ensureBonusSchema;
