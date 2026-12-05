import { SEG_ANGLE } from './wheelLayout.js';
import { WHEEL_PHYS, planSpin } from './wheelPhysics.js';

const lerp = (a, b, t) => a + (b - a) * t;

/** Rest angle with the clapper tip resting against the peg that leads segment `index`. */
export function restAngleFor(index) {
  return -((index + 0.5) * SEG_ANGLE - WHEEL_PHYS.tipHalf - 0.003);
}

/** Plays back physics-planned spins in sync with the render clock. */
export class WheelMotion {
  constructor(restIndex = 0) {
    this.restTheta = restAngleFor(restIndex);
    this.plan = null;
  }

  /** Start a spin at clock time `time` that will come to rest on segment `index`. */
  start(time, index, seed = (Math.random() * 2 ** 31) >>> 0) {
    this.settle(time);
    const plan = planSpin({ theta0: this.restTheta, target: index, seed });
    if (!plan) return null;
    this.plan = { ...plan, start: time, nextEvent: 0 };
    return this.plan;
  }

  settle(time) {
    const p = this.plan;
    if (p && time >= p.start + p.duration) {
      this.restTheta = p.thetaEnd;
      this.plan = null;
    }
  }

  /** { theta, clap, speed } at clock time t. */
  sample(t) {
    const p = this.plan;
    if (!p || t < p.start) return { theta: this.restTheta, clap: 0, speed: 0, spinning: false };
    const tau = t - p.start;
    if (tau >= p.duration) return { theta: p.thetaEnd, clap: 0, speed: 0, spinning: false };
    const s = p.samples;
    const f = tau * p.rate;
    const n = s.length / 3;
    const i = Math.min(n - 2, Math.max(0, Math.floor(f)));
    const k = Math.min(1, f - i);
    const a = i * 3;
    return {
      theta: lerp(s[a], s[a + 3], k),
      clap: lerp(s[a + 1], s[a + 4], k),
      speed: Math.abs(lerp(s[a + 2], s[a + 5], k)),
      spinning: true,
    };
  }

  consumeEvents(t) {
    const p = this.plan;
    if (!p) return [];
    const out = [];
    while (p.nextEvent < p.events.length && p.events[p.nextEvent].t <= t - p.start) out.push(p.events[p.nextEvent++]);
    return out;
  }

  isSpinning(t) {
    return !!this.plan && t < this.plan.start + this.plan.duration;
  }
}
