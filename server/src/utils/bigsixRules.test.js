const path = require('path');
const fs = require('fs');
const B = require('./bigsixRules');
const { newServerSeed } = require('./liveFair');

describe('big six rules', () => {
  test('layout matches the client wheel exactly', () => {
    const file = path.resolve(__dirname, '../../../client/src/components/bigsix/engine/wheelLayout.js');
    if (!fs.existsSync(file)) return; // client sources not deployed next to the server
    // the client module is plain ESM with no imports: evaluate it without "export"
    const src = fs.readFileSync(file, 'utf8').replace(/^export /gm, '');
    const client = new Function(`${src}; return { SEQUENCE, SYMBOLS };`)();
    expect([...B.SEQUENCE]).toEqual(client.SEQUENCE);
    for (const k of B.SYMBOL_ORDER) expect(client.SYMBOLS[k].payout).toBe(B.SYMBOLS[k].payout);
  });

  test('54 segments with the standard counts', () => {
    expect(B.SEQUENCE).toHaveLength(54);
    const counts = {};
    for (const s of B.SEQUENCE) counts[s] = (counts[s] || 0) + 1;
    expect(counts).toEqual({ s1: 24, s2: 15, s5: 7, s10: 4, s20: 2, joker: 1, logo: 1 });
  });

  test('payouts', () => {
    const at = (sym) => B.SEQUENCE.indexOf(sym);
    expect(B.evaluateBets({ s1: 10 }, at('s1')).totalReturn).toBe(20);
    expect(B.evaluateBets({ s20: 10, s1: 10 }, at('s20'))).toMatchObject({ totalBet: 20, totalReturn: 210, net: 190 });
    expect(B.evaluateBets({ joker: 10 }, at('joker')).totalReturn).toBe(410);
    expect(B.evaluateBets({ joker: 10 }, at('logo')).totalReturn).toBe(0);
    // every spot returns less than its stake on average (house edge), never more
    for (const k of B.SYMBOL_ORDER) {
      const rtp = (B.SYMBOLS[k].count * (B.SYMBOLS[k].payout + 1)) / 54;
      expect(rtp).toBeLessThan(0.9);
      expect(rtp).toBeGreaterThan(0.75);
    }
  });

  test('only the seven spots are accepted', () => {
    for (const k of ['s3', 'S1', 'toString', '__proto__', 'constructor', '', 'joker ', null]) expect(B.isValidKey(k)).toBe(false);
    expect(() => B.evaluateBets({ s3: 1 }, 0)).toThrow();
    expect(() => B.evaluateBets({ s1: 1 }, 54)).toThrow();
  });

  test('draw is in range and close to uniform', () => {
    const seed = newServerSeed();
    const counts = new Array(54).fill(0);
    const N = 54000;
    for (let i = 0; i < N; i++) counts[B.resultFor(seed, i)]++;
    const e = N / 54;
    const chi2 = counts.reduce((s, c) => s + ((c - e) ** 2) / e, 0);
    expect(chi2).toBeLessThan(105); // 53 dof: p ≈ 1e-5
  });
});
