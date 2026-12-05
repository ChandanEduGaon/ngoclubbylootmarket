import { WHEEL, polar, pocketAngle, surfaceHeight, wheelAngleAt, wheelVelocityAt, ROTOR } from './wheelSpec.js';
import { pocketIndexOf } from './rouletteSequence.js';

/**
 * Deterministic wheel + ball motion controller with physically based ball behaviour.
 *
 * The controller never decides the outcome: `startSpin` receives the winning number
 * (from the game's cryptographic RNG) and builds a trajectory that lands
 * exactly in that pocket. Each phase follows real roulette physics:
 *
 *  1. Track   – speed decays by rolling resistance + air drag (dv/dt = −(A + B·v²), closed form).
 *               While fast, the ball rides high against the wall; as it slows it slides down the
 *               inclined track. It leaves the track at the speed where gravity beats centripetal force,
 *               so the track time varies naturally with the throw strength.
 *  2. Drop    – the ball spirals down the apron, gaining angular speed, and strikes a deflector
 *               diamond exactly where one is, losing speed and hopping (gravity-correct parabola).
 *  3. Pockets – a seeded sequence of ballistic hops over the rotating frets; each landing is an
 *               impact that either carries on or kicks the ball back, losing energy each time,
 *               then the ball rolls, rocks and comes to rest in its pocket.
 *
 * Exactness: the small angular correction needed to land on the requested number is blended
 * invisibly into the long, fast track phase. Everything is a pure function of time.
 */

const TAU = Math.PI * 2;
const wrapPi = (a) => ((((a + Math.PI) % TAU) + TAU) % TAU) - Math.PI;
const smoothstep = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
const lerp = (a, b, t) => a + (b - a) * t;
const clamp01 = (x) => Math.min(1, Math.max(0, x));

const G = 30; // gravity in scene units/s²
const DEFLECTOR_ANGLES = Array.from({ length: 8 }, (_, k) => (k / 8) * TAU + Math.PI / 8);

export const SPIN_CONFIG = {
  launch: 0.55, // dealer's throw from the pocket to the track
  ballSpeed0: 13.5, // rad/s nominal launch speed (opposite to the wheel)
  speedJitter: 0.07, // ± fraction, makes each throw (and its track time) different
  leaveSpeed: 2.6, // u/s – speed at which the ball leaves the inclined track
  dragA: 1.05, // rolling resistance (u/s²)
  dragB: 0.0211, // air drag (1/u)
  drop: 1.35, // seconds spiralling down the apron
  rollOut: 1.5, // seconds of final roll/rock in the pocket
};

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ------------------------------------------------------------------ phase builders */

/** Track phase with quadratic drag, closed form. Returns linear travel/speed functions. */
function buildTrack(v0, cfg) {
  const { dragA: A, dragB: B, leaveSpeed: vL } = cfg;
  const k = Math.sqrt(A * B);
  const q = Math.sqrt(B / A);
  const phi0 = Math.atan(v0 * q);
  const phiL = Math.atan(vL * q);
  const duration = (phi0 - phiL) / k;
  const cos0 = Math.cos(phi0);
  return {
    duration,
    speed: (t) => Math.tan(phi0 - k * Math.min(t, duration)) / q,
    travel: (t) => Math.log(Math.cos(phi0 - k * Math.min(t, duration)) / cos0) / B,
  };
}

/** Drop phase angular profile (rad/s → integrated table). Speeds up spiralling in, loses speed at the deflector. */
function buildDrop(omegaL, uHit, cfg) {
  const N = 240;
  const table = new Float64Array(N + 1);
  const omega = (u) => omegaL * (1 + 0.55 * Math.sin(Math.PI * Math.min(1, u * 1.05))) * (u > uHit ? 0.68 : 1);
  let acc = 0;
  for (let i = 1; i <= N; i++) {
    const u0 = (i - 1) / N;
    const u1 = i / N;
    acc += ((omega(u0) + omega(u1)) / 2) * (u1 - u0) * cfg.drop;
    table[i] = acc;
  }
  const travel = (u) => {
    const f = clamp01(u) * N;
    const i = Math.min(N - 1, Math.floor(f));
    return lerp(table[i], table[i + 1], f - i);
  };
  return { travel, total: table[N], omega, omegaEnd: omega(1) };
}

