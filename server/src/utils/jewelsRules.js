/**
 * GENERATED COPY of client/src/components/jewels/engine/slotRules.js (CommonJS). Do not edit by hand:
 * change the client file, then run node server/scripts/gen-jewels-rules.js.
 * jewelsRules.test.js fails if the two ever differ.
 */
/*
 * Jewels slot: 5 reels × 3 rows, 20 fixed paylines. The maths, in one module with no imports.
 *
 * The server's server/src/utils/jewelsRules.js is this same code (CommonJS); its tests check that
 * both give the same strips, paytable and results, and pin the exact return to player (96.46 %).
 * The server draws the stops and settles; the client uses this to draw the reels and for demo play.
 *
 * Symbols   W  Wild: substitutes for everything except the Scatter; pays on its own
 *           S  Scatter: pays anywhere (× total bet); 3+ award 10 free spins at ×3 (they can retrigger)
 *           7, D (diamond), E (emerald), R (ruby), B (bell): high symbols
 *           A, K, Q, J: royals
 */
const REELS = 5;
const ROWS = 3;
const STRIP_LENGTH = 32;

const SYMBOL_KEYS = ['W', 'S', '7', 'D', 'E', 'R', 'B', 'A', 'K', 'Q', 'J'];

const SYMBOL_INFO = {
  W: { name: 'Wild', short: 'WILD' },
  S: { name: 'Scatter', short: 'BONUS' },
  7: { name: 'Lucky Seven' },
  D: { name: 'Diamond' },
  E: { name: 'Emerald' },
  R: { name: 'Ruby' },
  B: { name: 'Bell' },
  A: { name: 'Ace' },
  K: { name: 'King' },
  Q: { name: 'Queen' },
  J: { name: 'Jack' },
};

/** Line pays as multiples of the line bet for 3, 4 and 5 of a kind (left to right). */
const PAYTABLE = {
  W: [40, 200, 1000],
  7: [35, 125, 600],
  D: [25, 85, 350],
  E: [20, 65, 220],
  R: [16, 50, 170],
  B: [12, 35, 125],
  A: [8, 25, 85],
  K: [8, 20, 75],
  Q: [7, 17, 65],
  J: [7, 17, 50],
};

/** Scatter pays (× total bet) for 3, 4, 5 anywhere. */
const SCATTER_PAYS = [3, 12, 60];

const FREE_SPINS = { award: 10, multiplier: 3, minScatters: 3 };

/** Symbol counts per reel strip (each column sums to STRIP_LENGTH). */
const STRIP_COUNTS = [
  // W  S  7  D  E  R  B  A  K  Q  J
  { W: 0, S: 1, 7: 1, D: 2, E: 2, R: 3, B: 3, A: 4, K: 4, Q: 6, J: 6 },
  { W: 3, S: 1, 7: 1, D: 2, E: 2, R: 3, B: 3, A: 4, K: 4, Q: 4, J: 5 },
  { W: 3, S: 2, 7: 1, D: 2, E: 2, R: 3, B: 3, A: 4, K: 4, Q: 4, J: 4 },
  { W: 3, S: 1, 7: 1, D: 2, E: 2, R: 3, B: 3, A: 4, K: 4, Q: 4, J: 5 },
  { W: 2, S: 1, 7: 1, D: 2, E: 2, R: 3, B: 3, A: 4, K: 4, Q: 5, J: 5 },
];

/** Paylines as row index (0 = top) per reel. */
const PAYLINES = [
  [1, 1, 1, 1, 1],
  [0, 0, 0, 0, 0],
  [2, 2, 2, 2, 2],
  [0, 1, 2, 1, 0],
  [2, 1, 0, 1, 2],
  [0, 0, 1, 2, 2],
  [2, 2, 1, 0, 0],
  [1, 0, 0, 0, 1],
  [1, 2, 2, 2, 1],
  [1, 0, 1, 2, 1],
  [1, 2, 1, 0, 1],
  [0, 1, 1, 1, 0],
  [2, 1, 1, 1, 2],
  [0, 1, 0, 1, 0],
  [2, 1, 2, 1, 2],
  [1, 1, 0, 1, 1],
  [1, 1, 2, 1, 1],
  [0, 2, 0, 2, 0],
  [2, 0, 2, 0, 2],
  [0, 2, 2, 2, 0],
];

