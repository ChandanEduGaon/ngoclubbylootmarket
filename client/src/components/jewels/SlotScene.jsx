import { Suspense, useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Environment, Lightformer } from '@react-three/drei';
import * as THREE from 'three';
import ReelDrums, { reelX, rowY, SYMBOL_H, REEL_W, REEL_PITCH } from './ReelDrums.jsx';
import { Cabinet, WIN_HALF_W, WIN_HALF_H, canvasTexture } from './SlotCabinet.jsx';
import { createAtlases } from './symbolAtlas.js';
import { ReelMotion } from './engine/reelMotion.js';
import { PAYLINES, REELS } from './engine/slotRules.js';

/**
 * Jewels slot machine (react-three-fiber). Display only: the server draws the stops and settles the
 * spin; ReelMotion spins each drum and brakes it onto exactly those stops.
 *
 * Props
 *   spin          { id, stops } | null   a new id starts a spin
 *   restStops     stops shown before the first spin
 *   slamKey       bump to stop the reels early (the result is already decided)
 *   presentation  { id, lines, scatterCells } | null   winning lines + cells to show after a stop
 *   stateRef      { phase, winning, free } for the cabinet lights (read every frame)
 *   onStopped     (spinId) => void   when the last reel has settled
 *   onReelStop    ({ reel, scatter }) => void   each reel landing (sound)
 *   onReady       () => void   the reels are mounted: spins can be shown from now on
 */

const LINE_COLORS = [
  '#ffd166', '#ef476f', '#06d6a0', '#4cc9f0', '#f72585', '#b5e48c', '#ff9f1c', '#9b5de5', '#00bbf9', '#f15bb5',
  '#fee440', '#00f5d4', '#e76f51', '#a8dadc', '#ffb4a2', '#90e0ef', '#c77dff', '#80ed99', '#ffc8dd', '#fb8500',
];

function cellFrameTexture() {
  return canvasTexture(256, 256, (ctx) => {
    ctx.shadowColor = 'rgba(255,214,120,1)';
    ctx.shadowBlur = 26;
    ctx.strokeStyle = '#ffe39a';
    ctx.lineWidth = 12;
    ctx.beginPath();
    ctx.roundRect(22, 22, 212, 212, 28);
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = '#fff8e0';
    ctx.lineWidth = 3;
    ctx.stroke();
  });
}

