import { Suspense, useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { ContactShadows, Environment, Lightformer } from '@react-three/drei';
import * as THREE from 'three';
import RouletteWheel from './RouletteWheel';
import RouletteBall from './RouletteBall';
import { RouletteMotion, SPIN_CONFIG } from './engine/rouletteAnimation.js';
import { WHEEL } from './engine/wheelGeometry.js';

/**
 * Live roulette wheel (react-three-fiber). Display only: the server picks the number and the
 * ball-path seed; RouletteMotion builds a physically plausible path that lands exactly in that
 * pocket. Every viewer gets the same throw, and a player who opens the page mid-spin joins the
 * spin where it is (the motion is a pure function of time).
 *
 * Props
 *   spin        { id, result, animSeed, startedAtLocal } | null   (startedAtLocal: Date.now() clock)
 *   restNumber  pocket the ball rests in when no spin has run yet
 *   view        'betting' | 'spinning' | 'result'  (camera framing)
 *   onSettled   (spinId) => void   when the ball comes to rest
 *   onImpact    ({ type, strength }) => void   ball hits (deflector / frets), for sound
 */

const PRESETS = {
  betting: { pos: [0, 2.55, 2.35], look: [0, -0.02, 0.12] },
  spinning: { pos: [0, 1.95, 1.95], look: [0, 0, 0.05] },
};
const tmpPos = new THREE.Vector3();
const tmpLook = new THREE.Vector3();

function CameraRig({ motion, viewRef }) {
  const { camera, size } = useThree();
  const look = useRef(new THREE.Vector3(0, 0, 0.1));
  useFrame(({ clock }, dt) => {
    const view = viewRef.current;
    const aspect = size.width / Math.max(1, size.height);
    // pull back on narrow stages so the whole wheel stays in frame
    const dist = Math.min(2.3, Math.max(1, 1.8 / aspect));
    if (view === 'result') {
      const ball = motion.sampleBall(clock.elapsedTime).pos;
      tmpLook.set(ball[0], ball[1], ball[2]);
      tmpPos.set(ball[0] * 0.45, 1.55, ball[2] * 0.45 + 1.3).sub(tmpLook).multiplyScalar(dist).add(tmpLook);
    } else {
      const p = PRESETS[view === 'spinning' ? 'spinning' : 'betting'];
      tmpLook.set(...p.look);
      tmpPos.set(...p.pos).sub(tmpLook).multiplyScalar(dist).add(tmpLook);
    }
    const k = 1 - Math.exp(-dt * (view === 'result' ? 2.2 : 1.6));
    camera.position.lerp(tmpPos, k);
    look.current.lerp(tmpLook, k);
    camera.lookAt(look.current);
  });
  return null;
}

function SpinDirector({ motion, spin, onSettled, onImpact }) {
  const clock = useThree((s) => s.clock);
  const active = useRef(null);
  const cbs = useRef({ onSettled, onImpact });
  cbs.current = { onSettled, onImpact };

  useEffect(() => {
    if (!spin || active.current === spin.id) return;
    active.current = spin.id;
    const elapsed = Math.max(0, (Date.now() - spin.startedAtLocal) / 1000);
    const start = clock.elapsedTime - elapsed;
    motion.startSpin(start, spin.result, SPIN_CONFIG, spin.animSeed >>> 0);
    motion.consumeEvents(clock.elapsedTime); // a late joiner skips impacts that already happened
  }, [spin, motion, clock]);

  useFrame(() => {
    const id = active.current;
    if (!id) return;
    const t = clock.elapsedTime;
    for (const ev of motion.consumeEvents(t)) {
      try { cbs.current.onImpact?.(ev); } catch { /* sound must never break the scene */ }
    }
    if (!motion.isSpinning(t)) {
      active.current = null;
      cbs.current.onSettled?.(id);
    }
  });
  return null;
}

export default function RouletteScene({ spin, restNumber = 0, view = 'betting', onSettled, onImpact }) {
  const motion = useMemo(() => new RouletteMotion(restNumber), []); // eslint-disable-line react-hooks/exhaustive-deps
  const viewRef = useRef(view);
  viewRef.current = view;

  return (
    <Canvas
      shadows="percentage"
      dpr={[1, 1.75]}
      camera={{ fov: 34, near: 0.05, far: 40, position: [0, 2.6, 2.6] }}
      gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
      onCreated={({ gl }) => {
        gl.toneMapping = THREE.ACESFilmicToneMapping;
        gl.toneMappingExposure = 1.05;
        gl.setClearColor(0x000000, 0);
      }}
    >
      <ambientLight intensity={0.22} color="#ffe9c9" />
      <spotLight
        position={[0.4, 4.2, 1.1]}
        angle={0.52}
        penumbra={0.75}
        intensity={70}
        color="#ffe2b8"
        castShadow
        shadow-mapSize={[1024, 1024]}
        shadow-bias={-0.00015}
        shadow-normalBias={0.01}
      />
      <spotLight position={[-2.5, 2.2, -2.8]} angle={0.6} penumbra={1} intensity={18} color="#b9d4ff" />
      <pointLight position={[2.4, 1.2, 2.2]} intensity={4} color="#ffcf8a" />
      <Suspense fallback={null}>
        <Environment resolution={256} frames={1} environmentIntensity={0.85}>
          <Lightformer form="rect" intensity={3} color="#fff1dc" position={[0, 4, 0]} rotation-x={Math.PI / 2} scale={[5, 5, 1]} />
          <Lightformer form="rect" intensity={1.2} color="#ffd9a0" position={[4, 1.5, 2]} rotation-y={-Math.PI / 2.4} scale={[4, 1.2, 1]} />
          <Lightformer form="rect" intensity={0.8} color="#cfe1ff" position={[-4, 1.5, -2]} rotation-y={Math.PI / 2.4} scale={[4, 1.2, 1]} />
          <Lightformer form="ring" intensity={1.5} color="#ffffff" position={[0, 2.5, 3]} scale={1.5} />
        </Environment>
      </Suspense>

      <RouletteWheel motion={motion} />
      <RouletteBall motion={motion} />
      <ContactShadows position={[0, WHEEL.baseY + 0.001, 0]} opacity={0.7} scale={4.2} blur={2.6} far={0.8} resolution={256} frames={1} color="#000000" />
      <SpinDirector motion={motion} spin={spin} onSettled={onSettled} onImpact={onImpact} />
      <CameraRig motion={motion} viewRef={viewRef} />
    </Canvas>
  );
}
