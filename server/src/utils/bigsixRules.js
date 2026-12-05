const { drawUniform } = require('./liveFair');

/**
 * Big Six wheel (standard Las Vegas money wheel, 54 segments). Pure: no I/O. Mirrors the client's
 * client/src/components/bigsix/engine/wheelLayout.js exactly (same deterministic layout; checked
 * by bigsixRules.test.js), so the segment the server draws is the one the wheel shows.
 *
 *   spot    segments   pays      return to player
 *   s1         24      1 : 1     88.9 %
 *   s2         15      2 : 1     83.3 %
 *   s5          7      5 : 1     77.8 %
 *   s10         4     10 : 1     81.5 %
 *   s20         2     20 : 1     77.8 %
 *   joker       1     40 : 1     75.9 %
 *   logo        1     40 : 1     75.9 %   (the NGO house mark)
 *
 * Only these seven spots can be bet on. The outcome is a segment index 0–53 (drawUniform, n = 54).
 */

const SEGMENTS = 54;
const SYMBOLS = {
  s1: { label: '1', payout: 1, count: 24 },
  s2: { label: '2', payout: 2, count: 15 },
  s5: { label: '5', payout: 5, count: 7 },
  s10: { label: '10', payout: 10, count: 4 },
  s20: { label: '20', payout: 20, count: 2 },
  joker: { label: 'Joker', payout: 40, count: 1 },
  logo: { label: 'NGO', payout: 40, count: 1 },
};
const SYMBOL_ORDER = ['s1', 's2', 's5', 's10', 's20', 'joker', 'logo'];
const PAYOUTS = Object.fromEntries(SYMBOL_ORDER.map((k) => [k, SYMBOLS[k].payout]));

/** Same algorithm as the client's buildSequence (keep in sync). */
function buildSequence() {
  const slots = new Array(SEGMENTS).fill(null);
  slots[0] = 'joker';
  slots[27] = 'logo';
  const isRare = (i) => slots[(i + SEGMENTS) % SEGMENTS] && slots[(i + SEGMENTS) % SEGMENTS] !== 's1';
  const place = (sym, offset) => {
    const n = SYMBOLS[sym].count;
    for (let k = 0; k < n; k++) {
      const ideal = Math.round(offset + (k * SEGMENTS) / n) % SEGMENTS;
      let best = -1;
      let bestScore = Infinity;
      for (let d = -6; d <= 6; d++) {
        const i = (((ideal + d) % SEGMENTS) + SEGMENTS) % SEGMENTS;
        if (slots[i]) continue;
        const near = (isRare(i - 1) ? 1 : 0) + (isRare(i + 1) ? 1 : 0);
        const run = (isRare(i - 1) && isRare(i - 2) ? 1 : 0) + (isRare(i + 1) && isRare(i + 2) ? 1 : 0);
        const score = near * 10 + run * 40 + Math.abs(d);
        if (score < bestScore) {
          bestScore = score;
          best = i;
        }
      }
      if (best < 0) best = slots.findIndex((s) => !s);
      slots[best] = sym;
    }
  };
  place('s20', 13);
  place('s10', 6);
  place('s5', 3);
  place('s2', 1);
  return Object.freeze(slots.map((s) => s || 's1'));
}

const SEQUENCE = buildSequence();
for (const k of SYMBOL_ORDER) {
  if (SEQUENCE.filter((s) => s === k).length !== SYMBOLS[k].count) throw new Error(`Big Six: bad layout for ${k}`);
}

const isValidKey = (key) => typeof key === 'string' && Object.prototype.hasOwnProperty.call(SYMBOLS, key);
const symbolAt = (index) => SEQUENCE[index];

/** Settle { spot: amount } against a segment index. totalReturn includes the winning stake. */
function evaluateBets(bets, index) {
  if (!Number.isInteger(index) || index < 0 || index >= SEGMENTS) throw new Error(`Invalid segment ${index}`);
  const symbol = SEQUENCE[index];
  let totalBet = 0;
  let totalReturn = 0;
  const winners = [];
  for (const [key, amount] of Object.entries(bets)) {
    if (!isValidKey(key)) throw new Error(`Invalid bet spot: ${key}`);
    totalBet += amount;
    if (key === symbol) {
      const ret = Math.round(amount * (SYMBOLS[key].payout + 1) * 100) / 100;
      totalReturn += ret;
      winners.push({ key, amount, payout: SYMBOLS[key].payout, return: ret });
    }
  }
  totalBet = Math.round(totalBet * 100) / 100;
  totalReturn = Math.round(totalReturn * 100) / 100;
  return { index, symbol, totalBet, totalReturn, net: Math.round((totalReturn - totalBet) * 100) / 100, winners };
}

/** Winning segment 0–53 for a round. */
const resultFor = (serverSeed, roundId) => drawUniform(serverSeed, roundId, SEGMENTS);
const resultLabel = (index) => `${SYMBOLS[SEQUENCE[index]].label} (segment ${index})`;

module.exports = { SEGMENTS, SYMBOLS, SYMBOL_ORDER, PAYOUTS, SEQUENCE, isValidKey, symbolAt, evaluateBets, resultFor, resultLabel };
