import { REELS, STRIP_LENGTH, STRIPS } from './slotRules.js';

/**
 * Mechanical reel motion, a pure function of time per reel.
 *
 * Each drum has STRIP_LENGTH faces. Face f sits at drum angle −f·Δ; with drum rotation θ the face's
 * apparent angle is −f·Δ − θ (0 = middle row, positive = above). θ increases as symbols travel down.
 *
 * Virtual reel: the strip symbol painted on face f is STRIPS[r][(f + shift) mod L]. A new spin picks the
 * shift that puts the RNG stop on the middle row when the drum halts; faces are only relabelled while
 * they are out of sight (see ReelDrum), so every reel can spin at the same speed and stop on its exact
 * beat while the window still shows the true RNG result.
 *
 * Per spin: small wind-up kick, acceleration, cruise, quadratic brake onto a face boundary, damped bounce.
 */
export const DELTA = (Math.PI * 2) / STRIP_LENGTH;
export const HIDDEN_BEYOND = 5.5 * DELTA; // faces further than this from the middle row are out of sight
const WIND = 0.12;
const ACC = 0.22;
const BRAKE = 0.3;
const BOUNCE = 0.32;
const MIN_TRAVEL = 9; // symbols: the faces that land in the window start out of sight

export const TIMING = {
  normal: { first: 1.05, gap: 0.24, anticipation: 1.35, speed: 22 },
  turbo: { first: 0.5, gap: 0.1, anticipation: 0.7, speed: 28 },
};

const mod = (n, m) => ((n % m) + m) % m;

function planReel({ theta0, stop, tStart, tStop, speed, fromCruise = false }) {
  const wind = fromCruise ? 0 : WIND;
  const acc = fromCruise ? 0 : ACC;
  const cruise = Math.max(0.02, tStop - BRAKE - (tStart + wind + acc));
  const span = acc / 2 + cruise + BRAKE / 2;
  // land on a face boundary, never closer than MIN_TRAVEL symbols
  const endFaces = Math.max(Math.ceil(theta0 / DELTA - 1e-9) + MIN_TRAVEL, Math.round((theta0 + speed * DELTA * span) / DELTA));
  const end = endFaces * DELTA;
  const omega = (end - theta0) / span;
  const frontFace = mod(-endFaces, STRIP_LENGTH);
  const shift = mod(stop - frontFace, STRIP_LENGTH);
  return { theta0, end, tStart, tStop, omega, wind, acc, stop, shift };
}

function angleOf(p, t) {
  const tau = t - p.tStart;
  if (tau <= 0) return { a: p.theta0, v: 0 };
  if (tau < p.wind) return { a: p.theta0 - 0.28 * DELTA * Math.sin((Math.PI * tau) / p.wind), v: 0 };
  const t1 = tau - p.wind;
  if (t1 < p.acc) return { a: p.theta0 + (p.omega * t1 * t1) / (2 * p.acc), v: (p.omega * t1) / p.acc };
  const tBrake = p.tStop - BRAKE;
  if (t < tBrake) return { a: p.theta0 + (p.omega * p.acc) / 2 + p.omega * (t1 - p.acc), v: p.omega };
  if (t < p.tStop) {
    const k = (t - tBrake) / BRAKE;
    return { a: p.end - ((p.omega * BRAKE) / 2) * (1 - k) * (1 - k), v: p.omega * (1 - k) };
  }
  const x = t - p.tStop;
  if (x < BOUNCE) return { a: p.end + 0.16 * DELTA * Math.exp(-11 * x) * Math.sin(26 * x), v: 0 };
  return { a: p.end, v: 0 };
}

export class ReelMotion {
  constructor(stops = [0, 0, 0, 0, 0]) {
    // at rest: angle 0 → face 0 in the middle row, shift = stop
    this.angles = new Array(REELS).fill(0);
    this.shifts = stops.slice();
    this.plans = null;
    this.events = [];
    this.nextEvent = 0;
  }

  /** Plan a spin that ends on `stops`. Returns the absolute end time. */
  start(time, stops, { turbo = false } = {}) {
    this.settle(time);
    const T = turbo ? TIMING.turbo : TIMING.normal;
    const plans = [];
    const events = [];
    let tStop = time + T.first;
    let scattersSoFar = 0;
    for (let r = 0; r < REELS; r++) {
      const anticipate = scattersSoFar >= 2;
      if (anticipate) {
        events.push({ t: tStop, type: 'anticipation', reel: r });
        tStop += T.anticipation;
      }
      plans.push(planReel({ theta0: this.angles[r], stop: stops[r], tStart: time + r * 0.06, tStop, speed: T.speed }));
      const hasScatter = [-1, 0, 1].some((o) => STRIPS[r][mod(stops[r] + o, STRIP_LENGTH)] === 'S');
      events.push({ t: tStop, type: 'stop', reel: r, scatter: hasScatter, anticipated: anticipate });
      if (hasScatter) scattersSoFar++;
      tStop += T.gap;
    }
    events.sort((a, b) => a.t - b.t);
    this.plans = plans;
    this.shifts = plans.map((p) => p.shift);
    this.events = events;
    this.nextEvent = 0;
    return this.endTime();
  }

  /** Player taps Spin again: every reel not yet braking comes to a quick, staggered stop. */
  slam(time) {
    if (!this.plans) return;
    let k = 0;
    this.plans = this.plans.map((p) => {
      if (time >= p.tStop - BRAKE) return p;
      const { a, v } = angleOf(p, time);
      return planReel({
        theta0: a,
        stop: p.stop,
        tStart: time,
        tStop: time + 0.3 + k++ * 0.06,
        speed: Math.max(v / DELTA, 24),
        fromCruise: true,
      });
    });
    this.shifts = this.plans.map((p) => p.shift);
    const consumed = this.events.slice(0, this.nextEvent);
    const pending = this.events
      .slice(this.nextEvent)
      .filter((e) => e.type === 'stop')
      .map((e) => ({ ...e, t: this.plans[e.reel].tStop, anticipated: false }))
      .sort((a, b) => a.t - b.t);
    this.events = [...consumed, ...pending];
  }

  endTime() {
    return this.plans ? Math.max(...this.plans.map((p) => p.tStop)) + BOUNCE : 0;
  }

  /** Per-reel { angle, speed (symbols/s), shift, stopped }. */
  sample(t) {
    if (!this.plans) return this.angles.map((a, r) => ({ angle: a, speed: 0, shift: this.shifts[r], stopped: true }));
    return this.plans.map((p) => {
      const { a, v } = angleOf(p, t);
      return { angle: a, speed: Math.abs(v) / DELTA, shift: p.shift, stopped: t >= p.tStop };
    });
  }

  consumeEvents(t) {
    const out = [];
    while (this.nextEvent < this.events.length && this.events[this.nextEvent].t <= t) out.push(this.events[this.nextEvent++]);
    return out;
  }

  isSpinning(t) {
    return !!this.plans && t < this.endTime();
  }

  settle(t) {
    if (this.plans && t >= this.endTime()) {
      this.angles = this.plans.map((p) => p.end);
      this.plans = null;
    }
  }
}

/** Strip symbol shown on face f of reel r for a given shift. */
export const faceSymbol = (r, f, shift) => STRIPS[r][mod(f + shift, STRIP_LENGTH)];

/** Apparent angle of face f (0 = middle row, positive = above). */
export const faceAngle = (f, theta) => {
  let a = -f * DELTA - theta;
  a = mod(a + Math.PI, Math.PI * 2) - Math.PI;
  return a;
};