/** Winning lines and cells: all lines together first, then one line at a time. */
function WinPresentation({ presentation }) {
  const group = useRef();
  const lineGroup = useRef();
  const t0 = useRef(null);
  const frameTex = useMemo(() => cellFrameTexture(), []);
  const show = !!presentation && (presentation.lines.length > 0 || presentation.scatterCells.length > 0);

  const lines = useMemo(() => {
    if (!show) return [];
    return presentation.lines.map((l) => {
      const pts = PAYLINES[l.line].map((row, r) => new THREE.Vector3(reelX(r), rowY(row), 0.2));
      pts.unshift(new THREE.Vector3(reelX(0) - REEL_PITCH * 0.55, pts[0].y, 0.2));
      pts.push(new THREE.Vector3(reelX(REELS - 1) + REEL_PITCH * 0.55, pts[pts.length - 1].y, 0.2));
      const path = new THREE.CurvePath();
      for (let i = 0; i < pts.length - 1; i++) path.add(new THREE.LineCurve3(pts[i], pts[i + 1]));
      return {
        ...l,
        color: new THREE.Color(LINE_COLORS[l.line]).multiplyScalar(0.72),
        core: new THREE.TubeGeometry(path, 64, 0.018, 8, false),
        glow: new THREE.TubeGeometry(path, 64, 0.05, 8, false),
      };
    });
  }, [show, presentation]);

  useEffect(() => {
    t0.current = null;
    return () => lines.forEach((l) => { l.core.dispose(); l.glow.dispose(); });
  }, [lines]);
  useEffect(() => () => frameTex.dispose(), [frameTex]);

  const cells = useMemo(() => {
    if (!show) return [];
    const set = new Map();
    presentation.lines.forEach((l, li) => l.cells.forEach(([r, row]) => set.set(`${r}-${row}`, [r, row, li])));
    presentation.scatterCells.forEach(([r, row]) => set.set(`${r}-${row}`, [r, row, -1]));
    return [...set.values()];
  }, [show, presentation]);

  useFrame(({ clock }) => {
    if (!show || !group.current) return;
    const t = clock.elapsedTime;
    if (t0.current == null) t0.current = t;
    const n = lines.length;
    const elapsed = t - t0.current;
    const current = elapsed < 1.1 || n <= 1 ? -1 : Math.floor((elapsed - 1.1) / 1.15) % n;
    lineGroup.current?.children.forEach((c) => { c.visible = current === -1 || c.userData.li === current; });
    group.current.children.forEach((c) => {
      if (!c.userData.cell) return;
      const { li, r, row } = c.userData;
      c.visible = current === -1 || li === current || li === -1 || lines[current]?.cells.some(([cr, crow]) => cr === r && crow === row);
    });
  });

  if (!show) return null;
  return (
    <group ref={group} key={presentation.id}>
      {/* dim the cells that did not win */}
      <mesh position={[0, 0, 0.12]} renderOrder={7}>
        <planeGeometry args={[WIN_HALF_W * 2, WIN_HALF_H * 2]} />
        <meshBasicMaterial color="#000" transparent opacity={0.5} depthWrite={false} />
      </mesh>
      {cells.map(([r, row, li]) => (
        <group key={`${r}-${row}`} userData={{ cell: true, r, row, li }} position={[reelX(r), rowY(row), 0.13]}>
          <mesh renderOrder={9} position={[0, 0, 0.005]}>
            <planeGeometry args={[REEL_W * 1.12, SYMBOL_H * 1.12]} />
            <meshBasicMaterial map={frameTex} transparent depthWrite={false} toneMapped={false} />
          </mesh>
        </group>
      ))}
      <group ref={lineGroup}>
        {lines.map((l, i) => (
          <group key={i} userData={{ li: i }}>
            <mesh geometry={l.glow} renderOrder={10}>
              <meshBasicMaterial color={l.color} transparent opacity={0.22} blending={THREE.AdditiveBlending} depthWrite={false} toneMapped={false} />
            </mesh>
            <mesh geometry={l.core} renderOrder={11}>
              <meshBasicMaterial color={l.color} toneMapped={false} />
            </mesh>
          </group>
        ))}
      </group>
    </group>
  );
}

function Director({ motion, spin, slamKey, onStopped, onReelStop, onReady }) {
  const clock = useThree((s) => s.clock);
  const active = useRef(null);
  const cbs = useRef({ onStopped, onReelStop });
  cbs.current = { onStopped, onReelStop };

  useEffect(() => { onReady?.(); }, [onReady]);

  useEffect(() => {
    if (!spin || active.current === spin.id) return;
    active.current = spin.id;
    motion.start(clock.elapsedTime, spin.stops);
  }, [spin, motion, clock]);

  useEffect(() => {
    if (slamKey && active.current) motion.slam(clock.elapsedTime);
  }, [slamKey, motion, clock]);

  useFrame(() => {
    const id = active.current;
    if (!id) return;
    const t = clock.elapsedTime;
    for (const ev of motion.consumeEvents(t)) {
      if (ev.type !== 'stop') continue;
      try { cbs.current.onReelStop?.(ev); } catch { /* sound must never break the scene */ }
    }
    if (!motion.isSpinning(t)) {
      active.current = null;
      motion.settle(t);
      cbs.current.onStopped?.(id);
    }
  });
  return null;
}

const smooth = (k) => k * k * (3 - 2 * k);

/**
 * Camera: the whole machine (topper to belly) on a tall stage; on a short stage it closes in on the
 * reel window. The framing follows the stage height continuously (no jumps while the stage shrinks).
 * While the last reels are held back for a possible bonus, it leans toward them.
 */
