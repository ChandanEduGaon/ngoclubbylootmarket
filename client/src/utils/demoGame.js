import { FREE_SPINS, evaluateSpin, stopsFrom } from '../components/jewels/engine/slotRules.js';
// Demo mode hooks: mirror the real backend (server/src/services/gameService.js).
// When the user has zero balance, these replace the API call.
// Same odds, multipliers and payout ratio as real play: no boosted win rate.

const WIN_PAYOUT_RATIO = 0.9; // matches the server


/** Weighted random index, same algorithm as the server. */
function weightedIndex(items) {
  const total = items.reduce((s, it) => s + it.weight, 0);
  let rand = Math.random() * total;
  for (let i = 0; i < items.length; i++) {
    rand -= items[i].weight;
    if (rand <= 0) return i;
  }
  return 0;
}

const payout = (betAmount, multiplier) => Math.floor(betAmount * multiplier * WIN_PAYOUT_RATIO * 100) / 100;

/** Crash-style point with a 3% house edge: P(reach m) = 0.97 / m, clamped to 1-100. */
function crashPoint(houseEdge = 0.97) {
  const raw = houseEdge / (1 - Math.random());
  return Math.round(Math.max(1.0, Math.min(raw, 100)) * 100) / 100;
}

// Wraps result in the same shape as axios response: res.data.data
function apiShape(data) {
  return { data: { success: true, data: { ...data, isDemo: true } } };
}

// ── Coin Flip ──
// Server: 50/50 toss, 1.95x on win
export function demoCoinFlip(betAmount, prediction) {
  const result = Math.random() < 0.5 ? 'heads' : 'tails';
  const isWin = result === prediction;
  const multiplier = isWin ? 1.95 : 0;
  const winAmount = isWin ? payout(betAmount, multiplier) : 0;
  return apiShape({ betId: null, result, prediction, isWin, betAmount, winAmount, multiplier, newBalance: 0 });
}

// ── Dice Roll ──
// Server: fair die 1-6, 5.7x on a match
export function demoDiceRoll(betAmount, prediction) {
  const result = Math.floor(Math.random() * 6) + 1;
  const isWin = result === Number(prediction);
  const multiplier = isWin ? 5.7 : 0;
  const winAmount = isWin ? payout(betAmount, multiplier) : 0;
  return apiShape({ betId: null, result: String(result), prediction: String(prediction), isWin, betAmount, winAmount, multiplier, newBalance: 0 });
}

// ── Lucky Spin ──
// Server: weighted segments
const SPIN_SEGMENTS = [
  { label: '0x',   multiplier: 0,    weight: 30 },
  { label: '0.5x', multiplier: 0.5,  weight: 25 },
  { label: '1x',   multiplier: 1,    weight: 18 },
  { label: '1.5x', multiplier: 1.5,  weight: 12 },
  { label: '2x',   multiplier: 2,    weight: 7 },
  { label: '3x',   multiplier: 3,    weight: 4 },
  { label: '5x',   multiplier: 5,    weight: 2.5 },
  { label: '10x',  multiplier: 10,   weight: 1.5 },
];

export function demoLuckySpin(betAmount) {
  const selectedIndex = weightedIndex(SPIN_SEGMENTS);
  const segment = SPIN_SEGMENTS[selectedIndex];
  const multiplier = segment.multiplier;
  const isWin = multiplier > 0;
  const winAmount = isWin ? payout(betAmount, multiplier) : 0;
  return apiShape({ betId: null, result: segment.label, segmentIndex: selectedIndex, isWin, betAmount, winAmount, multiplier, newBalance: 0 });
}

// ── Balloon Pop ──
// Server: random pop point (3% edge); win if the cashout target <= pop point
export function demoBalloonPop(betAmount, cashoutMultiplier) {
  const popPoint = crashPoint();
  const isWin = cashoutMultiplier <= popPoint;
  const multiplier = isWin ? cashoutMultiplier : 0;
  const winAmount = isWin ? payout(betAmount, cashoutMultiplier) : 0;
  const resultLabel = isWin ? `Popped at ${popPoint.toFixed(2)}x - You cashed out!` : `Popped at ${popPoint.toFixed(2)}x`;
  return apiShape({ betId: null, result: resultLabel, isWin, betAmount, winAmount, multiplier, popPoint, newBalance: 0 });
}

