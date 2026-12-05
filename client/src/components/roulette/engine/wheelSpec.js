/**
 * Pure wheel specification (no three.js): dimensions, playing surface and rotor kinematics.
 * Shared by the renderer, the motion controller and the physics worker.
 *
 * Units: 1 scene unit ≈ 31 cm (a standard 80 cm wheel has rim radius 1.275).
 * Polar convention: angle a → (r·cos a, y, −r·sin a). A rotor rotated by φ maps local angle a to a + φ.
 */
import { POCKET_COUNT } from './rouletteSequence.js';

export const WHEEL = {
  ballRadius: 0.026,

  coneInner: 0.17,
  coneInnerY: 0.218,

  pocketInner: 0.6,
  pocketOuter: 0.8,
  pocketCenter: 0.7,
  pocketFloorY: 0,
  wallY: 0.056,
  fretTop: 0.062,

  numberInner: 0.8,
  numberOuter: 0.965,
  numberInnerY: 0.056,
  numberOuterY: 0.086,
  rotorRadius: 0.99,

  apronInner: 1.0,
  apronOuter: 1.13,
  apronInnerY: 0.09,
  apronOuterY: 0.15,

  trackRadius: 1.195,
  trackY: 0.165,

  deflectorRadius: 1.075,

  rimRadius: 1.275,
  rimY: 0.278,
  outerRadius: 1.53,
  baseY: -0.16,

  textureRadius: 1,
};

export const POCKET_ANGLE = (Math.PI * 2) / POCKET_COUNT;
export const pocketAngle = (i) => -i * POCKET_ANGLE;
export const polar = (r, a, y = 0) => [r * Math.cos(a), y, -r * Math.sin(a)];

const lerp = (a, b, t) => a + (b - a) * t;
const sat = (x) => Math.min(1, Math.max(0, x));
const smooth = (x) => {
  const t = sat(x);
  return t * t * (3 - 2 * t);
};

/** Height of the playing surface at radius r (ball centre sits at this + ballRadius). */
export function surfaceHeight(r) {
  const W = WHEEL;
  if (r >= 1.15) return W.trackY;
  if (r >= W.apronOuter) return lerp(W.apronOuterY, W.trackY, (r - W.apronOuter) / 0.02);
  if (r >= W.apronInner) return lerp(W.apronInnerY, W.apronOuterY, (r - W.apronInner) / (W.apronOuter - W.apronInner));
  if (r >= W.numberOuter) return lerp(W.numberOuterY, W.apronInnerY, (r - W.numberOuter) / (W.apronInner - W.numberOuter));
  if (r >= W.numberInner) return lerp(W.numberInnerY, W.numberOuterY, (r - W.numberInner) / (W.numberOuter - W.numberInner));
  if (r >= 0.765) return lerp(W.pocketFloorY, W.wallY, smooth((r - 0.765) / 0.035));
  if (r <= 0.635) return lerp(W.pocketFloorY, W.wallY, smooth((0.635 - r) / 0.035));
  return W.pocketFloorY;
}

export function surfaceSlope(r) {
  const e = 2e-4;
  return (surfaceHeight(r + e) - surfaceHeight(r - e)) / (2 * e);
}

/* ---------------- rotor kinematics: idle spin + exponentially decaying kick ---------------- */

export const ROTOR = {
  idle: 0.3, // rad/s
  tau: 6, // s, decay of a kick
  kick: 1.35, // rad/s added when the dealer spins the wheel
};

/** wheel = { t0, phi0, boost } */
export function wheelAngleAt(w, t) {
  const dt = Math.max(0, t - w.t0);
  return w.phi0 + ROTOR.idle * dt + w.boost * ROTOR.tau * (1 - Math.exp(-dt / ROTOR.tau));
}

export function wheelVelocityAt(w, t) {
  return ROTOR.idle + w.boost * Math.exp(-Math.max(0, t - w.t0) / ROTOR.tau);
}