function CameraRig({ motion }) {
  const { camera, size } = useThree();
  const lean = useRef(0); // 0 … 1, eased
  const pos = useMemo(() => new THREE.Vector3(), []);
  const tgt = useMemo(() => new THREE.Vector3(), []);
  useFrame(({ clock }, dt) => {
    const aspect = size.width / Math.max(1, size.height);
    const tanHalf = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    // 0 = reel window only (short stage), 1 = whole machine (tall stage)
    const k = smooth(Math.min(1, Math.max(0, (size.height - 220) / 260)));
    const halfH = 1.2 + (2.6 - 1.2) * k;
    const halfW = 2.2 + (2.9 - 2.2) * k;
    const cy = 0.62 * k;
    const fit = Math.max(halfH / tanHalf, halfW / (tanHalf * aspect)) + 0.3;
    const states = motion.sample(clock.elapsedTime);
    const running = states.filter((s) => !s.stopped).length;
    const anticipating = running > 0 && running <= 2 && motion.events?.some((e) => e.type === 'anticipation' && e.t <= clock.elapsedTime);
    lean.current += ((anticipating ? 1 : 0) - lean.current) * (1 - Math.exp(-dt * 3));
    // the framing is applied directly each frame (the machine always fits a shrinking stage)
    const L = lean.current;
    tgt.set(0.8 * L, cy, 0);
    pos.set(tgt.x * 0.4, cy - 0.3 * k, fit * (1 - 0.08 * L));
    camera.position.copy(pos);
    camera.lookAt(tgt);
  });
  return null;
}

export default function SlotScene({ spin, restStops, slamKey, presentation, stateRef, onStopped, onReelStop, onReady }) {
  const motion = useMemo(() => new ReelMotion(restStops || [0, 0, 0, 0, 0]), []); // eslint-disable-line react-hooks/exhaustive-deps
  const atlas = useMemo(() => createAtlases(), []);
  const small = typeof window !== 'undefined' && Math.min(window.innerWidth, window.innerHeight) < 700;
  return (
    <Canvas
      shadows="percentage"
      dpr={small ? [1, 1.5] : [1, 1.75]}
      camera={{ fov: 32, near: 0.1, far: 40, position: [0, 0.5, 9] }}
      gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
      onCreated={({ gl }) => {
        gl.toneMapping = THREE.ACESFilmicToneMapping;
        gl.toneMappingExposure = 1.05;
        gl.setClearColor(0x000000, 0);
      }}
    >
      <ambientLight intensity={0.18} color="#ffe9c9" />
      <spotLight position={[0, 6, 5]} angle={0.45} penumbra={0.9} intensity={115} color="#ffe6c4" castShadow shadow-mapSize={[1024, 1024]} shadow-bias={-0.0002} />
      <spotLight position={[-6, 2, 1]} angle={0.5} penumbra={1} intensity={60} color="#9fd8ff" />
      <spotLight position={[6, 2, 1]} angle={0.5} penumbra={1} intensity={60} color="#ffc58a" />
      <pointLight position={[0, 0.1, 2.4]} intensity={4} color="#fff1d6" />
      <Suspense fallback={null}>
        <Environment resolution={256} frames={1} environmentIntensity={0.9}>
          <Lightformer form="rect" intensity={4} color="#fff1dc" position={[0, 4, 4]} scale={[10, 0.6, 1]} />
          <Lightformer form="rect" intensity={2.5} color="#ffd9a0" position={[5, 1, 3]} scale={[0.5, 7, 1]} />
          <Lightformer form="rect" intensity={2} color="#cfe1ff" position={[-5, 1, 3]} scale={[0.5, 7, 1]} />
        </Environment>
      </Suspense>
      <ReelDrums motion={motion} atlas={atlas} />
      <Cabinet stateRef={stateRef} />
      <WinPresentation presentation={presentation} />
      <Director motion={motion} spin={spin} slamKey={slamKey} onStopped={onStopped} onReelStop={onReelStop} onReady={onReady} />
      <CameraRig motion={motion} />
    </Canvas>
  );
}
