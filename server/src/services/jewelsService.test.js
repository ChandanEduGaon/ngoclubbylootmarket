/**
 * Jewels slot service against a small in-memory stand-in for MySQL that understands exactly the
 * statements the service runs (an unknown statement fails the test).
 */
const J = require('../utils/jewelsRules');

const db = { users: new Map(), sessions: new Map(), gameBets: [], transactions: [] };
let snap = null;
const dump = () => JSON.stringify({ u: [...db.users], s: [...db.sessions], g: db.gameBets, t: db.transactions });
const load = (j) => { const o = JSON.parse(j); db.users = new Map(o.u); db.sessions = new Map(o.s); db.gameBets = o.g; db.transactions = o.t; };

function run(raw, p = []) {
  const sql = raw.replace(/\s+/g, ' ').trim();
  if (sql === 'SELECT username, balance FROM users WHERE id = ? FOR UPDATE') { const u = db.users.get(p[0]); return [u ? [{ ...u }] : []]; }
  if (sql === 'UPDATE users SET balance = ? WHERE id = ?') { db.users.get(p[1]).balance = p[0]; return [{}]; }
  if (sql === 'INSERT IGNORE INTO jewels_sessions (user_id) VALUES (?)') {
    if (!db.sessions.has(p[0])) db.sessions.set(p[0], { user_id: p[0], free_remaining: 0, free_total: 0, free_played: 0, free_bet: '0.00', free_win: '0.00' });
    return [{}];
  }
  if (/^SELECT \* FROM jewels_sessions WHERE user_id = \?( FOR UPDATE)?$/.test(sql)) { const s = db.sessions.get(p[0]); return [s ? [{ ...s }] : []]; }
  if (sql.startsWith('UPDATE jewels_sessions SET free_remaining = ?')) {
    Object.assign(db.sessions.get(p[5]), { free_remaining: p[0], free_total: p[1], free_played: p[2], free_bet: p[3], free_win: p[4] });
    return [{}];
  }
  if (sql.startsWith('INSERT INTO game_bets')) { db.gameBets.push(p); return [{ insertId: db.gameBets.length }]; }
  if (sql.startsWith('INSERT INTO transactions')) { db.transactions.push(p); return [{ insertId: db.transactions.length }]; }
  throw new Error(`fake db: unhandled SQL: ${sql}`);
}

const mockDb = {
  pool: { query: async (sql, p) => run(sql, p) },
  getConnection: async () => ({
    beginTransaction: async () => { snap = dump(); },
    commit: async () => { snap = null; },
    rollback: async () => { if (snap) load(snap); snap = null; },
    execute: async (sql, p) => run(sql, p),
    release: () => {},
  }),
};
jest.mock('../config/database', () => mockDb);
const JewelsService = require('./jewelsService');

// stops that show exactly 3 scatters (reels 0, 1, 2) and no line win worth checking here
function stopsWithScatters(n) {
  for (;;) {
    const stops = Array.from({ length: 5 }, () => Math.floor(Math.random() * 32));
    if (J.evaluateSpin(stops, 1).scatters === n) return stops;
  }
}
function losingStops() {
  for (;;) {
    const stops = Array.from({ length: 5 }, () => Math.floor(Math.random() * 32));
    const e = J.evaluateSpin(stops, 1);
    if (e.totalWin === 0 && e.scatters < 3) return stops;
  }
}
const bal = (id) => parseFloat(db.users.get(id).balance);

beforeEach(() => {
  db.users = new Map([[1, { username: 'alice', balance: '100.00' }]]);
  db.sessions = new Map();
  db.gameBets = [];
  db.transactions = [];
});

test('paid spin: debit, pay exactly what the rules say, record it', async () => {
  const svc = new JewelsService(null);
  const stops = [J.STRIPS[0].indexOf('7'), J.STRIPS[1].indexOf('7'), J.STRIPS[2].indexOf('7'), 0, 0];
  const out = await svc.spin(1, 20, { drawStops: () => stops });
  const expected = J.evaluateSpin(stops, 20, 1).totalWin;
  expect(out.totalWin).toBe(expected);
  expect(bal(1)).toBeCloseTo(100 - 20 + expected, 2);
  expect(out.newBalance).toBeCloseTo(bal(1), 2);
  expect(db.gameBets[0][1]).toBe('20.00'); // stake
  expect(db.transactions[0][1]).toBe('20.00'); // game_bet debit
});

test('bet limits and balance are enforced; a failed spin changes nothing', async () => {
  const svc = new JewelsService(null);
  await expect(svc.spin(1, 0.5)).rejects.toThrow('Minimum bet');
  await expect(svc.spin(1, 1001)).rejects.toThrow('Maximum bet');
  await expect(svc.spin(1, 'abc')).rejects.toThrow('Minimum bet');
  await expect(svc.spin(1, 150)).rejects.toThrow('Insufficient balance');
  expect(bal(1)).toBe(100);
  expect(db.gameBets).toHaveLength(0);
});

test('free spins: trigger, play at the trigger bet with no debit, retrigger, then end', async () => {
  const svc = new JewelsService(null);
  const trigger = await svc.spin(1, 10, { drawStops: () => stopsWithScatters(3) });
  expect(trigger.freeSpinsAwarded).toBe(10);
  expect(trigger.free).toMatchObject({ remaining: 10, total: 10, bet: 10, active: true });
  let balance = bal(1);

  // a free spin ignores the requested amount (even one the player cannot afford)
  const f1 = await svc.spin(1, 999, { drawStops: losingStops });
  expect(f1).toMatchObject({ isFree: true, bet: 10, multiplier: 3, bet_amount: 0 });
  expect(bal(1)).toBe(balance); // nothing debited, nothing won
  expect(f1.free).toMatchObject({ remaining: 9, played: 1 });

  // retrigger during free spins adds 10 more
  const f2 = await svc.spin(1, 10, { drawStops: () => stopsWithScatters(3) });
  expect(f2.free).toMatchObject({ remaining: 18, total: 20, played: 2 });
  expect(f2.totalWin).toBe(J.evaluateSpin(f2.stops, 10, 3).totalWin);
  balance = bal(1);

  let last;
  for (let i = 0; i < 18; i++) last = await svc.spin(1, 10, { drawStops: losingStops });
  expect(last.freeSummary).toMatchObject({ total: 20, bet: 10 });
  expect(last.freeSummary.win).toBeCloseTo(f2.totalWin, 2);
  expect(last.free.active).toBe(false);
  expect(bal(1)).toBe(balance);

  // back to paid spins
  const paid = await svc.spin(1, 5, { drawStops: losingStops });
  expect(paid.isFree).toBe(false);
  expect(bal(1)).toBe(balance - 5);
  const st = await svc.getState(1);
  expect(st.free.active).toBe(false);
});

test('an automatic free spin with none left is refused, not charged', async () => {
  const svc = new JewelsService(null);
  await expect(svc.spin(1, 10, { expectFree: true, drawStops: losingStops })).rejects.toThrow('No free spins left');
  expect(bal(1)).toBe(100);
  expect(db.gameBets).toHaveLength(0);
});
