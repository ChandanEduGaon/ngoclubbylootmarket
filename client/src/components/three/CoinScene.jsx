import { useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { prefersReducedMotion } from './GameStage';

// Face art drawn once on a 2D canvas and used as a texture: a modern polished
// silver coin in the app theme. Bevelled rim, a deep-green enamel band with
// silver studs, a brushed recessed field, and the site brand struck in silver
// relief (muted, no bright brand colours): heads = the coin logo, tails = the
// "NGO Club" wordmark, each with a small spaced side label.
const SILVER = { hi: '#ffffff', mid: '#d9e0e7', low: '#9eaab6', deep: '#4f5d6b' };
const ENAMEL = { hi: '#4ade80', mid: '#22c55e', low: '#15803d' };
const SANS = 'Rubik, "Segoe UI", system-ui, sans-serif';

/** Draw `shape` as embossed relief: light edge up-left, dark edge down-right, mid fill. */
function emboss(g, shape, depth = 3, fill = SILVER.mid) {
  g.save();
  g.fillStyle = 'rgba(255,255,255,0.85)';
  g.translate(-depth, -depth); shape(); g.fill();
  g.translate(depth * 2, depth * 2);
  g.fillStyle = 'rgba(28,38,50,0.75)'; shape(); g.fill();
  g.restore();
  g.fillStyle = fill; shape(); g.fill();
}

const circle = (g, x, y, r) => { g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); };

