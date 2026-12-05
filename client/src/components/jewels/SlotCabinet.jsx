import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { RoundedBox } from '@react-three/drei';
import * as THREE from 'three';
import { REELS } from './engine/slotRules.js';
import { reelX, SYMBOL_H, REEL_W, REEL_PITCH } from './ReelDrums.jsx';

/**
 * The slot machine around the reels (react-three-fiber). Lights read the page's state through
 * stateRef.current = { phase: 'idle' | 'spinning' | 'presenting', winning, free } every frame:
 * they chase while the reels spin, flash while a win is shown and turn green during free spins;
 * at rest they are steady (no idle animation).
 */

export const WIN_HALF_W = 2 * REEL_PITCH + REEL_W / 2 + 0.06;
export const WIN_HALF_H = 1.5 * SYMBOL_H + 0.05;
const PANEL = { halfW: 2.62, bottom: -1.78, top: 1.62 };

/* ------------------------------------------------------------------ helpers */

function roundedRect(shape, x0, y0, x1, y1, r) {
  shape.moveTo(x0 + r, y0);
  shape.lineTo(x1 - r, y0);
  shape.quadraticCurveTo(x1, y0, x1, y0 + r);
  shape.lineTo(x1, y1 - r);
  shape.quadraticCurveTo(x1, y1, x1 - r, y1);
  shape.lineTo(x0 + r, y1);
  shape.quadraticCurveTo(x0, y1, x0, y1 - r);
  shape.lineTo(x0, y0 + r);
  shape.quadraticCurveTo(x0, y0, x0 + r, y0);
  return shape;
}

/** Rounded-rect frame ring around the reel window, `m` wide, beveled. */
function frameRing(m, inset, depth, bevel, r = 0.1) {
  const s = roundedRect(new THREE.Shape(), -WIN_HALF_W - inset - m, -WIN_HALF_H - inset - m, WIN_HALF_W + inset + m, WIN_HALF_H + inset + m, r + m);
  s.holes.push(roundedRect(new THREE.Path(), -WIN_HALF_W - inset, -WIN_HALF_H - inset, WIN_HALF_W + inset, WIN_HALF_H + inset, r));
  return new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 6, curveSegments: 24 });
}