/** Seeded hop sequence inside the pocket ring (relative to the rotor). */
function buildHops(wRel0, rand) {
  const hops = [];
  let w = wRel0; // rad/s relative to rotor (negative = ball moving clockwise)
  let h = 0.045 + rand() * 0.02;
  let start = 0;
  let r = WHEEL.pocketCenter;
  let travel = 0;
  for (let i = 0; i < 9; i++) {
    if (h < 0.004 || Math.abs(w) < 0.25) break;
    const dur = Math.sqrt((8 * h) / G); // ballistic flight time for apex height h
    const rNext = 0.655 + rand() * 0.1;
    hops.push({ start, dur, height: h, w, r0: r, r1: rNext, rel0: travel });
    travel += w * dur;
    start += dur;
    r = rNext;
    // impact with a fret on landing
    if (rand() < 0.28) w = -w * (0.25 + rand() * 0.2); // kicked back
    else w = w * (0.42 + rand() * 0.25); // carries on, losing energy
    h = h * (0.38 + rand() * 0.25);
  }
  return { hops, duration: start, travel, wEnd: w, rEnd: r };
}

/* ------------------------------------------------------------------ controller */

export class RouletteMotion {
  constructor(initialNumber = 0) {
    this.wheel = { t0: 0, phi0: 0, boost: 0 };
    this.lockedIndex = pocketIndexOf(initialNumber);
    this.plan = null;
    this.lastBallPos = null;
  }

  wheelAngle(t) {
    return wheelAngleAt(this.wheel, t);
  }

  wheelVelocity(t) {
    return wheelVelocityAt(this.wheel, t);
  }

