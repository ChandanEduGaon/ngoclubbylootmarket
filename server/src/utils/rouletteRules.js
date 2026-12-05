const { hashSeed, newServerSeed, drawUniform, animSeedFor } = require('./liveFair');

/**
 * European (single-zero) roulette rules. Pure: no I/O, so it can be checked in isolation
 * (server/scripts/verify-roulette.js) and mirrored exactly on the client
 * (client/src/utils/rouletteRules.js).
 *
 * Bet keys are plain strings, numbers sorted ascending:
 *   straight:17  split:17-20  street:16-17-18  trio:0-2-3  corner:13-14-16-17
 *   basket:0-1-2-3  line:13-14-15-16-17-18  dozen:1  column:3
 *   red  black  odd  even  low  high
 *
 * SECURITY: only the 157 positions of a real table are accepted. They are generated once from the
 * layout below; any other string (e.g. a forged "straight:0-1-2-…-36") is rejected, so a payout can
 * never be paid on numbers the position does not cover.
 */

// Clockwise wheel order as seen from above, starting at 0 (used by the client animation).
const WHEEL_SEQUENCE = [
  0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1,
  20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26,
];
const RED_NUMBERS = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);

// "X to 1": a winning bet returns stake × (payout + 1).
const PAYOUTS = {
  straight: 35, split: 17, street: 11, trio: 11, corner: 8, basket: 8, line: 5,
  dozen: 2, column: 2, red: 1, black: 1, odd: 1, even: 1, low: 1, high: 1,
};

const numberColor = (n) => (n === 0 ? 'green' : RED_NUMBERS.has(n) ? 'red' : 'black');
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const keyOf = (type, numbers) => `${type}:${[...numbers].sort((a, b) => a - b).join('-')}`;

/** Every legal position → { key, type, numbers, payout, label }. */
function buildPositions() {
  const map = new Map();
  const add = (key, type, numbers, label) => map.set(key, { key, type, numbers: Object.freeze([...numbers].sort((a, b) => a - b)), payout: PAYOUTS[type], label });

  for (let n = 0; n <= 36; n++) add(keyOf('straight', [n]), 'straight', [n], `Straight ${n}`);
  // table grid: column c (0..11), row r (0 = top row 3,6..36)
  const at = (c, r) => c * 3 + (3 - r);
  for (let c = 0; c < 12; c++) {
    for (let r = 0; r < 3; r++) {
      const n = at(c, r);
      if (c < 11) add(keyOf('split', [n, n + 3]), 'split', [n, n + 3], `Split ${n} / ${n + 3}`);
      if (r < 2) add(keyOf('split', [n, n - 1]), 'split', [n - 1, n], `Split ${n - 1} / ${n}`);
      if (c < 11 && r < 2) {
        const q = [n - 1, n, n + 2, n + 3];
        add(keyOf('corner', q), 'corner', q, `Corner ${q.join(' / ')}`);
      }
    }
    const base = c * 3 + 1;
    add(keyOf('street', [base, base + 1, base + 2]), 'street', [base, base + 1, base + 2], `Street ${base}–${base + 2}`);
    if (c < 11) add(keyOf('line', range(base, base + 5)), 'line', range(base, base + 5), `Six Line ${base}–${base + 5}`);
  }
  for (const n of [1, 2, 3]) add(keyOf('split', [0, n]), 'split', [0, n], `Split 0 / ${n}`);
  add(keyOf('trio', [0, 1, 2]), 'trio', [0, 1, 2], 'Trio 0 / 1 / 2');
  add(keyOf('trio', [0, 2, 3]), 'trio', [0, 2, 3], 'Trio 0 / 2 / 3');
  add(keyOf('basket', [0, 1, 2, 3]), 'basket', [0, 1, 2, 3], 'First Four 0–3');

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

  // Every position must pay a fair 36 units per unit covered (house edge comes only from the zero).
  for (const p of map.values()) {
    if ((p.payout + 1) * p.numbers.length !== 36) throw new Error(`Roulette: bad payout for ${p.key}`);
  }
  return map;
}

const POSITIONS = buildPositions();
const POSITION_COUNT = POSITIONS.size; // 157

/** The position for a key, or null if it is not a legal table position. */
function getPosition(key) {
  return typeof key === 'string' ? POSITIONS.get(key) || null : null;
}

/**
 * Settle a bet map ({ key: amount }) against the winning number.
 * totalReturn includes the stake of winning positions.
 */
function evaluateBets(bets, result) {
  let totalBet = 0;
  let totalReturn = 0;
  const winners = [];
  for (const [key, amount] of Object.entries(bets)) {
    const p = getPosition(key);
    if (!p) throw new Error(`Invalid bet position: ${key}`);
    totalBet += amount;
    if (p.numbers.includes(result)) {
      const ret = Math.round(amount * (p.payout + 1) * 100) / 100;
      totalReturn += ret;
      winners.push({ key, amount, payout: p.payout, return: ret });
    }
  }
  totalBet = Math.round(totalBet * 100) / 100;
  totalReturn = Math.round(totalReturn * 100) / 100;
  return { result, color: numberColor(result), totalBet, totalReturn, net: Math.round((totalReturn - totalBet) * 100) / 100, winners };
}

/* ── provably fair draw (utils/liveFair.js) ────────────────────────────── */

/** Winning number 0–36 for a round: drawUniform(seed, roundId, 37). */
const resultFor = (serverSeed, roundId) => drawUniform(serverSeed, roundId, 37);

module.exports = {
  WHEEL_SEQUENCE,
  RED_NUMBERS,
  PAYOUTS,
  POSITIONS,
  POSITION_COUNT,
  numberColor,
  getPosition,
  evaluateBets,
  hashSeed,
  newServerSeed,
  resultFor,
  animSeedFor,
};