export function canvasTexture(w, h, paint) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  paint(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Brilliant-cut gem: faceted lathe (crown + pavilion). Table faces +Y. */
function gemGeometry(radius, facets = 8) {
  const pts = [
    [0, 0.36],
    [0.58, 0.36],
    [1, 0.08],
    [1, -0.02],
    [0, -0.9],
  ].map(([x, y]) => new THREE.Vector2(x * radius, y * radius));
  const g = new THREE.LatheGeometry(pts, facets);
  return g.toNonIndexed();
}

function goldGrad(ctx, y0, y1) {
  const g = ctx.createLinearGradient(0, y0, 0, y1);
  g.addColorStop(0, '#fff4c8');
  g.addColorStop(0.4, '#f0cd78');
  g.addColorStop(0.62, '#b8862d');
  g.addColorStop(1, '#f5dc9a');
  return g;
}

/* ------------------------------------------------------------------ materials */

function useMaterials() {
  return useMemo(() => {
    const m = {
      lacquer: new THREE.MeshPhysicalMaterial({ color: '#0a1511', roughness: 0.22, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.05 }),
      lacquerDeep: new THREE.MeshPhysicalMaterial({ color: '#061009', roughness: 0.35, clearcoat: 0.8 }),
      gold: new THREE.MeshPhysicalMaterial({ color: '#e3bd6c', metalness: 1, roughness: 0.18, clearcoat: 0.5, clearcoatRoughness: 0.1 }),
      goldSatin: new THREE.MeshStandardMaterial({ color: '#c99a45', metalness: 1, roughness: 0.38 }),
      chrome: new THREE.MeshStandardMaterial({ color: '#2a2a2c', metalness: 1, roughness: 0.12 }),
      emerald: new THREE.MeshPhysicalMaterial({
        color: '#1ed98a',
        metalness: 0.05,
        roughness: 0.02,
        transmission: 0.3,
        thickness: 0.4,
        ior: 1.58,
        clearcoat: 1,
        clearcoatRoughness: 0,
        emissive: new THREE.Color('#0d8a52'),
        emissiveIntensity: 0.9,
        flatShading: true,
        envMapIntensity: 3,
        sheen: 0.4,
        sheenColor: new THREE.Color('#bfffe0'),
      }),
      glassDark: new THREE.MeshPhysicalMaterial({ color: '#0c1f18', roughness: 0.08, clearcoat: 1, metalness: 0.2 }),
    };
    return m;
  }, []);
}

/* ------------------------------------------------------------------ pieces */

function Gem({ position, radius = 0.1, spin = 0, material, setting }) {
  const ref = useRef();
  const geo = useMemo(() => gemGeometry(radius), [radius]);
  useFrame((_, dt) => {
    if (ref.current && spin) ref.current.rotation.y += dt * spin;
  });
  return (
    <group position={position}>
      {/* gold collet */}
      <mesh material={setting} rotation-x={0}>
        <torusGeometry args={[radius * 1.08, radius * 0.18, 12, 32]} />
      </mesh>
      <group rotation-x={Math.PI / 2}>
        <mesh ref={ref} geometry={geo} material={material} castShadow />
      </group>
    </group>
  );
}

function LightPipe({ x, index, stateRef }) {
  const core = useRef();
  const halo = useRef();
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    const { phase, winning, free } = stateRef.current;
    const base = free ? [0.3, 1.0, 0.6] : [1.0, 0.78, 0.38];
    let k = 0.8;
    if (phase === 'spinning') k = 0.7 + 0.6 * Math.abs(Math.sin(t * 10 + index * 1.7));
    if (winning) k = (Math.floor(t * 8) + index) % 2 ? 2 : 0.6;
    if (core.current) core.current.material.color.setRGB(base[0] * k * 2.2, base[1] * k * 2.2, base[2] * k * 2.2);
    if (halo.current) halo.current.material.opacity = 0.18 + 0.12 * k;
  });
  return (
    <group position={[x, 0, 0.34]}>
      <mesh>
        <capsuleGeometry args={[0.075, WIN_HALF_H * 2 - 0.05, 8, 24]} />
        <meshStandardMaterial color="#1b1b1d" metalness={1} roughness={0.15} />
      </mesh>
      <mesh ref={core} position={[0, 0, 0.04]}>
        <capsuleGeometry args={[0.04, WIN_HALF_H * 2 - 0.1, 8, 24]} />
        <meshBasicMaterial toneMapped={false} />
      </mesh>
      <mesh ref={halo} position={[0, 0, 0.02]}>
        <planeGeometry args={[0.5, WIN_HALF_H * 2 + 0.3]} />
        <meshBasicMaterial color="#ffd27a" transparent opacity={0.25} blending={THREE.AdditiveBlending} depthWrite={false} map={useHaloTexture()} />
      </mesh>
    </group>
  );
}