/* ------------------------------------------------------------------ reel strips */

/** Spread each symbol evenly around the strip; scatters never share a 3-row window. */
function buildStrip(counts, reelIndex) {
  const L = STRIP_LENGTH;
  const strip = new Array(L).fill(null);
  const order = [...SYMBOL_KEYS].sort((a, b) => (counts[a] || 0) - (counts[b] || 0)); // rarest first
  order.forEach((sym, si) => {
    const n = counts[sym] || 0;
    for (let k = 0; k < n; k++) {
      const ideal = Math.round(((k + 0.37 * si + 0.21 * reelIndex) * L) / n) % L;
      let best = -1;
      let bestScore = Infinity;
      for (let d = -L / 2; d <= L / 2; d++) {
        const i = (((ideal + d) % L) + L) % L;
        if (strip[i]) continue;
        const at = (o) => strip[(((i + o) % L) + L) % L];
        let score = Math.abs(d);
        if (at(-1) === sym || at(1) === sym) score += 30; // avoid identical neighbours
        if (sym === 'S' && [at(-2), at(-1), at(1), at(2)].includes('S')) score += 1000; // one scatter per window
        if ((sym === 'S' && [at(-1), at(1)].includes('W')) || (sym === 'W' && [at(-1), at(1)].includes('S'))) score += 8;
        if (score < bestScore) {
          bestScore = score;
          best = i;
        }
      }
      strip[best] = sym;
    }
  });
  return strip;
}

const STRIPS = STRIP_COUNTS.map((c, i) => buildStrip(c, i));

/* ------------------------------------------------------------------ evaluation */

/** 5×3 symbol grid for given stops: grid[reel][row], stop = middle row. */
function windowFor(stops) {
  return stops.map((s, r) => [-1, 0, 1].map((o) => STRIPS[r][(s + o + STRIP_LENGTH) % STRIP_LENGTH]));
}

/** Best pay (× line bet) for 5 symbols read left to right, with wild substitution. */
function lineResult(symbols) {
  let wildRun = 0;
  while (wildRun < REELS && symbols[wildRun] === 'W') wildRun++;
  const wildPay = wildRun >= 3 ? PAYTABLE.W[wildRun - 3] : 0;
  const base = symbols.find((s) => s !== 'W');
  let best = { symbol: 'W', count: wildRun, pay: wildPay };
  if (base && base !== 'S') {
    let run = 0;
    while (run < REELS && (symbols[run] === base || symbols[run] === 'W')) run++;
    const pay = run >= 3 ? PAYTABLE[base][run - 3] : 0;
    if (pay > best.pay) best = { symbol: base, count: run, pay };
  }
  return best;
}

/** Valid stops: five integers in [0, STRIP_LENGTH). */
const validStops = (stops) => Array.isArray(stops) && stops.length === REELS
  && stops.every((s) => Number.isInteger(s) && s >= 0 && s < STRIP_LENGTH);

/**
 * Settle one spin.
 * @param {number[]} stops
 * @param {number} totalBet     the spin's stake (a free spin uses the bet that triggered it)
 * @param {number} multiplier   free-spin multiplier (1 in the base game)
 * totalWin is floored to cents (like every instant game): the server pays exactly this.
 */