function makeFaceTexture(side) {
  const size = 512;
  const C = size / 2;
  const cnv = document.createElement('canvas');
  cnv.width = cnv.height = size;
  const g = cnv.getContext('2d');

  // polished silver base
  const base = g.createRadialGradient(C * 0.75, C * 0.65, 20, C, C, C);
  base.addColorStop(0, SILVER.hi);
  base.addColorStop(0.55, SILVER.mid);
  base.addColorStop(1, SILVER.low);
  g.fillStyle = base;
  g.fillRect(0, 0, size, size);

  // raised outer rim (bevel: light top-left, dark bottom-right)
  const rim = g.createLinearGradient(0, 0, size, size);
  rim.addColorStop(0, 'rgba(255,255,255,0.95)');
  rim.addColorStop(0.5, 'rgba(170,182,195,0.4)');
  rim.addColorStop(1, 'rgba(40,52,66,0.85)');
  g.lineWidth = 22;
  g.strokeStyle = rim;
  circle(g, C, C, C * 0.93); g.stroke();

  // green enamel band, glossy, with a thin silver line on both edges
  const band = g.createLinearGradient(0, 0, size, size);
  band.addColorStop(0, ENAMEL.hi);
  band.addColorStop(0.45, ENAMEL.mid);
  band.addColorStop(1, ENAMEL.low);
  g.fillStyle = band;
  g.beginPath();
  g.arc(C, C, C * 0.86, 0, Math.PI * 2);
  g.arc(C, C, C * 0.72, 0, Math.PI * 2, true);
  g.fill();
  g.lineWidth = 4;
  g.strokeStyle = 'rgba(235,241,246,0.9)';
  circle(g, C, C, C * 0.86); g.stroke();
  circle(g, C, C, C * 0.72); g.stroke();
  // silver studs set into the band
  for (let i = 0; i < 24; i++) {
    const t = (i / 24) * Math.PI * 2;
    const bx = C + Math.cos(t) * C * 0.79;
    const by = C + Math.sin(t) * C * 0.79;
    const stud = g.createRadialGradient(bx - 2, by - 2, 0.5, bx, by, 6);
    stud.addColorStop(0, '#ffffff');
    stud.addColorStop(0.6, SILVER.mid);
    stud.addColorStop(1, SILVER.deep);
    g.fillStyle = stud;
    circle(g, bx, by, 5.5); g.fill();
  }
  // gloss on the enamel
  const enamelGloss = g.createLinearGradient(0, 0, 0, size);
  enamelGloss.addColorStop(0, 'rgba(255,255,255,0.45)');
  enamelGloss.addColorStop(0.35, 'rgba(255,255,255,0)');
  g.fillStyle = enamelGloss;
  g.beginPath();
  g.arc(C, C, C * 0.86, 0, Math.PI * 2);
  g.arc(C, C, C * 0.72, 0, Math.PI * 2, true);
  g.fill();

  // recessed brushed field
  const field = g.createRadialGradient(C * 0.8, C * 0.7, 10, C, C, C * 0.72);
  field.addColorStop(0, '#f6f8fa');
  field.addColorStop(1, '#b9c3cd');
  g.fillStyle = field;
  circle(g, C, C, C * 0.72); g.fill();
  g.save();
  circle(g, C, C, C * 0.72); g.clip();
  g.lineWidth = 1;
  for (let r = 6; r < C * 0.72; r += 3) {
    g.strokeStyle = r % 2 ? 'rgba(255,255,255,0.07)' : 'rgba(40,52,66,0.06)';
    circle(g, C, C, r); g.stroke();
  }
  g.restore();
  g.lineWidth = 3;
  g.strokeStyle = 'rgba(40,52,66,0.55)';
  circle(g, C, C, C * 0.72 - 2); g.stroke();

  g.textAlign = 'center';
  g.textBaseline = 'middle';
  if (side === 'heads') {
    // brand logo in relief: two overlapping coins (the site's coin mark)
    const ring = (cx, cy, r) => () => {
      g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2);
      g.arc(cx, cy, r * 0.7, 0, Math.PI * 2, true);
    };
    emboss(g, ring(C - 30, C - 18, 62), 4);
    emboss(g, ring(C + 30, C + 4, 62), 4);
    emboss(g, () => circle(g, C + 30, C + 4, 26), 3);
  } else {
    // brand wordmark in relief, modern sans
    const word = (txt, y, font) => () => { g.font = font; g.beginPath(); g.rect(0, 0, 0, 0); g.fillText(txt, C, y); };
    emboss(g, word('NGO', C - 20, `900 118px ${SANS}`), 4);
    emboss(g, word('C L U B', C + 58, `600 40px ${SANS}`), 3);
  }
  // small spaced side label
  emboss(g, () => {
    g.font = `700 24px ${SANS}`; g.beginPath(); g.rect(0, 0, 0, 0);
    g.fillText(side === 'heads' ? 'H E A D S' : 'T A I L S', C, C + 116);
  }, 2, SILVER.low);

  // glossy sheen across the face
  const sheen = g.createLinearGradient(0, 0, size, size);
  sheen.addColorStop(0, 'rgba(255,255,255,0.4)');
  sheen.addColorStop(0.45, 'rgba(255,255,255,0)');
  sheen.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = sheen;
  circle(g, C, C, C); g.fill();

  // crisp specular streak (glossy highlight) across the upper-left
  g.save();
  circle(g, C, C, C * 0.95); g.clip();
  g.translate(C * 0.72, C * 0.5);
  g.rotate(-Math.PI / 4);
  const streak = g.createLinearGradient(0, -26, 0, 26);
  streak.addColorStop(0, 'rgba(255,255,255,0)');
  streak.addColorStop(0.5, 'rgba(255,255,255,0.5)');
  streak.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = streak;
  g.beginPath(); g.ellipse(0, 0, C * 0.6, 22, 0, 0, Math.PI * 2); g.fill();
  g.restore();

  const tex = new THREE.CanvasTexture(cnv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

const easeOut = (t) => 1 - Math.pow(1 - t, 3);

/**
 * Display-only coin. `angle` is the target rotation in degrees (heads = multiple
 * of 360, tails = +180), computed from the server result by the page.
 * `tossing` starts the 1.7s toss; `waiting` makes it bob while the request is in flight.
 */
export default function CoinScene({ angle = 0, tossing = false, waiting = false, duration = 1.7 }) {
  const invalidate = useThree((s) => s.invalidate);
  const hop = useRef();
  const spin = useRef();
  const shadow = useRef();
  const anim = useRef({ t0: null, from: 0, to: 0, lastAngle: 0 });
  const reduced = useMemo(() => prefersReducedMotion(), []);

  const [heads, tails] = useMemo(() => [makeFaceTexture('heads'), makeFaceTexture('tails')], []);

  useFrame(({ clock }) => {
    const a = anim.current;
    const target = (angle * Math.PI) / 180;

    if (tossing) {
      if (a.t0 === null) { a.t0 = clock.elapsedTime; a.from = spin.current.rotation.x; a.to = target; }
      const p = Math.min((clock.elapsedTime - a.t0) / duration, 1);
      spin.current.rotation.x = a.from + (a.to - a.from) * easeOut(p);
      const h = reduced ? 0 : Math.sin(Math.PI * p);
      hop.current.position.y = h * 1.5;
      // smaller as it rises (moving away), back to full size as it lands
      hop.current.scale.setScalar(1 - h * 0.3);
      shadow.current.scale.setScalar(1 - h * 0.45);
      shadow.current.material.opacity = 0.5 - h * 0.3;
      invalidate();
      return;
    }

    a.t0 = null;
    if (waiting && !reduced) {
      hop.current.position.y = Math.sin(clock.elapsedTime * 6) * 0.06 + 0.06;
      spin.current.rotation.x += 0.04; // idle shimmy while the request is in flight
      invalidate();
    } else {
      // settle exactly on the result (or the resting side)
      spin.current.rotation.x = target;
      hop.current.position.y = 0;
      hop.current.scale.setScalar(1);
    }
  });

  return (
    <group position={[0, -0.1, 0]} scale={0.82}>
      <group ref={hop}>
        <group rotation={[0, 0, 0]}>
          <group ref={spin}>
            {/* rim: polished silver */}
            <mesh castShadow rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[1, 1, 0.16, 64, 1, true]} />
              <meshPhysicalMaterial color="#eef2f6" metalness={0.85} roughness={0.12} clearcoat={1} clearcoatRoughness={0.05} />
            </mesh>
            {/* green enamel stripe around the edge */}
            <mesh rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[1.004, 1.004, 0.05, 64, 1, true]} />
              <meshPhysicalMaterial color="#22c55e" metalness={0.2} roughness={0.18} clearcoat={1} clearcoatRoughness={0.05} />
            </mesh>
            {/* bevelled edge ring on each side */}
            {[0.082, -0.082].map((z) => (
              <mesh key={z} position={[0, 0, z]}>
                <ringGeometry args={[0.93, 1, 64]} />
                <meshPhysicalMaterial color="#d3dae2" metalness={0.85} roughness={0.15} clearcoat={1} clearcoatRoughness={0.05} side={THREE.DoubleSide} />
              </mesh>
            ))}
            {/* faces */}
            <mesh position={[0, 0, 0.081]}>
              <circleGeometry args={[0.93, 64]} />
              <meshPhysicalMaterial map={heads} metalness={0.35} roughness={0.16} clearcoat={1} clearcoatRoughness={0.04} />
            </mesh>
            <mesh position={[0, 0, -0.081]} rotation={[Math.PI, 0, 0]}>
              <circleGeometry args={[0.93, 64]} />
              <meshPhysicalMaterial map={tails} metalness={0.35} roughness={0.16} clearcoat={1} clearcoatRoughness={0.04} />
            </mesh>
          </group>
        </group>
      </group>

      {/* floor shadow */}
      <mesh ref={shadow} position={[0, -1.35, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[0.85, 32]} />
        <meshBasicMaterial color="#000" transparent opacity={0.5} depthWrite={false} />
      </mesh>
    </group>
  );
}
