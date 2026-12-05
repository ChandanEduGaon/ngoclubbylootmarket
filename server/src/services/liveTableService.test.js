/**
 * Round-trip tests for the Live Casino engine (liveTableService) with roulette and Big Six,
 * against a small in-memory stand-in for MySQL that understands exactly the statements the
 * engine runs (an unknown statement fails the test, so new SQL must be added here too).
 */

// ── in-memory database ────────────────────────────────────────────────────
const state = { users: new Map(), rounds: {}, bets: {}, transactions: [], gameBets: [], ids: { round: 0, bet: 0, gb: 0 } };
let snapshot = null;

function tableOf(sql, kind) {
  const m = sql.match(new RegExp(`(\\w+)_${kind}\\b`));
  if (!m) throw new Error(`no ${kind} table in: ${sql}`);
  const t = m[1];
  if (kind === 'rounds') return (state.rounds[t] ||= []);
  return (state.bets[t] ||= []);
}

function run(sqlRaw, p = []) {
  const sql = sqlRaw.replace(/\s+/g, ' ').trim();
  let m;
  // users
  if (/^SELECT (username, )?balance FROM users WHERE id = \? FOR UPDATE$/.test(sql)) {
    const u = state.users.get(p[0]);
    return [u ? [{ ...u }] : []];
  }
  if (sql === 'UPDATE users SET balance = ? WHERE id = ?') {
    state.users.get(p[1]).balance = p[0];
    return [{ affectedRows: 1 }];
  }
  if (sql.startsWith('INSERT INTO transactions')) { state.transactions.push(p); return [{ insertId: state.transactions.length }]; }
  if (sql.startsWith('INSERT INTO game_bets')) { state.gameBets.push(p); return [{ insertId: ++state.ids.gb }]; }
  // rounds
  if (sql.includes('_rounds')) {
    const R = tableOf(sql, 'rounds');
    if ((m = sql.match(/^SELECT id, status, result FROM \w+ WHERE status IN \('betting', 'spinning'\)$/))) {
      return [R.filter((r) => r.status === 'betting' || r.status === 'spinning').map((r) => ({ ...r }))];
    }
    if (/^SELECT id, period_id, result FROM \w+ WHERE status = 'settled' ORDER BY id DESC LIMIT \?$/.test(sql)) {
      return [R.filter((r) => r.status === 'settled').sort((a, b) => b.id - a.id).slice(0, p[0]).map((r) => ({ id: r.id, period_id: r.period_id, result: r.result }))];
    }
    if (/^SELECT period_id FROM \w+ WHERE period_id LIKE \? ORDER BY id DESC LIMIT 1$/.test(sql)) {
      const prefix = p[0].replace('%', '');
      return [R.filter((r) => String(r.period_id || '').startsWith(prefix)).sort((a, b) => b.id - a.id).slice(0, 1).map((r) => ({ period_id: r.period_id }))];
    }
    if (/^SELECT period_id FROM \w+ WHERE id = \?$/.test(sql)) {
      return [R.filter((r) => r.id === p[0]).map((r) => ({ period_id: r.period_id }))];
    }
    if (/^INSERT INTO \w+ \(period_id, seed_hash, server_seed, status, betting_ends_at\)/.test(sql)) {
      if (R.some((r) => r.period_id === p[0])) throw new Error('duplicate period_id');
      const id = ++state.ids.round;
      R.push({ id, period_id: p[0], seed_hash: p[1], server_seed: p[2], status: 'betting', result: null });
      return [{ insertId: id }];
    }
    const row = (id) => R.find((r) => r.id === id);
    if (/SET result = \?, anim_seed = \? WHERE id = \?$/.test(sql)) { Object.assign(row(p[2]), { result: p[0], anim_seed: p[1] }); return [{ affectedRows: 1 }]; }
    if (/SET status = 'spinning', spin_started_at = \? WHERE id = \?$/.test(sql)) { row(p[1]).status = 'spinning'; return [{ affectedRows: 1 }]; }
    if (/SET status = 'cancelled' WHERE id = \? AND status = 'betting'$/.test(sql)) {
      const r = row(p[0]); if (r.status === 'betting') r.status = 'cancelled'; return [{ affectedRows: 1 }];
    }
    if (/SET status = 'settled', settled_at = NOW\(3\), total_wager = \?, total_payout = \?, player_count = \? WHERE id = \?$/.test(sql)) {
      Object.assign(row(p[3]), { status: 'settled', total_wager: p[0], total_payout: p[1], player_count: p[2] }); return [{ affectedRows: 1 }];
    }
  }
  // bets
  if (sql.includes('_bets')) {
    const B = tableOf(sql, 'bets');
    const active = (roundId, userId) => B.filter((b) => b.round_id === roundId && (userId == null || b.user_id === userId) && b.status === 'active');
    if (/^SELECT DISTINCT user_id FROM \w+ WHERE round_id = \? AND status = 'active'$/.test(sql)) {
      return [[...new Set(active(p[0]).map((b) => b.user_id))].map((user_id) => ({ user_id }))];
    }
    if (/^SELECT (id, )?(bet_key, )?amount FROM \w+ WHERE round_id = \? AND user_id = \? AND status = 'active'( FOR UPDATE)?$/.test(sql)) {
      return [active(p[0], p[1]).map((b) => ({ ...b }))];
    }
    if (/^UPDATE \w+ SET status = 'refunded', settled_at = NOW\(3\) WHERE round_id = \? AND user_id = \? AND status = 'active'$/.test(sql)) {
      for (const b of active(p[0], p[1])) b.status = 'refunded'; return [{ affectedRows: 1 }];
    }
    if (/^UPDATE \w+ SET status = \?, win_amount = \?, settled_at = NOW\(3\) WHERE id = \? AND status = 'active'$/.test(sql)) {
      const b = B.find((x) => x.id === p[2] && x.status === 'active');
      if (b) Object.assign(b, { status: p[0], win_amount: p[1] });
      return [{ affectedRows: b ? 1 : 0 }];
    }
    if (/^INSERT INTO \w+ \(round_id, user_id, bet_key, amount, status\) VALUES \(\?, \?, \?, \?, 'active'\) ON DUPLICATE KEY UPDATE amount = amount \+ \?$/.test(sql)) {
      const b = B.find((x) => x.round_id === p[0] && x.user_id === p[1] && x.bet_key === p[2]);
      if (b) b.amount = (parseFloat(b.amount) + parseFloat(p[4])).toFixed(2);
      else B.push({ id: ++state.ids.bet, round_id: p[0], user_id: p[1], bet_key: p[2], amount: p[3], status: 'active', win_amount: '0' });
      return [{ affectedRows: 1 }];
    }
    if (/^UPDATE \w+ SET amount = amount - \? WHERE round_id = \? AND user_id = \? AND bet_key = \? AND status = 'active' AND amount >= \?$/.test(sql)) {
      const b = active(p[1], p[2]).find((x) => x.bet_key === p[3] && parseFloat(x.amount) >= parseFloat(p[4]));
      if (b) b.amount = (parseFloat(b.amount) - parseFloat(p[0])).toFixed(2);
      return [{ affectedRows: b ? 1 : 0 }];
    }
    if (/^DELETE FROM \w+ WHERE round_id = \? AND user_id = \? AND status = 'active'( AND amount <= 0)?$/.test(sql)) {
      const onlyZero = sql.endsWith('amount <= 0');
      const keep = B.filter((b) => !(b.round_id === p[0] && b.user_id === p[1] && b.status === 'active' && (!onlyZero || parseFloat(b.amount) <= 0)));
      B.length = 0; B.push(...keep);
      return [{ affectedRows: 1 }];
    }
    if (/^SELECT COALESCE\(SUM\(amount\), 0\) AS wager/.test(sql)) {
      const rows = B.filter((b) => b.round_id === p[0] && (b.status === 'won' || b.status === 'lost'));
      return [[{ wager: rows.reduce((s, b) => s + parseFloat(b.amount), 0), payout: rows.reduce((s, b) => s + parseFloat(b.win_amount), 0), players: new Set(rows.map((b) => b.user_id)).size }]];
    }
  }
  throw new Error(`fake db: unhandled SQL: ${sql}`);
}