function evaluateSpin(stops, totalBet, multiplier = 1) {
  const grid = windowFor(stops);
  const lineBet = totalBet / PAYLINES.length;
  const lines = [];
  let lineUnits = 0; // × line bet
  PAYLINES.forEach((rows, li) => {
    const symbols = rows.map((row, r) => grid[r][row]);
    const res = lineResult(symbols);
    if (res.pay > 0) {
      lineUnits += res.pay;
      lines.push({
        line: li,
        symbol: res.symbol,
        count: res.count,
        win: Math.floor(res.pay * lineBet * multiplier * 100) / 100,
        cells: rows.slice(0, res.count).map((row, r) => [r, row]),
      });
    }
  });
  const scatterCells = [];
  grid.forEach((col, r) => col.forEach((s, row) => s === 'S' && scatterCells.push([r, row])));
  const scatters = scatterCells.length;
  const scatterX = scatters >= 3 ? SCATTER_PAYS[Math.min(scatters, 5) - 3] : 0; // × total bet
  const freeSpins = scatters >= FREE_SPINS.minScatters ? FREE_SPINS.award : 0;
  // one rounding step for the whole spin: (line units / 20 + scatter) × bet × multiplier
  const xBet = (lineUnits / PAYLINES.length + scatterX) * multiplier;
  const totalWin = Math.floor(xBet * totalBet * 100 + 1e-7) / 100;
  return {
    stops,
    grid,
    lines,
    scatters,
    scatterCells,
    scatterWin: Math.floor(scatterX * totalBet * multiplier * 100) / 100,
    freeSpins,
    multiplier,
    xBet, // win as a multiple of the stake (exact)
    totalWin,
  };
}

/** Unbiased stop per reel from a source of uniform 32-bit integers (crypto in both places). */
function stopsFrom(nextUint32) {
  const limit = Math.floor(0x100000000 / STRIP_LENGTH) * STRIP_LENGTH;
  const out = [];
  for (let r = 0; r < REELS; r++) {
    let v;
    do v = nextUint32(); while (v >= limit);
    out.push(v % STRIP_LENGTH);
  }
  return out;
}

/* ------------------------------------------------------------------ exact RTP */

/**
 * Exact return to player.
 * Lines: each reel's symbol on a line is distributed by its strip frequencies, independent across
 * reels, so the expected pay per line follows by enumerating all 11^5 symbol combinations.
 * Scatters: per-reel probability of a scatter in the window, combined by dynamic programming.
 * Free spins: geometric series over retriggers, with the multiplier applied to every free-spin win.
 */
function exactRTP() {
  const L = STRIP_LENGTH;
  const p = STRIPS.map((strip) => {
    const m = {};
    for (const s of SYMBOL_KEYS) m[s] = 0;
    for (const s of strip) m[s] += 1 / L;
    return m;
  });
  let lineEV = 0;
  const combo = [];
  const rec = (r, prob) => {
    if (prob === 0) return;
    if (r === REELS) {
      lineEV += prob * lineResult(combo).pay;
      return;
    }
    for (const s of SYMBOL_KEYS) {
      combo[r] = s;
      rec(r + 1, prob * p[r][s]);
    }
  };
  rec(0, 1);
  const pS = STRIPS.map((strip) => {
    let hits = 0;
    for (let s = 0; s < L; s++) if ([-1, 0, 1].some((o) => strip[(s + o + L) % L] === 'S')) hits++;
    return hits / L;
  });
  let dist = [1];
  for (const q of pS) {
    const next = new Array(dist.length + 1).fill(0);
    dist.forEach((v, k) => {
      next[k] += v * (1 - q);
      next[k + 1] += v * q;
    });
    dist = next;
  }
  const scatterEV = dist.reduce((a, v, k) => a + (k >= 3 ? v * SCATTER_PAYS[Math.min(k, 5) - 3] : 0), 0);
  const pTrigger = dist.reduce((a, v, k) => a + (k >= FREE_SPINS.minScatters ? v : 0), 0);
  const baseRTP = lineEV + scatterEV;
  const expectedFreeSpins = FREE_SPINS.award / (1 - FREE_SPINS.award * pTrigger);
  const featureRTP = pTrigger * expectedFreeSpins * baseRTP * FREE_SPINS.multiplier;
  return { rtp: baseRTP + featureRTP, baseRTP, lineRTP: lineEV, scatterRTP: scatterEV, featureRTP, triggerEvery: 1 / pTrigger };
}

module.exports = { REELS, ROWS, STRIP_LENGTH, SYMBOL_KEYS, SYMBOL_INFO, PAYTABLE, SCATTER_PAYS, FREE_SPINS, STRIP_COUNTS, PAYLINES, STRIPS, windowFor, lineResult, validStops, evaluateSpin, stopsFrom, exactRTP };
