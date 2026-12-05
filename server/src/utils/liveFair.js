const crypto = require('crypto');

/**
 * Provably fair draws for the Live Casino tables (roulette, Big Six…). Pure, no I/O.
 *
 * Each round has a secret 32-byte server seed. Its SHA-256 is published when betting opens; the
 * seed itself is revealed after the round. The outcome is derived from (seed, round id), so it is
 * fixed before the first bet and anyone can recompute it:
 *
 *   h_k = HMAC-SHA256(key = serverSeed, msg = "round:<id>:<k>")    k = 0, 1, 2, …
 *   id = the round id players see (period id, utils/roundId.js); the row id for rounds before migration 079
 *   read h_k as eight 32-bit big-endian words; the first word below floor(2^32 / n) · n
 *   gives outcome = word mod n   (rejection sampling: every outcome exactly 1/n, no modulo bias)
 */

const hashSeed = (seed) => crypto.createHash('sha256').update(seed).digest('hex');
const newServerSeed = () => crypto.randomBytes(32).toString('hex');

/** Uniform integer in [0, n) for a round. */
function drawUniform(serverSeed, roundId, n) {
  if (!Number.isInteger(n) || n < 2 || n > 0xffffffff) throw new Error('drawUniform: bad n');
  const limit = Math.floor(0x100000000 / n) * n;
  for (let k = 0; k < 64; k++) {
    const h = crypto.createHmac('sha256', serverSeed).update(`round:${roundId}:${k}`).digest();
    for (let i = 0; i < 32; i += 4) {
      const v = h.readUInt32BE(i);
      if (v < limit) return v % n;
    }
  }
  throw new Error('RNG exhausted'); // probability ~ 1e-2000
}

/** Seed for the cosmetic animation (same for every viewer; never affects the outcome). */
function animSeedFor(serverSeed, roundId) {
  const h = crypto.createHmac('sha256', serverSeed).update(`anim:${roundId}`).digest();
  return h.readUInt32BE(0) & 0x7fffffff;
}

module.exports = { hashSeed, newServerSeed, drawUniform, animSeedFor };
