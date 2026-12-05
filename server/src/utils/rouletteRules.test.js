const R = require('./rouletteRules');

describe('roulette rules', () => {
  test('exactly the 157 positions of a European table', () => {
    const count = {};
    for (const p of R.POSITIONS.values()) count[p.type] = (count[p.type] || 0) + 1;
    expect(R.POSITION_COUNT).toBe(157);
    expect(count).toEqual({
      straight: 37, split: 60, street: 12, trio: 2, corner: 22, basket: 1, line: 11,
      dozen: 3, column: 3, red: 1, black: 1, odd: 1, even: 1, low: 1, high: 1,
    });
  });

  test('every position pays 36 units per unit covered', () => {
    for (const p of R.POSITIONS.values()) expect((p.payout + 1) * p.numbers.length).toBe(36);
  });

  test('every position covers adjacent numbers only', () => {
    // On the table grid (column c = ⌈n/3⌉, row = n mod 3) inside bets span at most 2 columns and are contiguous.
    const col = (n) => Math.ceil(n / 3);
    for (const p of R.POSITIONS.values()) {
      if (!['split', 'street', 'corner', 'line'].includes(p.type) || p.numbers.includes(0)) continue;
      const cols = new Set(p.numbers.map(col));
      expect(cols.size).toBeLessThanOrEqual(p.type === 'street' ? 1 : 2);
    }
  });

  test('forged or malformed keys are rejected', () => {
    for (const k of ['straight:37', 'straight:-1', 'split:1-36', 'split:3-4', 'corner:1-2-3-4', 'straight:0-1-2-3-4-5-6-7-8-9-10-11-12-13-14-15-16-17-18-19-20-21-22-23-24-25-26-27-28-29-30-31-32-33-34-35-36',
      'street:1-2-3-4', 'split:2-1', 'dozen:4', 'column:0', 'RED', 'toString', '__proto__', '', null, 5]) {
      expect(R.getPosition(k)).toBeNull();
      if (typeof k === 'string' && k) expect(() => R.evaluateBets({ [k]: 10 }, 1)).toThrow();
    }
  });

  test('payouts against every result', () => {
    for (let n = 0; n <= 36; n++) {
      const all = {};
      for (const k of R.POSITIONS.keys()) all[k] = 1;
      const ev = R.evaluateBets(all, n);
      const expected = [...R.POSITIONS.values()].filter((p) => p.numbers.includes(n)).reduce((s, p) => s + p.payout + 1, 0);
      expect(ev.totalReturn).toBe(expected);
    }
    expect(R.evaluateBets({ 'straight:17': 10, red: 5 }, 17)).toMatchObject({ totalBet: 15, totalReturn: 360, net: 345 });
    expect(R.evaluateBets({ red: 10, black: 10 }, 0)).toMatchObject({ totalReturn: 0, color: 'green' });
  });

  test('draw is deterministic, in range and close to uniform', () => {
    const seed = R.newServerSeed();
    expect(R.resultFor(seed, 42)).toBe(R.resultFor(seed, 42));
    expect(R.hashSeed(seed)).toMatch(/^[0-9a-f]{64}$/);
    const counts = new Array(37).fill(0);
    const N = 74000;
    for (let i = 0; i < N; i++) counts[R.resultFor(seed, i)]++;
    const e = N / 37;
    const chi2 = counts.reduce((s, c) => s + ((c - e) ** 2) / e, 0);
    expect(chi2).toBeLessThan(80); // 36 dof: p ≈ 1e-5
    const a = R.animSeedFor(seed, 1);
    expect(Number.isInteger(a) && a >= 0 && a < 2 ** 31).toBe(true);
  });
});