  startSpin(time, result, cfg = SPIN_CONFIG, seed = (Math.random() * 2 ** 31) >>> 0) {
    // re-anchor the rotor so its motion stays continuous, then the dealer kicks it
    const phiNow = this.wheelAngle(time);
    const extra = this.wheelVelocity(time) - ROTOR.idle;
    this.wheel = { t0: time, phi0: phiNow, boost: extra + ROTOR.kick };

    const rand = mulberry32(seed);
    const W = WHEEL;
    const targetIndex = pocketIndexOf(result);
    const alphaT = pocketAngle(targetIndex);

    // 1. track
    const rTrack = W.trackRadius;
    const v0 = cfg.ballSpeed0 * rTrack * (1 + (rand() * 2 - 1) * cfg.speedJitter);
    const track = buildTrack(v0, cfg);
    const tTrack = track.duration;
    const beta0 = -Math.PI / 2 + 0.7 + (rand() - 0.5) * 0.3;
    const trackAngle = (t) => track.travel(t) / (rTrack - 0.012);
    const omegaL = cfg.leaveSpeed / 1.165;

    // 3. pockets (independent of the deflector timing)
    const t3 = tTrack + cfg.drop;
    const lambda = 2.6;
    const pre = buildDrop(omegaL, 0.3, cfg);
    const wRel0 = -pre.omegaEnd - this.wheelVelocity(time + t3);
    const hopSeq = buildHops(wRel0, rand);
    const coast = hopSeq.wEnd / lambda;
    const settleTravel = hopSeq.travel + coast;
    const settleDur = hopSeq.duration + cfg.rollOut;

    // 2. drop: find the deflector strike time so the ball hits an actual diamond.
    // The landing correction (delta) depends on the drop travel, so iterate a few times.
    let uHit = 0.3;
    let drop = pre;
    let delta = 0;
    for (let iter = 0; iter < 5; iter++) {
      drop = buildDrop(omegaL, uHit, cfg);
      const betaTrackEnd = beta0 - trackAngle(tTrack);
      const rel3Nat = betaTrackEnd - drop.total - this.wheelAngle(time + t3);
      delta = wrapPi(alphaT - (rel3Nat + settleTravel));
      // where is the ball (angle) at each moment of the drop? find a diamond crossing near uHit
      const crossing = (u) => betaTrackEnd + delta - drop.travel(u);
      let best = null;
      const steps = 160;
      for (let i = 0; i < steps; i++) {
        const ua = 0.16 + (0.4 * i) / steps;
        const ub = 0.16 + (0.4 * (i + 1)) / steps;
        for (const d of DEFLECTOR_ANGLES) {
          const fa = wrapPi(crossing(ua) - d);
          const fb = wrapPi(crossing(ub) - d);
          if (Math.sign(fa) !== Math.sign(fb) && Math.abs(fa - fb) < 1) {
            const u = ua + ((ub - ua) * fa) / (fa - fb);
            if (!best || Math.abs(u - uHit) < Math.abs(best - uHit)) best = u;
          }
        }
      }
      if (best === null || Math.abs(best - uHit) < 1e-4) break;
      uHit = best;
    }
    // final consistent pass with the chosen strike time
    drop = buildDrop(omegaL, uHit, cfg);
    const betaTrackEnd = beta0 - trackAngle(tTrack);
    const rel3 = betaTrackEnd + 0 - drop.total - this.wheelAngle(time + t3); // without delta
    delta = wrapPi(alphaT - (rel3 + settleTravel));
    const rel3c = rel3 + delta;
    const relEnd = rel3c + settleTravel; // ≡ alphaT (mod 2π)

    // final roll after the last hop: critically damped approach + rocking in the pocket
    const rollStart = hopSeq.duration;
    const relHopEnd = rel3c + hopSeq.travel;
    const rock = (x) => 0.03 * Math.exp(-3.2 * x) * Math.sin(13 * x);
    const rollRaw = (x) => relEnd - coast * Math.exp(-lambda * x) + rock(x);
    const residual = rollRaw(cfg.rollOut) - relEnd;

    const tHitAbs = tTrack + uHit * cfg.drop;
    const hopDefl = { start: tHitAbs, dur: Math.sqrt((8 * 0.05) / G), height: 0.05 };
    const events = [
      { t: tHitAbs, type: 'deflector', strength: 1 },
      { t: hopDefl.start + hopDefl.dur, type: 'bounce', strength: 0.45 },
      { t: tTrack + cfg.drop * 0.86, type: 'bounce', strength: 0.3 },
      ...hopSeq.hops.map((h, i) => ({
        t: t3 + h.start,
        type: i === 0 ? 'bounce' : 'fret',
        strength: Math.min(1, 0.25 + h.height / 0.05),
      })),
      { t: t3 + hopSeq.duration, type: 'fret', strength: Math.min(1, 0.2 + Math.abs(hopSeq.wEnd) / 4) },
    ];

    events.sort((a, b) => a.t - b.t);

    this.plan = {
      start: time,
      result,
      targetIndex,
      duration: t3 + settleDur,
      cfg,
      from: this.lastBallPos ? [...this.lastBallPos] : null,
      tTrack,
      t3,
      track,
      trackAngle,
      beta0,
      delta,
      drop,
      uHit,
      hopDefl,
      hopSeq,
      rel3c,
      relHopEnd,
      rollStart,
      rollRaw,
      residual,
      coast,
      lambda,
      events,
      nextEvent: 0,
    };
    return this.plan;
  }

