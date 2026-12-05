const crypto = require('crypto');

// Pure math for the crash game. No I/O, so it can be unit-checked in isolation
// and mirrored exactly on the client (client/src/utils/crashMath.js).

// Multiplier growth: m(t) = e^(RATE · t), t in milliseconds since takeoff.
// 0.00006/ms → 2x after ~11.6s, 10x after ~38s, 100x after ~77s.
const RATE = 0.00006;

// House edge: P(crash ≥ m) = (1 - HOUSE_EDGE) / m, so every cash-out target has
// the same expected return of (1 - HOUSE_EDGE).
const HOUSE_EDGE = 0.03;

// Hard cap on the crash point (limits worst-case payout per round).
const MAX_MULTIPLIER = 1000;

/** Multiplier at `elapsedMs` after takeoff, floored to 2 decimals. */
function multiplierAt(elapsedMs) {
  if (elapsedMs <= 0) return 1;
  return Math.floor(Math.exp(RATE * elapsedMs) * 100) / 100;
}

/** Milliseconds after takeoff at which the multiplier reaches `m`. */
function timeForMultiplier(m) {
  if (m <= 1) return 0;
  return Math.log(m) / RATE;
}

/** SHA-256 hex of the server seed (published before betting). */
function hashSeed(serverSeed) {
  return crypto.createHash('sha256').update(serverSeed).digest('hex');
}

/** Fresh random 32-byte server seed (hex). */
function newServerSeed() {
  return crypto.randomBytes(32).toString('hex');
}

/**
 * Crash point from the round's server seed and id (deterministic, verifiable):
 *   h = HMAC-SHA256(key = serverSeed, msg = "round:<id>")
 *   X = first 52 bits of h / 2^52                       (uniform in [0, 1))
 *   crash = floor( (1 - HOUSE_EDGE) · 100 / (1 - X) ) / 100, clamped to [1, MAX]
 */
/** roundId: the round id players see (period id); the row id for rounds before migration 080. */
function crashPointFor(serverSeed, roundId) {
  const h = crypto.createHmac('sha256', serverSeed).update(`round:${roundId}`).digest('hex');
  const x = parseInt(h.slice(0, 13), 16) / 2 ** 52;
  const raw = Math.floor(((1 - HOUSE_EDGE) * 100) / (1 - x)) / 100;
  return Math.min(MAX_MULTIPLIER, Math.max(1, raw));
}

module.exports = {
  RATE,
  HOUSE_EDGE,
  MAX_MULTIPLIER,
  multiplierAt,
  timeForMultiplier,
  hashSeed,
  newServerSeed,
  crashPointFor,
};
