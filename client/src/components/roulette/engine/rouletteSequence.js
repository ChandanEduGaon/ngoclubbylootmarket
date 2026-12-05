// European single-zero wheel, clockwise order as seen from above, starting at 0.
export const WHEEL_SEQUENCE = [
  0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1,
  20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26,
];

export const POCKET_COUNT = WHEEL_SEQUENCE.length; // 37

export const RED_NUMBERS = new Set([
  1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36,
]);

/** @returns {'green'|'red'|'black'} */
export function numberColor(n) {
  if (n === 0) return 'green';
  return RED_NUMBERS.has(n) ? 'red' : 'black';
}

const INDEX_BY_NUMBER = new Map(WHEEL_SEQUENCE.map((n, i) => [n, i]));

export function pocketIndexOf(n) {
  const idx = INDEX_BY_NUMBER.get(n);
  if (idx === undefined) throw new Error(`Invalid roulette number: ${n}`);
  return idx;
}

export function isValidNumber(n) {
  return Number.isInteger(n) && n >= 0 && n <= 36;
}