let haloTex = null;
function useHaloTexture() {
  if (!haloTex) {
    haloTex = canvasTexture(64, 256, (ctx, w, h) => {
      const g = ctx.createLinearGradient(0, 0, w, 0);
      g.addColorStop(0, 'rgba(255,255,255,0)');
      g.addColorStop(0.5, 'rgba(255,255,255,1)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      const v = ctx.createLinearGradient(0, 0, 0, h);
      v.addColorStop(0, 'rgba(0,0,0,1)');
      v.addColorStop(0.15, 'rgba(0,0,0,0)');
      v.addColorStop(0.85, 'rgba(0,0,0,0)');
      v.addColorStop(1, 'rgba(0,0,0,1)');
      ctx.globalCompositeOperation = 'destination-out';
      ctx.fillStyle = v;
      ctx.fillRect(0, 0, w, h);
    });
  }
  return haloTex;
}

/** Crest topper: arched lacquer body, gold rim, glowing logo glass, big rotating emerald, marquee bulbs. */
function Topper({ mats, stateRef }) {
  const bulbs = useRef();
  const BULBS = 34;
  const tmp = useMemo(() => new THREE.Color(), []);
  const base = PANEL.top - 0.02;
  const arch = (k) => {
    // k: 0..1 across; returns y of arch top
    const x = (k * 2 - 1) * 2.35;
    return [x, base + 0.42 + Math.sqrt(Math.max(0, 1 - (x / 2.35) ** 2)) * 1.0];
  };
  const geo = useMemo(() => {
    const body = new THREE.Shape();
    body.moveTo(-2.35, base);
    for (let i = 0; i <= 40; i++) body.lineTo(...arch(i / 40));
    body.lineTo(2.35, base);
    body.closePath();
    const bodyGeo = new THREE.ExtrudeGeometry(body, { depth: 0.3, bevelEnabled: true, bevelThickness: 0.06, bevelSize: 0.06, bevelSegments: 6, curveSegments: 32 });
    bodyGeo.translate(0, 0, -0.12);
    // gold rim following the arch
    const pts = [];
    for (let i = 0; i <= 60; i++) {
      const [x, y] = arch(i / 60);
      pts.push(new THREE.Vector3(x, y + 0.02, 0.26));
    }
    const rim = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 120, 0.035, 10, false);
    return { bodyGeo, rim };
  }, []);

  const logo = useMemo(
    () =>
      canvasTexture(1400, 420, (ctx, w, h) => {
        ctx.clearRect(0, 0, w, h);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        // emboss: dark offset, gold face, bright top edge, soft glow
        ctx.font = '700 170px Cinzel, Georgia, serif';
        ctx.shadowColor = 'rgba(255,200,90,0.55)';
        ctx.shadowBlur = 40;
        ctx.fillStyle = goldGrad(ctx, 70, 250);
        ctx.fillText('JEWELS', w / 2, 170);
        ctx.shadowBlur = 0;
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(80,50,10,0.9)';
        ctx.strokeText('JEWELS', w / 2, 170);
        // the site brand, in the app's muted tones (CLAUDE.md "Brand marks inside games")
        ctx.font = '800 62px system-ui, "Segoe UI", Arial, sans-serif';
        ctx.fillStyle = '#aab6bf';
        ctx.fillText('N G O   C L U B', w / 2, 330);
        // ornaments
        ctx.strokeStyle = goldGrad(ctx, 300, 360);
        ctx.lineWidth = 4;
        for (const s of [-1, 1]) {
          ctx.beginPath();
          ctx.moveTo(w / 2 + s * 270, 330);
          ctx.lineTo(w / 2 + s * 470, 330);
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(w / 2 + s * 490, 330, 7, 0, Math.PI * 2);
          ctx.fillStyle = '#f0cd78';
          ctx.fill();
        }
      }),
    [],
  );

  useEffect(() => {
    const m = bulbs.current;
    if (!m) return;
    const o = new THREE.Object3D();
    for (let i = 0; i < BULBS; i++) {
      const [x, y] = arch(0.03 + (0.94 * i) / (BULBS - 1));
      o.position.set(x * 0.985, y + 0.02, 0.3);
      o.updateMatrix();
      m.setMatrixAt(i, o.matrix);
      m.setColorAt(i, new THREE.Color('#ffd98a'));
    }
    m.instanceMatrix.needsUpdate = true;
  }, []);

  useFrame(({ clock }) => {
    const m = bulbs.current;
    if (!m || !m.instanceColor) return;
    const t = clock.elapsedTime;
    const { phase, winning, free } = stateRef.current;
    const c = free ? [0.35, 1, 0.65] : [1, 0.8, 0.45];
    for (let i = 0; i < BULBS; i++) {
      let k;
      if (phase === 'spinning') {
        const head = (t * 22) % BULBS;
        const d = Math.abs(i - head);
        k = 0.35 + 1.4 * Math.max(0, 1 - Math.min(d, BULBS - d) / 4);
      } else if (winning) k = (Math.floor(t * 7) + i) % 2 ? 1.8 : 0.35;
      else k = 0.85;
      tmp.setRGB(c[0] * k * 2.4, c[1] * k * 2.4, c[2] * k * 2.4);
      m.setColorAt(i, tmp);
    }
    m.instanceColor.needsUpdate = true;
  });

  return (
    <group>
      <mesh geometry={geo.bodyGeo} material={mats.lacquer} castShadow receiveShadow />
      <mesh geometry={geo.rim} material={mats.gold} />
      <instancedMesh ref={bulbs} args={[undefined, undefined, BULBS]}>
        <sphereGeometry args={[0.038, 16, 12]} />
        <meshBasicMaterial toneMapped={false} />
      </instancedMesh>
      {/* logo glass */}
      <mesh position={[0, base + 0.5, 0.25]}>
        <planeGeometry args={[3.5, 1.05]} />
        <meshBasicMaterial map={logo} transparent toneMapped={false} color="#ffffff" />
      </mesh>
      {/* crest gem */}
      <Gem position={[0, base + 1.2, 0.28]} radius={0.21} material={mats.emerald} setting={mats.gold} />
    </group>
  );
}