const snapshotAll = () => JSON.stringify({ users: [...state.users.entries()], rounds: state.rounds, bets: state.bets, transactions: state.transactions, gameBets: state.gameBets });
const restoreAll = (j) => {
  const o = JSON.parse(j);
  state.users = new Map(o.users); state.rounds = o.rounds; state.bets = o.bets; state.transactions = o.transactions; state.gameBets = o.gameBets;
};

const mockDb = {
  pool: { query: async (sql, p) => run(sql, p) },
  getConnection: async () => ({
    beginTransaction: async () => { snapshot = snapshotAll(); },
    commit: async () => { snapshot = null; },
    rollback: async () => { if (snapshot) restoreAll(snapshot); snapshot = null; },
    execute: async (sql, p) => run(sql, p),
    release: () => {},
  }),
};
jest.mock('../config/database', () => mockDb);

const RouletteService = require('./rouletteService');
const BigSixService = require('./bigsixService');
const bigsix = require('../utils/bigsixRules');

const balance = (id) => parseFloat(state.users.get(id).balance);
const fakeIo = () => {
  const sent = [];
  return { sent, to: (room) => ({ emit: (ev, data) => sent.push({ room, ev, data }) }) };
};

async function openRound(svc) {
  svc.running = true;
  await svc._openRound();
  clearTimeout(svc.timer);
  return svc.round;
}
async function spinAndSettle(svc) {
  await svc._spin();
  clearTimeout(svc.timer);
  await svc._finishRound();
  clearTimeout(svc.timer);
  clearTimeout(svc.boardTimer);
}

