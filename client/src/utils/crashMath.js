// Mirror of server/src/utils/crashMath.js (curve only). The server sends the
// growth rate with each round, so the client never hard-codes it; the crash
// point always comes from the server.

/** Multiplier `elapsedMs` after takeoff, floored to 2 decimals (same as server). */
export function multiplierAt(elapsedMs, rate) {
  if (elapsedMs <= 0) return 1;
  return Math.floor(Math.exp(rate * elapsedMs) * 100) / 100;
}

/** Milliseconds after takeoff at which the multiplier reaches m. */
export function timeForMultiplier(m, rate) {
  if (m <= 1) return 0;
  return Math.log(m) / rate;
}

/** Colour band for a crash point (history chips). */
export function crashColor(m) {
  if (m >= 10) return 'text-fuchsia-400';
  if (m >= 2) return 'text-violet-400';
  return 'text-sky-400';
}
