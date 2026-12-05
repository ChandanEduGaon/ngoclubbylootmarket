import { SEGMENTS, SEG_ANGLE } from './wheelLayout.js';

/**
 * Big Six wheel physics (pure, deterministic).
 *
 * The wheel turns clockwise (rotation angle θ decreases). Pegs sit on every segment boundary.
 * A leather clapper hangs at 12 o'clock with its tip between the pegs:
 *   • a peg reaching the tip bends the clapper; the clapper's spring torque resists the wheel;
 *   • at maximum bend the peg slips past (tick) and the clapper snaps back;
 *   • bearing friction (Coulomb + viscous) slows the wheel continuously;
 *   • if the wheel runs out of energy while a peg is pressing the clapper, the spring pushes
 *     the wheel back (the familiar rock-back) until static friction holds it.
 *
 * The result is decided by the RNG first; `planSpin` then searches the strength of the dealer's
 * pull so the wheel *naturally* comes to rest on that segment. The recorded trajectory is played back.
 *
 * Segment i is under the pointer when θ ≡ −i·SEG (mod 2π).
 */

const S = SEG_ANGLE;

export const WHEEL_PHYS = {
  pullTime: 0.45, // s, dealer's pull on the wheel
  mu: 0.3, // rad/s², bearing (Coulomb) friction
  visc: 0.045, // 1/s, viscous drag
  k: 28, // clapper spring torque per rad of peg travel (wheel inertia = 1)
  slip: 0.05, // rad of peg travel at which the peg slips past the tip
  tipHalf: 0.013, // rad, half thickness of the clapper tip
  holdTorque: 0.42, // static friction that can hold the clapper's push
  dt: 1 / 900,
  rate: 120,
  maxTime: 22,
  // visual clapper spring (after a slip)
  clapK: 7200,
  clapD: 38,
};

/** Peg travel past the tip's leading edge, in [0, S). Contact while < slip. */
function pegTravel(theta) {
  const P = WHEEL_PHYS;
  const x = (-theta + 0.5 * S + P.tipHalf) % S;
  return x < 0 ? x + S : x;
}

export function segmentAt(theta) {
  return (((Math.round(-theta / S) % SEGMENTS) + SEGMENTS) % SEGMENTS);
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * @param {{theta0:number, pull:number, record?:boolean}} o  pull = wheel speed (rad/s) the dealer imparts
 */
export function simulate({ theta0, pull, record = false }) {
  const P = WHEEL_PHYS;
  const dt = P.dt;
  let s = 0; // distance travelled (clockwise positive)
  let v = 0;
  let t = 0;
  let c = pegTravel(theta0);
  let clap = c < P.slip ? c : 0; // visual clapper bend (rad of peg travel)
  let clapV = 0;
  let nextSample = 0;
  const samples = record ? [] : null;
  const events = record ? [] : null;
  let lastTick = -1;
  let rest = 0;

  while (t < P.maxTime) {
    const theta = theta0 - s;
    c = pegTravel(theta);
    const contact = c < P.slip;
    const spring = contact ? P.k * c : 0;
    let a = t < P.pullTime ? pull / P.pullTime : 0;
    // bearing friction always opposes motion
    if (Math.abs(v) > 1e-4) a -= P.mu * Math.sign(v) + P.visc * v;
    a -= spring;

    if (t >= P.pullTime && Math.abs(v) < 0.006) {
      if (spring <= P.holdTorque) {
        rest += dt;
        v = 0;
        a = 0;
        if (rest > 0.25) break;
      } else rest = 0;
    }

    const prevC = c;
    v += a * dt;
    s += v * dt;
    t += dt;

    // visual clapper: follows the peg while touching, free spring otherwise
    const cNow = pegTravel(theta0 - s);
    if (cNow < P.slip && cNow >= clap - 1e-4) {
      clapV = (cNow - clap) / dt;
      clap = cNow;
    } else {
      clapV += (-P.clapK * clap - P.clapD * clapV) * dt;
      clap += clapV * dt;
      if (clap < -0.03) {
        clap = -0.03;
        clapV = Math.abs(clapV) * 0.3;
      }
    }
    // peg slips past the tip
    if (v > 0 && prevC < P.slip && cNow >= P.slip && record) {
      if (t - lastTick > 0.012) {
        events.push({ t, type: 'peg', strength: Math.min(1, 0.25 + v / 4) });
        lastTick = t;
      }
    }

    if (record && t >= nextSample) {
      samples.push(theta0 - s, clap, v);
      nextSample += 1 / P.rate;
    }
  }

  const thetaEnd = theta0 - s;
  if (record) samples.push(thetaEnd, clap, 0);
  return {
    ok: t < P.maxTime,
    thetaEnd,
    index: segmentAt(thetaEnd),
    duration: t,
    travel: s,
    samples: record ? Float32Array.from(samples) : null,
    events,
    rate: P.rate,
  };
}

/**
 * Find a dealer pull that brings the wheel to rest on `target`.
 * Scans the pull range, picks one of the windows that land on the target and records that spin.
 */
export function planSpin({ theta0, target, seed = 1 }) {
  const rand = mulberry32(seed);
  const lo = 4.2;
  const hi = 6.2;
  const N = 220;
  const hits = [];
  for (let i = 0; i <= N; i++) {
    const pull = lo + ((hi - lo) * i) / N;
    const r = simulate({ theta0, pull });
    if (r.ok && r.index === target) hits.push(pull);
  }
  if (!hits.length) return null;
  // choose a random landing window, then a point inside it (refined by small jitter + re-check)
  for (let tries = 0; tries < 20; tries++) {
    const base = hits[Math.floor(rand() * hits.length)];
    const pull = base + (rand() - 0.5) * ((hi - lo) / N) * 0.8;
    const full = simulate({ theta0, pull, record: true });
    if (full.ok && full.index === target) return { ...full, pull, target };
  }
  const full = simulate({ theta0, pull: hits[0], record: true });
  return { ...full, pull: hits[0], target };
}
