import { SEGMENTS, SEQUENCE, SYMBOLS, SYMBOL_ORDER } from './engine/wheelLayout.js';

/**
 * Big Six betting rules, mirroring server/src/utils/bigsixRules.js (same layout, payouts and
 * limits). The server settles real bets; this settles demo chips in the page and shows max wins.
 */

export { SEGMENTS, SEQUENCE, SYMBOLS, SYMBOL_ORDER };

export const DEFAULT_LIMITS = { minChip: 1, maxPerPosition: 5000, maxTotal: 20000 };

const r2 = (n) => Math.round(n * 100) / 100;

/** Settle { spot: amount } against a segment index (totalReturn includes the winning stake). */
export function evaluateBets(bets, index) {
  const symbol = SEQUENCE[index];
  let totalBet = 0;
  let totalReturn = 0;
  for (const [key, amount] of Object.entries(bets)) {
    totalBet += amount;
    if (key === symbol) totalReturn += r2(amount * (SYMBOLS[key].payout + 1));
  }
  totalBet = r2(totalBet);
  totalReturn = r2(totalReturn);
  return { index, symbol, totalBet, totalReturn, net: r2(totalReturn - totalBet) };
}

/** Largest return the layout can pay (only one spot can win). */
export const maxReturn = (bets) => Object.entries(bets).reduce((m, [k, v]) => Math.max(m, r2(v * (SYMBOLS[k].payout + 1))), 0);

export const symbolOf = (index) => SYMBOLS[SEQUENCE[index]];