// ── Limbo ──
// Server: result with P(result >= m) = 0.97 / m, floored to 2 decimals, capped at 1000x;
// win if result >= target, paying bet x target x WIN_PAYOUT_RATIO.
export const LIMBO_MIN_TARGET = 1.01;
export const LIMBO_MAX_TARGET = 100;
export function demoLimbo(betAmount, target) {
  const t = Math.round(target * 100) / 100;
  const raw = 0.97 / (1 - Math.random());
  const result = Math.floor(Math.max(1, Math.min(raw, 1000)) * 100) / 100;
  const isWin = result >= t;
  const winAmount = isWin ? payout(betAmount, t) : 0;
  return apiShape({ betId: null, result: `${result.toFixed(2)}x`, resultMultiplier: result, target: t, isWin, betAmount, winAmount, multiplier: t, newBalance: 0 });
}

// ── Arrow Roulette ──
// Server: weighted rings
const ARROW_RINGS = [
  { label: 'MISS',  multiplier: 0,    weight: 40 },
  { label: '0.5x',  multiplier: 0.5,  weight: 25 },
  { label: '1x',    multiplier: 1,    weight: 18 },
  { label: '1.5x',  multiplier: 1.5,  weight: 12 },
  { label: '2x',    multiplier: 2,    weight: 7 },
  { label: '5x',    multiplier: 5,    weight: 4 },
  { label: '10x',   multiplier: 10,   weight: 2 },
];

export function demoArrowRoulette(betAmount) {
  const ringIndex = weightedIndex(ARROW_RINGS);
  const ring = ARROW_RINGS[ringIndex];
  const isWin = ring.multiplier > 0;
  const winAmount = isWin ? payout(betAmount, ring.multiplier) : 0;
  return apiShape({ betId: null, result: ring.label, ringIndex, isWin, betAmount, winAmount, multiplier: ring.multiplier, newBalance: 0 });
}

// ── Egg Hatch ──
// Server: weighted egg multipliers
const EGG_MULTIPLIERS = [
  { label: '0x',   multiplier: 0,    weight: 35 },
  { label: '0.5x', multiplier: 0.5,  weight: 28 },
  { label: '1x',   multiplier: 1,    weight: 18 },
  { label: '1.5x', multiplier: 1.5,  weight: 10 },
  { label: '3x',   multiplier: 3,    weight: 5 },
  { label: '5x',   multiplier: 5,    weight: 2.5 },
  { label: '15x',  multiplier: 15,   weight: 1.5 },
];

export function demoEggHatch(betAmount) {
  const egg = EGG_MULTIPLIERS[weightedIndex(EGG_MULTIPLIERS)];
  const isWin = egg.multiplier > 0;
  const winAmount = isWin ? payout(betAmount, egg.multiplier) : 0;
  return apiShape({ betId: null, result: egg.label, isWin, betAmount, winAmount, multiplier: egg.multiplier, newBalance: 0 });
}

// ── Jewels slot ──
// Server: jewelsService.spin (same maths module: components/jewels/engine/slotRules.js, RTP 96.46 %).
// Demo free spins live in the page (`free`), played exactly like the server plays them.
const r2 = (n) => Math.round(n * 100) / 100;
export const EMPTY_FREE = { remaining: 0, total: 0, played: 0, bet: 0, win: 0, active: false };

export function demoJewelsSpin(betAmount, free = EMPTY_FREE) {
  const isFree = free.remaining > 0;
  const bet = isFree ? free.bet : r2(betAmount);
  const multiplier = isFree ? FREE_SPINS.multiplier : 1;
  const buf = new Uint32Array(1);
  const stops = stopsFrom(() => { crypto.getRandomValues(buf); return buf[0]; });
  const ev = evaluateSpin(stops, bet, multiplier);
  const win = ev.totalWin;
  const next = { ...free };
  let summary = null;
  if (isFree) {
    next.remaining -= 1;
    next.played += 1;
    next.win = r2(next.win + win);
  }
  if (ev.freeSpins) {
    if (isFree) {
      next.remaining += ev.freeSpins;
      next.total += ev.freeSpins;
    } else {
      Object.assign(next, { remaining: ev.freeSpins, total: ev.freeSpins, played: 0, win: 0, bet });
    }
  }
  if (isFree && next.remaining === 0) {
    summary = { total: next.total, win: next.win, bet: next.bet };
    Object.assign(next, EMPTY_FREE);
  }
  next.active = next.remaining > 0;
  const stake = isFree ? 0 : bet;
  return apiShape({
    betId: null, game_type: 'jewels', bet_amount: stake, win_amount: win, is_win: win > stake, isFree, bet, multiplier,
    stops, lines: ev.lines, scatters: ev.scatters, scatterCells: ev.scatterCells, scatterWin: ev.scatterWin,
    freeSpinsAwarded: ev.freeSpins, xBet: ev.xBet, totalWin: win, free: next, freeSummary: summary, newBalance: 0,
  });
}

// Check if user should play in demo mode
export function isDemoMode(user) {
  return !user || parseFloat(user.balance || 0) <= 0;
}
