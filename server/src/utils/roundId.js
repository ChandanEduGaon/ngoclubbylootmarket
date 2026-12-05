/**
 * Round ids for the round-based games below (the 7-digit lottery keeps its own draw ids): YYYYMMDD + 2-digit game code + 4-digit daily sequence.
 *   e.g. 20261205100001 = Big Six, 5 Dec 2026, first round of the day.
 *
 * Game codes (one per lane / table; never reuse one):
 *   01–04  Mutka King lanes 30s · 1m · 5m · 10m
 *   05–08  UNO King lanes   30s · 1m · 5m · 10m   (09 reserved for UNO King)
 *   10     Big Six
 *   11     Roulette
 *   12     Sky Jet
 *
 * The sequence restarts at 0001 each day (server local date) and continues across restarts (it is
 * read back from the database). The fastest lanes (Sky Jet included) run under 2,900 rounds a day, well under 9,999; if a
 * game ever passed it, the sequence simply gets a fifth digit (ids stay unique).
 */

const ROUND_CODES = Object.freeze({
  mutka: Object.freeze({ 1: '01', 2: '02', 3: '03', 4: '04' }),
  uno: Object.freeze({ 1: '05', 2: '06', 3: '07', 4: '08' }),
  bigsix: '10',
  roulette: '11',
  crash: '12',
});

const pad = (n, w = 2) => String(n).padStart(w, '0');

/** YYYYMMDD of a date in the server's local time. */
const dayStamp = (d = new Date()) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;

const formatRoundId = (day, code, seq) => `${day}${code}${pad(seq, 4)}`;

/** Sequence part of an id that starts with day + code (also reads older, longer ids). */
const seqOf = (periodId) => {
  const n = parseInt(String(periodId).slice(10), 10);
  return Number.isFinite(n) ? n : 0;
};

/**
 * Next round id for `code` today. `query(sql, params)` runs against the pool; `table` holds a
 * period_id column and an auto-increment id.
 */
async function nextRoundId(query, table, code, now = new Date()) {
  if (!/^\d{2}$/.test(code)) throw new Error(`Bad round code ${code}`);
  const day = dayStamp(now);
  const [rows] = await query(
    `SELECT period_id FROM ${table} WHERE period_id LIKE ? ORDER BY id DESC LIMIT 1`,
    [`${day}${code}%`]
  );
  const seq = rows.length ? seqOf(rows[0].period_id) + 1 : 1;
  if (seq > 9999) console.warn(`[ROUND-ID] ${table} code ${code} passed 9999 rounds today`);
  return formatRoundId(day, code, seq);
}

module.exports = { ROUND_CODES, dayStamp, formatRoundId, seqOf, nextRoundId };
