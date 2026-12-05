const db = require('../config/database');

/**
 * Next public account ID: registration year + 5-digit yearly sequence,
 * e.g. 202600001, 202600002 … (grows to 6+ digits past 99,999 in a year
 * rather than wrapping).
 *
 * The counter row is incremented and read in ONE statement via
 * LAST_INSERT_ID(expr), so concurrent registrations can never get the same
 * number, and it works through the connection pool (the value comes back in
 * this statement's own result).
 */
async function nextAccountId(conn = db.pool, date = new Date()) {
  const year = date.getFullYear();
  const [result] = await conn.query(
    `INSERT INTO account_id_counters (year, last_seq) VALUES (?, LAST_INSERT_ID(1))
     ON DUPLICATE KEY UPDATE last_seq = LAST_INSERT_ID(last_seq + 1)`,
    [year]
  );
  const seq = Number(result.insertId);
  if (!seq) throw new Error('Could not allocate account id');
  return `${year}${String(seq).padStart(5, '0')}`;
}

module.exports = { nextAccountId };
