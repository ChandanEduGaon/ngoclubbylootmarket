// European roulette rules: an exact mirror of server/src/utils/rouletteRules.js (keep them in sync).
// The server decides every result and pays every bet; the page uses this for the felt layout, the
// labels, the potential-win line and demo (practice) settlement against the same live number.

export const RED_NUMBERS = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);

// "X to 1": a winning bet returns stake × (payout + 1).
export const PAYOUTS = {
  straight: 35, split: 17, street: 11, trio: 11, corner: 8, basket: 8, line: 5,
  dozen: 2, column: 2, red: 1, black: 1, odd: 1, even: 1, low: 1, high: 1,
};

export const CHIP_VALUES = [5, 10, 25, 100, 500, 1000];
export const DEFAULT_LIMITS = { minChip: 1, maxPerPosition: 5000, maxTotal: 25000 };

export const numberColor = (n) => (n === 0 ? 'green' : RED_NUMBERS.has(n) ? 'red' : 'black');
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
export const makeKey = (type, numbers) => `${type}:${[...numbers].sort((a, b) => a - b).join('-')}`;

/** Number in grid column c (0..11), row r (0 = top row 3, 6 … 36). */
export const numberAt = (c, r) => c * 3 + (3 - r);

function buildPositions() {
  const map = new Map();
  const add = (key, type, numbers, label) => map.set(key, { key, type, numbers: [...numbers].sort((a, b) => a - b), payout: PAYOUTS[type], label });
  for (let n = 0; n <= 36; n++) add(makeKey('straight', [n]), 'straight', [n], `Straight ${n}`);
  for (let c = 0; c < 12; c++) {
    for (let r = 0; r < 3; r++) {
      const n = numberAt(c, r);
      if (c < 11) add(makeKey('split', [n, n + 3]), 'split', [n, n + 3], `Split ${n} / ${n + 3}`);
      if (r < 2) add(makeKey('split', [n, n - 1]), 'split', [n - 1, n], `Split ${n - 1} / ${n}`);
      if (c < 11 && r < 2) {
        const q = [n - 1, n, n + 2, n + 3];
        add(makeKey('corner', q), 'corner', q, `Corner ${q.join(' / ')}`);
      }
    }
    const base = c * 3 + 1;
    add(makeKey('street', [base, base + 1, base + 2]), 'street', [base, base + 1, base + 2], `Street ${base}–${base + 2}`);
    if (c < 11) add(makeKey('line', range(base, base + 5)), 'line', range(base, base + 5), `Six Line ${base}–${base + 5}`);
  }
  for (const n of [1, 2, 3]) add(makeKey('split', [0, n]), 'split', [0, n], `Split 0 / ${n}`);
  add(makeKey('trio', [0, 1, 2]), 'trio', [0, 1, 2], 'Trio 0 / 1 / 2');
  add(makeKey('trio', [0, 2, 3]), 'trio', [0, 2, 3], 'Trio 0 / 2 / 3');
  add(makeKey('basket', [0, 1, 2, 3]), 'basket', [0, 1, 2, 3], 'First Four 0–3');
  const ord = ['', '1st', '2nd', '3rd'];
  for (const d of [1, 2, 3]) add(`dozen:${d}`, 'dozen', range((d - 1) * 12 + 1, d * 12), `${ord[d]} Dozen`);
  for (const c of [1, 2, 3]) add(`column:${c}`, 'column', range(0, 11).map((i) => i * 3 + c), `Column ${c}`);
  const nums = range(1, 36);
  add('red', 'red', nums.filter((n) => RED_NUMBERS.has(n)), 'Red');
  add('black', 'black', nums.filter((n) => !RED_NUMBERS.has(n)), 'Black');
  add('odd', 'odd', nums.filter((n) => n % 2 === 1), 'Odd');
  add('even', 'even', nums.filter((n) => n % 2 === 0), 'Even');
  add('low', 'low', range(1, 18), '1 – 18');
  add('high', 'high', range(19, 36), '19 – 36');
  return map;
}

export const POSITIONS = buildPositions();
export const getPosition = (key) => POSITIONS.get(key) || null;

const round2 = (n) => Math.round(n * 100) / 100;
export const totalOf = (bets) => round2(Object.values(bets).reduce((s, a) => s + a, 0));

/** Settle a { key: amount } map against a number (totalReturn includes winning stakes). */
export function evaluateBets(bets, result) {
  let totalBet = 0;
  let totalReturn = 0;
  for (const [key, amount] of Object.entries(bets)) {
    const p = getPosition(key);
    if (!p) continue;
    totalBet += amount;
    if (p.numbers.includes(result)) totalReturn += round2(amount * (p.payout + 1));
  }
  totalBet = round2(totalBet);
  totalReturn = round2(totalReturn);
  return { result, color: numberColor(result), totalBet, totalReturn, net: round2(totalReturn - totalBet) };
}

/** Best possible return of a layout (shown as "max win"). */
export function maxReturn(bets) {
  let best = 0;
  for (let n = 0; n <= 36; n++) best = Math.max(best, evaluateBets(bets, n).totalReturn);
  return best;
}

/**
 * The inside-bet hotspots between numbers, in fractions of the 12×3 number grid
 * (x across the twelve columns, y down the three rows; 1 = bottom edge). shape: v | h | dot.
 */
export function insideHotspots() {
  const spots = [];
  const push = (type, numbers, x, y, shape) => spots.push({ key: makeKey(type, numbers), x, y, shape });
  for (let c = 0; c < 12; c++) {
    for (let r = 0; r < 3; r++) {
      const n = numberAt(c, r);
      if (c < 11) push('split', [n, n + 3], (c + 1) / 12, (r + 0.5) / 3, 'v');
      if (r < 2) push('split', [n, n - 1], (c + 0.5) / 12, (r + 1) / 3, 'h');
      if (c < 11 && r < 2) push('corner', [n, n - 1, n + 3, n + 2], (c + 1) / 12, (r + 1) / 3, 'dot');
    }
    const base = c * 3 + 1;
    push('street', [base, base + 1, base + 2], (c + 0.5) / 12, 1, 'h');
    if (c < 11) push('line', range(base, base + 5), (c + 1) / 12, 1, 'dot');
  }
  push('split', [0, 3], 0, 0.5 / 3, 'v');
  push('split', [0, 2], 0, 1.5 / 3, 'v');
  push('split', [0, 1], 0, 2.5 / 3, 'v');
  push('trio', [0, 2, 3], 0, 1 / 3, 'dot');
  push('trio', [0, 1, 2], 0, 2 / 3, 'dot');
  push('basket', [0, 1, 2, 3], 0, 1, 'dot');
  return spots;
}

export function formatChip(v) {
  if (v >= 1000) {
    const k = v / 1000;
    return `${Number.isInteger(k) ? k : k.toFixed(k < 10 ? 1 : 0)}K`;
  }
  return Number.isInteger(v) ? String(v) : v.toFixed(2).replace(/\.?0+$/, '');
}