beforeEach(() => {
  state.users = new Map([[1, { username: 'alice', balance: '1000.00' }], [2, { username: 'bob', balance: '50.00' }]]);
  state.rounds = {}; state.bets = {}; state.transactions = []; state.gameBets = [];
  state.ids = { round: 0, bet: 0, gb: 0 };
});

describe('roulette on the live-table engine', () => {
  test('bet, undo, spin and pay', async () => {
    const io = fakeIo();
    const svc = new RouletteService(io);
    const r = await openRound(svc);
    r.result = 17; // fix the outcome for the test

    const a = await svc.placeBets(1, { roundId: r.id, bets: { 'straight:17': 10, red: 5, 'split:17-20': 4 } });
    expect(a.total).toBe(19);
    expect(balance(1)).toBe(981);
    await svc.placeBets(1, { bets: { 'straight:17': 10 } }); // chips on the same spot add up
    expect(balance(1)).toBe(971);

    const u = await svc.undo(1, { roundId: r.id, bets: { red: 5 } });
    expect(u.bets).toEqual({ 'straight:17': 20, 'split:17-20': 4 });
    expect(balance(1)).toBe(976);

    await spinAndSettle(svc);
    // straight 20 × 36 = 720, split 4 × 18 = 72
    expect(balance(1)).toBe(976 + 792);
    expect(state.gameBets).toHaveLength(1);
    expect(state.gameBets[0][1]).toBe('roulette');
    expect(io.sent.some((m) => m.ev === 'roulette:payout' && m.data.totalReturn === 792)).toBe(true);
    // the number went out on the spin event, not before
    const spin = io.sent.find((m) => m.ev === 'roulette:spin');
    expect(spin.data.result).toBe(17);
    expect(io.sent.findIndex((m) => m.ev === 'roulette:betting')).toBeLessThan(io.sent.indexOf(spin));

    // settling again pays nothing more (exactly once)
    await svc._settleRound(r.id, 17);
    expect(balance(1)).toBe(976 + 792);
  });

  test('rejects forged keys, limits, short balance and late bets', async () => {
    const svc = new RouletteService(fakeIo());
    const r = await openRound(svc);
    expect(() => svc.placeBets(1, { bets: { 'straight:0-1-2-3-4-5-6-7-8-9-10-11-12-13-14-15-16-17-18-19-20-21-22-23-24-25-26-27-28-29-30-31-32-33-34-35-36': 1 } })).toThrow('Invalid bet position');
    expect(() => svc.placeBets(1, { bets: { red: 0.5 } })).toThrow('Minimum chip');
    expect(() => svc.placeBets(1, { bets: { red: 6000 } })).toThrow('Position limit');
    await expect(svc.placeBets(2, { bets: { red: 60 } })).rejects.toThrow('Insufficient balance');
    expect(balance(2)).toBe(50); // rolled back
    expect(() => svc.placeBets(1, { roundId: r.id + 1, bets: { red: 1 } })).toThrow('round has ended');
    r.bettingEndsAt = Date.now() - 1; // the lock has passed
    expect(() => svc.placeBets(1, { bets: { red: 1 } })).toThrow('Betting is closed');
    clearTimeout(svc.boardTimer);
  });

  test('clear refunds everything; undo of a chip that is not there fails', async () => {
    const svc = new RouletteService(fakeIo());
    await openRound(svc);
    await svc.placeBets(1, { bets: { red: 10, 'straight:3': 5 } });
    await expect(svc.undo(1, { bets: { black: 10 } })).rejects.toThrow('Nothing to undo');
    const c = await svc.clear(1, {});
    expect(c.refunded).toBe(15);
    expect(balance(1)).toBe(1000);
    clearTimeout(svc.boardTimer);
  });

  test('restart: betting rounds are refunded, spinning rounds are paid', async () => {
    const a = new RouletteService(fakeIo());
    const r1 = await openRound(a);
    await a.placeBets(1, { bets: { red: 100 } });
    expect(balance(1)).toBe(900);
    a.stop(); clearTimeout(a.boardTimer);

    const b = new RouletteService(fakeIo());
    await b._recover();
    expect(balance(1)).toBe(1000);
    expect(state.rounds.roulette.find((x) => x.id === r1.id).status).toBe('cancelled');

    const r2 = await openRound(b);
    r2.result = 1; // red
    await b.placeBets(1, { bets: { red: 100 } });
    // the round is recorded as spinning, then the process dies before paying
    run(`UPDATE roulette_rounds SET result = ?, anim_seed = ? WHERE id = ?`, [1, 0, r2.id]);
    run(`UPDATE roulette_rounds SET status = 'spinning', spin_started_at = ? WHERE id = ?`, [new Date(), r2.id]);
    b.stop(); clearTimeout(b.boardTimer);
    const c = new RouletteService(fakeIo());
    await c._recover();
    expect(balance(1)).toBe(1100);
  });
});

