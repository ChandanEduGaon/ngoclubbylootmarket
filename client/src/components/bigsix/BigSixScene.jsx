import { Suspense, useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { ContactShadows, Environment, Lightformer } from '@react-three/drei';
import * as THREE from 'three';
import BigWheel from './BigWheel';
import { WheelMotion, restAngleFor } from './engine/wheelMotion.js';

/**
 * Live Big Six wheel (react-three-fiber). Display only: the server picks the segment and the spin
 * seed; the physics planner (engine/wheelPhysics.js) finds the pull that brings the wheel to rest on
 * exactly that segment.
 *
 * Every viewer sees the same spin: a spin always starts from the canonical rest angle of the
 * previous result (restAngleFor(prevResult), sent by the server) with the server's seed, so the
 * plan is the same everywhere. A real spin stops a few degrees off that angle, so once the wheel
 * rests it eases back onto it during the result phase. A player who opens the page mid-spin joins
 * the spin where it is (the plan is a pure function of time).
 *
 * Props
 *   spin       { id, result, animSeed, prevResult, startedAtLocal } | null  (startedAtLocal: Date.now() clock)
 *   restIndex  segment the wheel rests on when no spin has run yet
 *   view       'betting' | 'spinning' | 'result'  (camera framing)
 *   onSettled  (spinId) => void   when the wheel comes to rest
 *   onTick     ({ strength }) => void   clapper hits a peg (thinned to ≤ ~28/s), for sound
 */

const TWO_PI = Math.PI * 2;
const GLIDE_S = 0.9;
const easeInOut = (k) => (k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2);

/** WheelMotion + a short ease back onto the canonical rest angle after each spin. */
class SharedWheelMotion extends WheelMotion {
  constructor(restIndex) {
    super(restIndex);
    this.glide = null;
  }

  /** Ease from wherever the wheel stopped to restAngleFor(index), starting at clock time t. */
  glideTo(index, t) {
    const to = restAngleFor(index);
    let d = (to - this.restTheta) % TWO_PI;
    if (d > Math.PI) d -= TWO_PI;
    if (d < -Math.PI) d += TWO_PI;
    if (Math.abs(d) < 1e-4) { this.restTheta = to; return; }
    this.glide = { from: this.restTheta, to: this.restTheta + d, start: t };
  }

  /** Starts the server's spin at clock time `time` from the canonical rest of `prevIndex`. */
  startShared(time, prevIndex, index, seed) {
    this.glide = null;
    this.plan = null;
    this.restTheta = restAngleFor(prevIndex);
    return this.start(time, index, seed);
  }

  sample(t) {
    const g = this.glide;
    if (!this.plan && g) {
      const k = Math.min(1, Math.max(0, (t - g.start) / GLIDE_S));
      if (k >= 1) {
        this.restTheta = g.to;
        this.glide = null;
      } else {
        return { theta: g.from + (g.to - g.from) * easeInOut(k), clap: 0, speed: 0, spinning: false };
      }
    }
    return super.sample(t);
  }
}

function SpinDirector({ motion, spin, onSettled, onTick }) {
  const clock = useThree((s) => s.clock);
  const active = useRef(null);
  const lastTick = useRef(0);
  const cbs = useRef({ onSettled, onTick });
  cbs.current = { onSettled, onTick };

  useEffect(() => {
    if (!spin || active.current === spin.id) return;
    active.current = spin.id;
    // plan on the next tick so the page can paint first (planning takes up to ~0.2 s). No cleanup:
    // the same spin is re-sent when its status changes, and that must not cancel the plan.
    setTimeout(() => {
      const elapsed = Math.max(0, (Date.now() - spin.startedAtLocal) / 1000);
      const now = clock.elapsedTime;
      const prev = Number.isInteger(spin.prevResult) ? spin.prevResult : spin.result;
      const plan = motion.startShared(now - elapsed, prev, spin.result, spin.animSeed >>> 0);
      if (!plan) {
        // no pull lands there (never seen in testing): show the result without the spin
        motion.restTheta = restAngleFor(spin.result);
        active.current = null;
        cbs.current.onSettled?.(spin.id);
        return;
      }
      motion.consumeEvents(now); // a late joiner skips ticks that already happened
    }, 0);
  }, [spin, motion, clock]);

  useFrame(() => {
    const id = active.current;
    if (!id || !motion.plan) return;
    const t = clock.elapsedTime;
    for (const ev of motion.consumeEvents(t)) {
      // a fast wheel makes dozens of ticks per second: thin them out, keep their rhythm
      if (t - lastTick.current < 0.035) continue;
      lastTick.current = t;
      try { cbs.current.onTick?.(ev); } catch { /* sound must never break the scene */ }
    }
    if (!motion.isSpinning(t)) {
      active.current = null;
      const index = spin?.result;
      motion.settle(t);
      if (Number.isInteger(index)) motion.glideTo(index, t + 0.6);
      cbs.current.onSettled?.(id);
    }
  });
  return null;
}

/**
 * Camera: the whole wheel while betting; once the wheel slows it moves in on the pointer like a
 * live table camera so the last pegs are readable, and holds the close-up for the result.
 */
function CameraRig({ motion, viewRef }) {
  const { camera, size } = useThree();
  const look = useRef(new THREE.Vector3(0, 0, 0));
  const pos = useMemo(() => new THREE.Vector3(), []);
  const tgt = useMemo(() => new THREE.Vector3(), []);

  useFrame(({ clock }, dt) => {
    const view = viewRef.current;
    const s = motion.sample(clock.elapsedTime);
    const aspect = size.width / Math.max(1, size.height);
    const tanHalf = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    // fit the whole wheel + frame (radius ≈ 2.05) in both directions
    const fitDist = Math.max(2.15 / tanHalf, 2.3 / (tanHalf * aspect));
    const closeUp = (view === 'spinning' && s.spinning && s.speed < 1.4) || view === 'result';
    if (closeUp) {
      const d = Math.min(fitDist * 0.55, Math.max(2.4, 1.25 / (tanHalf * aspect)));
      tgt.set(0, 1.28, 0);
      pos.set(0, 1.05, d);
    } else {
      tgt.set(0, view === 'spinning' ? 0.05 : -0.05, 0);
      pos.set(0, view === 'spinning' ? 0.1 : -0.25, fitDist);
    }
    const k = 1 - Math.exp(-dt * (closeUp ? 1.5 : 1.8));
    camera.position.lerp(pos, k);
    look.current.lerp(tgt, k);
    camera.lookAt(look.current);
  });
  return null;
}

export default function BigSixScene({ spin, restIndex = 0, view = 'betting', onSettled, onTick }) {
  const motion = useMemo(() => new SharedWheelMotion(restIndex), []); // eslint-disable-line react-hooks/exhaustive-deps
  const viewRef = useRef(view);
  viewRef.current = view;

  return (
    <Canvas
      shadows="percentage"
      dpr={[1, 1.75]}
      camera={{ fov: 34, near: 0.1, far: 40, position: [0, -0.2, 7.5] }}
      gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
      onCreated={({ gl }) => {
        gl.toneMapping = THREE.ACESFilmicToneMapping;
        gl.toneMappingExposure = 1.05;
        gl.setClearColor(0x000000, 0);
      }}
    >
      <ambientLight intensity={0.25} color="#ffe9c9" />
      <spotLight
        position={[1.2, 3.6, 5.5]}
        angle={0.55}
        penumbra={0.8}
        intensity={120}
        color="#ffe2b8"
        castShadow
        shadow-mapSize={[1024, 1024]}
        shadow-bias={-0.0002}
      />
      <spotLight position={[-3.5, 1.5, 3.5]} angle={0.6} penumbra={1} intensity={35} color="#b9d4ff" />
      <pointLight position={[0, 2.6, 1.6]} intensity={6} color="#ffd59a" />
      <Suspense fallback={null}>
        <Environment resolution={256} frames={1} environmentIntensity={0.9}>
          <Lightformer form="rect" intensity={3} color="#fff1dc" position={[0, 4, 4]} scale={[6, 3, 1]} />
          <Lightformer form="rect" intensity={1.2} color="#ffd9a0" position={[5, 1, 2]} scale={[3, 4, 1]} />
          <Lightformer form="rect" intensity={0.8} color="#cfe1ff" position={[-5, 1, 2]} scale={[3, 4, 1]} />
        </Environment>
      </Suspense>

      <BigWheel motion={motion} />
      <ContactShadows position={[0, -3.27, -0.25]} opacity={0.6} scale={4} blur={2.4} far={0.6} resolution={256} frames={1} color="#000000" />
      <SpinDirector motion={motion} spin={spin} onSettled={onSettled} onTick={onTick} />
      <CameraRig motion={motion} viewRef={viewRef} />
    </Canvas>
  );
}
