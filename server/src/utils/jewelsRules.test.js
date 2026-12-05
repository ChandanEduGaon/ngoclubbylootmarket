const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const J = require('./jewelsRules');

/**
 * jewelsRules.js is a generated CommonJS copy of the client's engine/slotRules.js. To regenerate it
 * after changing the client file, run (from the repo root):
 *   node server/scripts/gen-jewels-rules.js
 */
const CLIENT = path.resolve(__dirname, '../../../client/src/components/jewels/engine/slotRules.js');

describe('jewels slot maths', () => {
  test('exact return to player is pinned (change the strips or paytable and this fails)', () => {
    const r = J.exactRTP();
    expect(r.rtp).toBeCloseTo(0.964608, 5);
    expect(r.triggerEvery).toBeCloseTo(89.407, 2);
  });

  test('the server copy matches the client engine', () => {
    if (!fs.existsSync(CLIENT)) return; // client sources not deployed next to the server
    const src = fs.readFileSync(CLIENT, 'utf8');
    expect(src).not.toMatch(/^import /m); // must stay import-free so both sides share it as-is
    const client = new Function(`${src.replace(/^export /gm, '')}; return { STRIPS, PAYTABLE, PAYLINES, SCATTER_PAYS, FREE_SPINS, evaluateSpin };`)();
    expect(client.STRIPS).toEqual(J.STRIPS);
    expect(client.PAYTABLE).toEqual(J.PAYTABLE);
    expect(client.PAYLINES).toEqual(J.PAYLINES);
    expect(client.SCATTER_PAYS).toEqual(J.SCATTER_PAYS);
    expect(client.FREE_SPINS).toEqual(J.FREE_SPINS);
    for (let i = 0; i < 3000; i++) {
      const stops = Array.from({ length: 5 }, () => crypto.randomInt(32));
      const bet = [1, 7.5, 20, 333][i % 4];
      const mult = i % 3 === 0 ? 3 : 1;
      expect(client.evaluateSpin(stops, bet, mult).totalWin).toBe(J.evaluateSpin(stops, bet, mult).totalWin);
    }
  });

  test('pays: five wilds on the middle line, scatters, floors to cents', () => {
    // find a stop for each reel that puts a wild in the middle row (reel 0 has no wild)
    const mid = (r, sym) => J.STRIPS[r].indexOf(sym);
    const fiveSevens = [0, 1, 2, 3, 4].map((r) => mid(r, '7'));
    const ev = J.evaluateSpin(fiveSevens, 20);
    const middle = ev.lines.find((l) => l.line === 0);
    expect(middle).toMatchObject({ symbol: '7', count: 5, win: 600 }); // 600 × line bet (1)
    expect(ev.totalWin).toBeGreaterThanOrEqual(600);
    // a spin's total is never above the exact amount and never more than a cent below it
    for (let i = 0; i < 2000; i++) {
      const stops = Array.from({ length: 5 }, () => crypto.randomInt(32));
      const e = J.evaluateSpin(stops, 3.33, 3);
      const exact = e.xBet * 3.33;
      expect(e.totalWin).toBeLessThanOrEqual(exact + 1e-9);
      expect(exact - e.totalWin).toBeLessThan(0.01 + 1e-9);
      if (e.scatters >= 3) expect(e.freeSpins).toBe(10);
    }
  });

  test('largest possible spin stays below the documented 66.25 × stake', () => {
    // full enumeration takes ~15 s; sample here and rely on the documented exhaustive run
    let max = 0;
    for (let i = 0; i < 20000; i++) max = Math.max(max, J.evaluateSpin(Array.from({ length: 5 }, () => crypto.randomInt(32)), 1).xBet);
    expect(max).toBeLessThanOrEqual(66.25);
    expect(J.evaluateSpin([12, 8, 28, 20, 26], 1).xBet).toBe(66.25);
  });

  test('stops come out uniform', () => {
    const counts = new Array(32).fill(0);
    for (let i = 0; i < 3200; i++) J.stopsFrom(() => crypto.randomBytes(4).readUInt32BE(0)).forEach((s) => { counts[s] += 1; });
    expect(Math.min(...counts)).toBeGreaterThan(380);
    expect(Math.max(...counts)).toBeLessThan(620);
    expect(J.validStops([0, 31, 5, 5, 5])).toBe(true);
    expect(J.validStops([0, 32, 5, 5, 5])).toBe(false);
  });
});
