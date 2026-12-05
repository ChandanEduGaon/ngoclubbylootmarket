import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { SEGMENTS, SEG_ANGLE } from './engine/wheelLayout.js';
import { createFaceTexture, createHubTexture, FACE_RADIUS, HUB_RADIUS } from './wheelTextures.js';
import { createWoodTexture } from '../roulette/textures.js';

export const PEG_RADIUS = 1.455;
export const RIM_OUTER = 1.62;
const PEG_Z = [0.012, 0.112];
const CLAPPER_PIVOT_Y = 1.74;
const CLAPPER_LEN = CLAPPER_PIVOT_Y - 1.405;
const CLAPPER_Z = 0.075;
const BULBS = 48;
const BULB_R = 1.82;

const nonIndexed = (g) => (g.index ? g.toNonIndexed() : g);

/** winRef.current: true while the player's win is being shown (marquee flashes). */
export default function BigWheel({ motion, winRef }) {
  const wheel = useRef();
  const clapper = useRef();
  const bulbs = useRef();
  const tmpColor = useMemo(() => new THREE.Color(), []);

  const tex = useMemo(() => {
    const walnut = createWoodTexture();
    walnut.repeat.set(6, 1);
    return { face: createFaceTexture(), hub: createHubTexture(), walnut };
  }, []);

  const mats = useMemo(
    () => ({
      face: new THREE.MeshPhysicalMaterial({ map: tex.face, roughness: 0.42, clearcoat: 1, clearcoatRoughness: 0.12 }),
      gold: new THREE.MeshPhysicalMaterial({ color: '#d7b26a', metalness: 1, roughness: 0.24, clearcoat: 0.4 }),
      brass: new THREE.MeshStandardMaterial({ color: '#e8cf93', metalness: 1, roughness: 0.18 }),
      walnut: new THREE.MeshPhysicalMaterial({ map: tex.walnut, roughness: 0.4, clearcoat: 1, clearcoatRoughness: 0.12 }),
      walnutDark: new THREE.MeshPhysicalMaterial({ map: tex.walnut, color: '#6b4a35', roughness: 0.5, clearcoat: 0.6 }),
      leather: new THREE.MeshStandardMaterial({ color: '#3a1d10', roughness: 0.72 }),
      hub: new THREE.MeshPhysicalMaterial({ map: tex.hub, metalness: 0.6, roughness: 0.3, clearcoat: 1 }),
      back: new THREE.MeshStandardMaterial({ color: '#0b0705', roughness: 0.9 }),
      bulb: new THREE.MeshBasicMaterial({ toneMapped: false }),
    }),
    [tex],
  );

  const geo = useMemo(() => {
    const face = new THREE.CircleGeometry(FACE_RADIUS, 216);
    // raised gold separators between segments
    const ridges = [];
    for (let i = 0; i < SEGMENTS; i++) {
      const a = Math.PI / 2 + (i + 0.5) * SEG_ANGLE;
      const len = FACE_RADIUS - HUB_RADIUS - 0.02;
      const b = new THREE.BoxGeometry(len, 0.011, 0.012);
      b.translate(HUB_RADIUS + 0.01 + len / 2, 0, 0.006);
      b.rotateZ(a);
      ridges.push(nonIndexed(b));
    }
    // pegs on every boundary, protruding toward the viewer
    const pegs = [];
    for (let i = 0; i < SEGMENTS; i++) {
      const a = Math.PI / 2 + (i + 0.5) * SEG_ANGLE;
      const x = Math.cos(a) * PEG_RADIUS;
      const y = Math.sin(a) * PEG_RADIUS;
      const p = new THREE.CylinderGeometry(0.0115, 0.0125, PEG_Z[1] - PEG_Z[0], 12).rotateX(Math.PI / 2);
      p.translate(x, y, (PEG_Z[0] + PEG_Z[1]) / 2);
      pegs.push(nonIndexed(p));
      const cap = new THREE.SphereGeometry(0.0135, 12, 8);
      cap.translate(x, y, PEG_Z[1]);
      pegs.push(nonIndexed(cap));
    }
    const rimFront = new THREE.RingGeometry(FACE_RADIUS, RIM_OUTER, 216, 1);
    const rimSide = new THREE.CylinderGeometry(RIM_OUTER, RIM_OUTER, 0.16, 216, 1, true).rotateX(Math.PI / 2);
    rimSide.translate(0, 0, -0.07);
    const trims = mergeGeometries([
      nonIndexed(new THREE.TorusGeometry(FACE_RADIUS, 0.012, 10, 216).translate(0, 0, 0.008)),
      nonIndexed(new THREE.TorusGeometry(RIM_OUTER, 0.016, 10, 216).translate(0, 0, 0.004)),
      nonIndexed(new THREE.TorusGeometry(HUB_RADIUS, 0.014, 10, 96).translate(0, 0, 0.04)),
    ]);
    const hubBody = new THREE.CylinderGeometry(HUB_RADIUS, HUB_RADIUS + 0.02, 0.08, 64).rotateX(Math.PI / 2);
    hubBody.translate(0, 0, 0.0);
    const hubCap = new THREE.CircleGeometry(HUB_RADIUS - 0.008, 64).translate(0, 0, 0.0405);

    // static frame around the wheel
    const frameFront = new THREE.RingGeometry(1.69, 1.96, 216, 1).translate(0, 0, -0.04);
    const frameSide = new THREE.CylinderGeometry(1.96, 1.96, 0.22, 216, 1, true).rotateX(Math.PI / 2).translate(0, 0, -0.14);
    const frameTrims = mergeGeometries([
      nonIndexed(new THREE.TorusGeometry(1.69, 0.014, 10, 216).translate(0, 0, -0.035)),
      nonIndexed(new THREE.TorusGeometry(1.96, 0.018, 10, 216).translate(0, 0, -0.03)),
    ]);
    const backDisc = new THREE.CircleGeometry(1.96, 96).translate(0, 0, -0.2);
    const sockets = [];
    for (let i = 0; i < BULBS; i++) {
      const a = (i / BULBS) * Math.PI * 2;
      const s = new THREE.CylinderGeometry(0.03, 0.034, 0.03, 16).rotateX(Math.PI / 2);
      s.translate(Math.cos(a) * BULB_R, Math.sin(a) * BULB_R, -0.03);
      sockets.push(nonIndexed(s));
    }

    // pedestal
    const column = new THREE.CylinderGeometry(0.2, 0.26, 1.3, 48).translate(0, -2.55, -0.25);
    const base = new THREE.CylinderGeometry(0.75, 0.85, 0.14, 64).translate(0, -3.2, -0.25);
    const collar = new THREE.TorusGeometry(0.22, 0.03, 12, 48).rotateX(Math.PI / 2).translate(0, -1.95, -0.25);

    // clapper assembly (pivot at origin, hangs downward)
    const flap = new THREE.BoxGeometry(0.05, CLAPPER_LEN, 0.012, 1, 6, 1).translate(0, -CLAPPER_LEN / 2, 0);
    // taper the leather toward the tip
    const pos = flap.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const k = -pos.getY(i) / CLAPPER_LEN; // 0 at pivot, 1 at tip
      pos.setX(i, pos.getX(i) * (1 - 0.45 * k));
    }
    flap.computeVertexNormals();
    const mount = new THREE.BoxGeometry(0.16, 0.12, 0.07).translate(0, 0.03, -0.02);
    const pin = new THREE.CylinderGeometry(0.018, 0.018, 0.1, 16).rotateX(Math.PI / 2);
    const arrow = new THREE.ConeGeometry(0.05, 0.1, 3).rotateZ(Math.PI).translate(0, 0.14, 0.02);

    return {
      face,
      ridges: mergeGeometries(ridges),
      pegs: mergeGeometries(pegs),
      rimFront,
      rimSide,
      trims,
      hubBody,
      hubCap,
      frameFront,
      frameSide,
      frameTrims,
      backDisc,
      sockets: mergeGeometries(sockets),
      column,
      base,
      collar,
      flap,
      mount,
      pin,
      arrow,
    };
  }, []);

  useEffect(() => {
    const m = bulbs.current;
    if (!m) return;
    const o = new THREE.Object3D();
    for (let i = 0; i < BULBS; i++) {
      const a = (i / BULBS) * Math.PI * 2;
      o.position.set(Math.cos(a) * BULB_R, Math.sin(a) * BULB_R, -0.005);
      o.updateMatrix();
      m.setMatrixAt(i, o.matrix);
      m.setColorAt(i, new THREE.Color('#ffd98a'));
    }
    m.instanceMatrix.needsUpdate = true;
    return () => {
      Object.values(geo).forEach((g) => g.dispose());
      Object.values(mats).forEach((x) => x.dispose());
      Object.values(tex).forEach((x) => x.dispose());
    };
  }, [geo, mats, tex]);

  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    const { theta, clap, speed, spinning } = motion.sample(t);
    if (wheel.current) wheel.current.rotation.z = theta;
    if (clapper.current) clapper.current.rotation.z = (clap * PEG_RADIUS) / CLAPPER_LEN;

    // marquee: chase while spinning, gold flash while a win is shown, steady at rest (no idle animation)
    const m = bulbs.current;
    if (m && m.instanceColor) {
      const winning = !!winRef?.current;
      for (let i = 0; i < BULBS; i++) {
        let k;
        if (spinning) {
          const head = (t * (2 + speed * 2.2)) % BULBS;
          const d = (i - head + BULBS) % BULBS;
          k = 0.25 + 0.75 * Math.max(0, 1 - Math.min(d, BULBS - d) / 5);
        } else if (winning) {
          k = (Math.floor(t * 6) + i) % 2 ? 1 : 0.3;
        } else {
          k = 0.62;
        }
        tmpColor.setRGB(1.0 * k * 2.2, 0.82 * k * 2.2, 0.5 * k * 2.2);
        m.setColorAt(i, tmpColor);
      }
      m.instanceColor.needsUpdate = true;
    }
  });

  return (
    <group>
      {/* static frame, backing and stand */}
      <mesh geometry={geo.backDisc} material={mats.back} />
      <mesh geometry={geo.frameFront} material={mats.walnut} receiveShadow />
      <mesh geometry={geo.frameSide} material={mats.walnutDark} />
      <mesh geometry={geo.frameTrims} material={mats.gold} />
      <mesh geometry={geo.sockets} material={mats.gold} />
      <instancedMesh ref={bulbs} args={[undefined, undefined, BULBS]} material={mats.bulb}>
        <sphereGeometry args={[0.028, 16, 12]} />
      </instancedMesh>
      <mesh geometry={geo.column} material={mats.walnutDark} castShadow />
      <mesh geometry={geo.collar} material={mats.gold} />
      <mesh geometry={geo.base} material={mats.gold} receiveShadow />

      {/* rotating wheel */}
      <group ref={wheel}>
        <mesh geometry={geo.face} material={mats.face} receiveShadow />
        <mesh geometry={geo.ridges} material={mats.gold} />
        <mesh geometry={geo.rimFront} material={mats.walnut} receiveShadow />
        <mesh geometry={geo.rimSide} material={mats.walnutDark} />
        <mesh geometry={geo.trims} material={mats.gold} />
        <mesh geometry={geo.pegs} material={mats.brass} castShadow />
        <mesh geometry={geo.hubBody} material={mats.gold} castShadow />
        <mesh geometry={geo.hubCap} material={mats.hub} />
      </group>

      {/* clapper at 12 o'clock */}
      <group position={[0, CLAPPER_PIVOT_Y, CLAPPER_Z]}>
        <mesh geometry={geo.mount} material={mats.gold} castShadow />
        <mesh geometry={geo.arrow} material={mats.gold} />
        <mesh geometry={geo.pin} material={mats.brass} />
        <group ref={clapper}>
          <mesh geometry={geo.flap} material={mats.leather} castShadow />
        </group>
      </group>
    </group>
  );
}