/* ------------------------------------------------------------------ cabinet */

export function Cabinet({ stateRef }) {
  const mats = useMaterials();
  const geo = useMemo(() => {
    const panelShape = roundedRect(new THREE.Shape(), -PANEL.halfW, PANEL.bottom, PANEL.halfW, PANEL.top, 0.22);
    panelShape.holes.push(roundedRect(new THREE.Path(), -WIN_HALF_W - 0.02, -WIN_HALF_H - 0.02, WIN_HALF_W + 0.02, WIN_HALF_H + 0.02, 0.1));
    const panel = new THREE.ExtrudeGeometry(panelShape, { depth: 0.18, bevelEnabled: true, bevelThickness: 0.08, bevelSize: 0.08, bevelSegments: 8, curveSegments: 24 });
    panel.translate(0, 0, 0.04);
    const outer = frameRing(0.15, 0.06, 0.05, 0.045, 0.12);
    outer.translate(0, 0, 0.3);
    const lip = frameRing(0.055, 0.0, 0.05, 0.015, 0.08);
    lip.translate(0, 0, 0.27);
    const line = frameRing(0.012, 0.215, 0.02, 0.008, 0.26);
    line.translate(0, 0, 0.35);
    const dividers = [];
    for (let r = 0; r < REELS - 1; r++) {
      const b = new THREE.CylinderGeometry(0.018, 0.018, WIN_HALF_H * 2, 12);
      b.translate((reelX(r) + reelX(r + 1)) / 2, 0, 0.05);
      dividers.push(b);
    }
    return { panel, outer, lip, line, dividers };
  }, []);

  const belly = useMemo(
    () =>
      canvasTexture(1400, 160, (ctx, w, h) => {
        ctx.clearRect(0, 0, w, h);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = '600 52px Cinzel, Georgia, serif';
        ctx.shadowColor = 'rgba(255,200,90,0.6)';
        ctx.shadowBlur = 18;
        ctx.fillStyle = goldGrad(ctx, 50, 110);
        ctx.fillText('20 LINES   ◆   WILD   ◆   FREE SPINS ×3', w / 2, h / 2 + 4);
      }),
    [],
  );
  const shade = useMemo(
    () =>
      canvasTexture(8, 256, (ctx, w, h) => {
        const g = ctx.createLinearGradient(0, 0, 0, h);
        g.addColorStop(0, 'rgba(0,0,0,0.92)');
        g.addColorStop(0.2, 'rgba(0,0,0,0.3)');
        g.addColorStop(0.34, 'rgba(0,0,0,0)');
        g.addColorStop(0.66, 'rgba(0,0,0,0)');
        g.addColorStop(0.8, 'rgba(0,0,0,0.3)');
        g.addColorStop(1, 'rgba(0,0,0,0.92)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
      }),
    [],
  );
  const glassSheen = useMemo(
    () =>
      canvasTexture(512, 256, (ctx, w, h) => {
        const g = ctx.createLinearGradient(0, 0, w, h);
        g.addColorStop(0, 'rgba(255,255,255,0)');
        g.addColorStop(0.32, 'rgba(255,255,255,0)');
        g.addColorStop(0.38, 'rgba(255,255,255,0.05)');
        g.addColorStop(0.46, 'rgba(255,255,255,0.03)');
        g.addColorStop(0.52, 'rgba(255,255,255,0.035)');
        g.addColorStop(0.56, 'rgba(255,255,255,0)');
        g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
      }),
    [],
  );

  const cx = WIN_HALF_W + 0.215;
  const cy = WIN_HALF_H + 0.215;

  return (
    <group>
      {/* body behind the panel (depth, sides) and base hiding the drums */}
      <RoundedBox args={[PANEL.halfW * 2 + 0.06, PANEL.top - PANEL.bottom + 0.1, 3.8]} radius={0.16} smoothness={6} position={[0, (PANEL.top + PANEL.bottom) / 2, -3.0]} material={mats.lacquerDeep} />
      <RoundedBox args={[PANEL.halfW * 2 + 0.2, 2.6, 3.8]} radius={0.14} smoothness={6} position={[0, PANEL.bottom - 1.25, -1.7]} material={mats.lacquer} />
      <mesh position={[0, PANEL.bottom - 0.06, 0.18]} material={mats.gold}>
        <boxGeometry args={[PANEL.halfW * 2 + 0.24, 0.05, 0.1]} />
      </mesh>
      <mesh position={[0, 0, -0.95]}>
        <planeGeometry args={[WIN_HALF_W * 2 + 0.6, WIN_HALF_H * 2 + 0.6]} />
        <meshBasicMaterial color="#020504" />
      </mesh>

      {/* front panel and multi-layer bezel */}
      <mesh geometry={geo.panel} material={mats.lacquer} castShadow receiveShadow />
      <mesh geometry={geo.lip} material={mats.chrome} />
      <mesh geometry={geo.outer} material={mats.gold} castShadow />
      <mesh geometry={geo.line} material={mats.goldSatin} />
      {[
        [-cx, cy],
        [cx, cy],
        [-cx, -cy],
        [cx, -cy],
      ].map(([x, y], i) => (
        <Gem key={i} position={[x, y, 0.42]} radius={0.085} material={mats.emerald} setting={mats.gold} />
      ))}
      {geo.dividers.map((g, i) => (
        <mesh key={i} geometry={g} material={mats.gold} />
      ))}

      {/* depth shading and glass */}
      <mesh position={[0, 0, 0.08]} renderOrder={5}>
        <planeGeometry args={[WIN_HALF_W * 2 + 0.04, WIN_HALF_H * 2 + 0.04]} />
        <meshBasicMaterial map={shade} transparent depthWrite={false} />
      </mesh>
      <mesh position={[0, 0, 0.2]} renderOrder={6}>
        <planeGeometry args={[WIN_HALF_W * 2 + 0.04, WIN_HALF_H * 2 + 0.04]} />
        <meshBasicMaterial map={glassSheen} transparent depthWrite={false} blending={THREE.AdditiveBlending} />
      </mesh>

      <LightPipe x={-(WIN_HALF_W + 0.47)} index={0} stateRef={stateRef} />
      <LightPipe x={WIN_HALF_W + 0.47} index={1} stateRef={stateRef} />

      {/* belly glass with glowing legend */}
      <mesh position={[0, PANEL.bottom + 0.32, 0.31]} material={mats.glassDark}>
        <boxGeometry args={[3.9, 0.38, 0.03]} />
      </mesh>
      <mesh position={[0, PANEL.bottom + 0.32, 0.33]}>
        <planeGeometry args={[3.9, 0.45]} />
        <meshBasicMaterial map={belly} transparent toneMapped={false} />
      </mesh>

      <Topper mats={mats} stateRef={stateRef} />
    </group>
  );
}