  /** Ball world position (and extra state) at absolute time t. */
  sampleBall(t) {
    const W = WHEEL;
    const R = W.ballRadius;
    const p = this.plan;
    if (!p || t >= p.start + p.duration) {
      if (p) this.lockedIndex = p.targetIndex;
      const a = this.wheelAngle(t) + pocketAngle(this.lockedIndex);
      const pos = polar(W.pocketCenter, a, W.pocketFloorY + R);
      this.lastBallPos = pos;
      return { pos, phase: 'rest', speed: 0 };
    }

    const { cfg } = p;
    const tau = t - p.start;
    let angle;
    let r;
    let y;
    let phase;
    let speed;

    if (tau < p.tTrack) {
      /* ---------- 1. track ---------- */
      phase = 'track';
      const v = p.track.speed(tau);
      speed = v / W.trackRadius;
      angle = p.beta0 - p.trackAngle(tau) + p.delta * smoothstep(tau / p.tTrack);
      // pressed to the wall while fast, slides down the incline as centripetal force fades
      const slide = 1 - smoothstep((v - cfg.leaveSpeed) / (2.4 * cfg.leaveSpeed));
      r = lerp(W.trackRadius, 1.165, slide);
      // riding up the curved wall at speed + fine track vibration
      const ride = 0.012 * smoothstep((v - 6) / 8);
      y = surfaceHeight(r) + R + ride + 0.0012 * Math.min(1, v / 10) * Math.sin(tau * 97);
    } else if (tau < p.t3) {
      /* ---------- 2. drop + deflector ---------- */
      phase = 'drop';
      const u = (tau - p.tTrack) / cfg.drop;
      speed = p.drop.omega(u);
      angle = p.beta0 - p.trackAngle(p.tTrack) + p.delta - p.drop.travel(u);
      const rHit = W.deflectorRadius ?? 1.075;
      if (u < p.uHit) {
        // accelerating down the apron toward the diamond
        const k = u / p.uHit;
        r = lerp(1.165, rHit, k * k);
      } else {
        // after the strike: bounced off, then spiralling into the pockets
        r = lerp(rHit, W.pocketCenter, smoothstep((u - p.uHit) / (1 - p.uHit)));
      }
      y = surfaceHeight(r) + R;
      const hd = p.hopDefl;
      if (tau >= hd.start && tau < hd.start + hd.dur) {
        const k = (tau - hd.start) / hd.dur;
        y += hd.height * 4 * k * (1 - k);
      }
      // small skip as it drops off the number ring into the pockets
      if (u > 0.84 && u < 0.95) y += 0.014 * Math.sin((Math.PI * (u - 0.84)) / 0.11);
    } else {
      /* ---------- 3. hops over the frets, roll and rock ---------- */
      phase = 'settle';
      const x = tau - p.t3;
      const hs = p.hopSeq;
      let rel;
      let lift = 0;
      if (x < hs.duration) {
        const hop = hs.hops.find((h) => x >= h.start && x < h.start + h.dur) || hs.hops[hs.hops.length - 1];
        const k = clamp01((x - hop.start) / hop.dur);
        rel = p.rel3c + hop.rel0 + hop.w * (x - hop.start);
        r = lerp(hop.r0, hop.r1, k);
        lift = hop.height * 4 * k * (1 - k);
        speed = Math.abs(hop.w);
      } else {
        const xr = x - hs.duration;
        rel = p.rollRaw(xr) - p.residual * smoothstep(xr / cfg.rollOut);
        r = lerp(hs.rEnd, W.pocketCenter, 1 - Math.exp(-4 * xr)) + 0.008 * Math.exp(-3 * xr) * Math.sin(11 * xr);
        speed = Math.abs(p.coast * p.lambda * Math.exp(-p.lambda * xr));
      }
      angle = this.wheelAngle(t) + rel;
      y = surfaceHeight(r) + R + lift;
    }

    let pos = polar(r, angle, y);

    // dealer's throw: from the previous pocket to the track with a small arc
    if (p.from && tau < cfg.launch) {
      const k = smoothstep(tau / cfg.launch);
      pos = [
        lerp(p.from[0], pos[0], k),
        lerp(p.from[1], pos[1], k) + 0.16 * Math.sin(Math.PI * k),
        lerp(p.from[2], pos[2], k),
      ];
    }

    this.lastBallPos = pos;
    return { pos, phase, speed };
  }

  /** Impact events (deflector, frets, landings) crossed since the previous call. */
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