describe('big six on the live-table engine', () => {
  test('pays the segment the server drew', async () => {
    const io = fakeIo();
    const svc = new BigSixService(io);
    const r = await openRound(svc);
    r.result = bigsix.SEQUENCE.indexOf('joker');
    await svc.placeBets(1, { bets: { joker: 10, s1: 20 } });
    expect(balance(1)).toBe(970);
    await spinAndSettle(svc);
    expect(balance(1)).toBe(970 + 410);
    expect(state.gameBets[0][1]).toBe('big_six');
    expect(state.rounds.bigsix[0].status).toBe('settled');
    expect(() => svc.placeBets(1, { bets: { s3: 1 } })).toThrow();
  });

  test('the next round carries where the wheel stopped', async () => {
    const io = fakeIo();
    const svc = new BigSixService(io);
    const r = await openRound(svc);
    r.result = 5;
    await spinAndSettle(svc);
    const r2 = await openRound(svc);
    expect(r2.prevResult).toBe(5);
    await svc._spin();
    clearTimeout(svc.timer); clearTimeout(svc.boardTimer);
    const spin = io.sent.filter((m) => m.ev === 'bigsix:spin').pop();
    expect(spin.data.prevResult).toBe(5);
  });
});

describe('round ids', () => {
  const { dayStamp } = require('../utils/roundId');
  test('YYYYMMDD + game code + 4-digit daily sequence, and the draw uses that id', async () => {
    const io = fakeIo();
    const svc = new BigSixService(io);
    const r1 = await openRound(svc);
    expect(r1.periodId).toBe(`${dayStamp()}100001`);
    expect(r1.result).toBe(bigsix.resultFor(r1.seed, r1.periodId));
    await spinAndSettle(svc);
    const r2 = await openRound(svc);
    expect(r2.periodId).toBe(`${dayStamp()}100002`);
    expect(io.sent.find((m) => m.ev === 'bigsix:betting').data.periodId).toBe(r1.periodId);
    clearTimeout(svc.boardTimer);

    const roul = new RouletteService(fakeIo());
    expect((await openRound(roul)).periodId).toBe(`${dayStamp()}110001`);
    clearTimeout(roul.boardTimer);
  });
});
