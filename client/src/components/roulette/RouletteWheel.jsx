import { useMemo, useRef, useEffect } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import {
  WHEEL,
  lathe,
  polarRing,
  fretGeometry,
  rodBetween,
  polar,
  mergeGeometries,
  surfaceHeight,
} from './engine/wheelGeometry.js';
import { createNumberTexture, createWoodTexture } from './textures.js';

/**
 * Fully procedural European roulette wheel.
 * Static: bowl, ball track, apron, deflectors, outer rim.
 * Rotating (rotor): cone, turret, pockets, frets, number ring.
 */
export default function RouletteWheel({ motion }) {
  const rotor = useRef();

  const tex = useMemo(() => {
    const numbers = createNumberTexture();
    const walnut = createWoodTexture();
    walnut.repeat.set(10, 1);
    const cone = createWoodTexture({ base: '#4a2a16', light: '#8a5a33', dark: '#24130a', seed: 29 });
    cone.repeat.set(8, 1);
    const track = createWoodTexture({ base: '#1d100a', light: '#3b2314', dark: '#0b0604', seed: 5 });
    track.repeat.set(14, 1);
    return { numbers, walnut, cone, track };
  }, []);

  const mats = useMemo(() => {
    const gold = new THREE.MeshPhysicalMaterial({
      color: '#d7b26a',
      metalness: 1,
      roughness: 0.22,
      clearcoat: 0.4,
    });
    const chrome = new THREE.MeshPhysicalMaterial({ color: '#e7d6b0', metalness: 1, roughness: 0.16 });
    const walnut = new THREE.MeshPhysicalMaterial({
      map: tex.walnut,
      roughness: 0.42,
      clearcoat: 1,
      clearcoatRoughness: 0.12,
      side: THREE.DoubleSide,
    });
    const cone = new THREE.MeshPhysicalMaterial({
      map: tex.cone,
      roughness: 0.38,
      clearcoat: 1,
      clearcoatRoughness: 0.1,
      side: THREE.DoubleSide,
    });
    const track = new THREE.MeshPhysicalMaterial({
      map: tex.track,
      roughness: 0.3,
      clearcoat: 1,
      clearcoatRoughness: 0.06,
      side: THREE.DoubleSide,
    });
    const numbers = new THREE.MeshPhysicalMaterial({
      map: tex.numbers,
      roughness: 0.4,
      clearcoat: 0.7,
      clearcoatRoughness: 0.2,
    });
    const pockets = new THREE.MeshPhysicalMaterial({ map: tex.numbers, roughness: 0.62, sheen: 0.4 });
    const shadow = new THREE.MeshStandardMaterial({ color: '#050302', roughness: 1 });
    return { gold, chrome, walnut, cone, track, numbers, pockets, shadow };
  }, [tex]);

  const geo = useMemo(() => {
    const W = WHEEL;
    /* ---------- static bowl ---------- */
    const bowlTrack = lathe([
      [0.99, 0.03],
      [W.apronInner, W.apronInnerY],
      [1.065, 0.12],
      [W.apronOuter, W.apronOuterY],
      [1.15, W.trackY],
      [1.21, W.trackY],
      [1.222, 0.185],
      [1.235, 0.212],
      [1.25, 0.245],
      [1.262, 0.268],
      [1.27, W.rimY],
    ]);
    const outerRim = lathe([
      [1.283, W.rimY + 0.004],
      [1.38, 0.29],
      [1.43, 0.282],
      [1.46, 0.255],
      [1.475, 0.2],
      [1.478, 0.08],
      [1.49, -0.06],
      [1.52, -0.12],
      [W.outerRadius, W.baseY],
    ]);
    const rimTrim = new THREE.TorusGeometry(W.rimRadius, 0.009, 12, 200).rotateX(-Math.PI / 2).translate(0, W.rimY, 0);
    const outerTrim = new THREE.TorusGeometry(1.476, 0.007, 10, 200).rotateX(-Math.PI / 2).translate(0, 0.205, 0);
    const basin = new THREE.CircleGeometry(1.0, 64).rotateX(-Math.PI / 2).translate(0, -0.07, 0);

    // eight deflectors (diamonds) on the apron, alternating orientation
    const diamonds = [];
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      const r = 1.075;
      const d = new THREE.OctahedronGeometry(1, 0);
      const vertical = i % 2 === 0;
      d.scale(vertical ? 0.012 : 0.04, 0.013, vertical ? 0.04 : 0.012);
      // tilt with the apron slope
      d.rotateZ(Math.atan2(W.apronOuterY - W.apronInnerY, W.apronOuter - W.apronInner));
      d.rotateY(a);
      const [x, , z] = polar(r, a);
      d.translate(x, surfaceHeight(r) + 0.009, z);
      diamonds.push(d.index ? d.toNonIndexed() : d);
    }
    const deflectors = mergeGeometries(diamonds);
    deflectors.computeVertexNormals();

    /* ---------- rotor ---------- */
    const cone = lathe([
      [W.coneInner, W.coneInnerY],
      [0.3, 0.178],
      [0.45, 0.118],
      [W.pocketInner, W.wallY + 0.002],
      [W.pocketInner, W.pocketFloorY - 0.005],
    ]);
    const pocketFloor = polarRing({ rIn: W.pocketInner - 0.002, rOut: W.pocketOuter + 0.002, yIn: 0, yOut: 0 });
    const outerWall = lathe([
      [W.pocketOuter, W.pocketFloorY - 0.005],
      [W.pocketOuter, W.numberInnerY],
    ]);
    const numberRing = polarRing({
      rIn: W.numberInner,
      rOut: W.numberOuter,
      yIn: W.numberInnerY,
      yOut: W.numberOuterY,
    });
    const rotorEdge = lathe([
      [W.numberOuter - 0.001, W.numberOuterY],
      [0.98, W.numberOuterY + 0.002],
      [W.rotorRadius, W.numberOuterY - 0.012],
      [W.rotorRadius, -0.02],
      [0.92, -0.06],
    ]);
    const frets = fretGeometry();

    const trims = mergeGeometries([
      new THREE.TorusGeometry(W.pocketOuter, 0.0055, 10, 200).rotateX(-Math.PI / 2).translate(0, W.numberInnerY, 0),
      new THREE.TorusGeometry(W.pocketInner, 0.0055, 10, 200).rotateX(-Math.PI / 2).translate(0, W.wallY + 0.003, 0),
      new THREE.TorusGeometry(W.numberOuter + 0.004, 0.006, 10, 200).rotateX(-Math.PI / 2).translate(0, W.numberOuterY + 0.002, 0),
    ]);

    // turret (spindle) + cross handles
    const turretBody = lathe(
      [
        [0.0, 0.452],
        [0.013, 0.45],
        [0.02, 0.438],
        [0.014, 0.415],
        [0.013, 0.38],
        [0.022, 0.355],
        [0.034, 0.34],
        [0.034, 0.328],
        [0.022, 0.316],
        [0.028, 0.296],
        [0.05, 0.272],
        [0.078, 0.252],
        [0.115, 0.236],
        [W.coneInner + 0.002, W.coneInnerY + 0.001],
      ],
      96,
    );
    const armParts = [];
    for (let k = 0; k < 4; k++) {
      const a = (k * Math.PI) / 2;
      const tip = polar(0.165, a, 0.334);
      armParts.push(rodBetween([0, 0.334, 0], tip, 0.0085, 12).toNonIndexed());
      const knob = new THREE.SphereGeometry(0.019, 20, 14);
      knob.translate(...polar(0.18, a, 0.334));
      armParts.push(knob.toNonIndexed());
      const collar = new THREE.CylinderGeometry(0.012, 0.012, 0.012, 14).rotateZ(Math.PI / 2).rotateY(a);
      collar.translate(...polar(0.155, a, 0.334));
      armParts.push(collar.toNonIndexed());
    }
    const arms = mergeGeometries(armParts);

    // gold spokes inlaid in the cone
    const spokes = [];
    for (let k = 0; k < 4; k++) {
      const a = (k * Math.PI) / 2 + Math.PI / 4;
      spokes.push(
        rodBetween(polar(W.coneInner + 0.02, a, 0.213), polar(W.pocketInner - 0.03, a, 0.068), 0.0055, 8).toNonIndexed(),
      );
    }
    const coneSpokes = mergeGeometries(spokes);

    return {
      bowlTrack,
      outerRim,
      rimTrim,
      outerTrim,
      basin,
      deflectors,
      cone,
      pocketFloor,
      outerWall,
      numberRing,
      rotorEdge,
      frets,
      trims,
      turretBody,
      arms,
      coneSpokes,
    };
  }, []);

  useEffect(
    () => () => {
      Object.values(geo).forEach((g) => g.dispose());
      Object.values(mats).forEach((m) => m.dispose());
      Object.values(tex).forEach((t) => t.dispose());
    },
    [geo, mats, tex],
  );

  useFrame(({ clock }) => {
    if (rotor.current) rotor.current.rotation.y = motion.wheelAngle(clock.elapsedTime);
  });

  return (
    <group>
      {/* ---------- static bowl ---------- */}
      <mesh geometry={geo.basin} material={mats.shadow} />
      <mesh geometry={geo.bowlTrack} material={mats.track} receiveShadow />
      <mesh geometry={geo.outerRim} material={mats.walnut} castShadow receiveShadow />
      <mesh geometry={geo.rimTrim} material={mats.gold} castShadow />
      <mesh geometry={geo.outerTrim} material={mats.gold} />
      <mesh geometry={geo.deflectors} material={mats.chrome} castShadow />

      {/* ---------- rotor ---------- */}
      <group ref={rotor}>
        <mesh geometry={geo.cone} material={mats.cone} receiveShadow />
        <mesh geometry={geo.pocketFloor} material={mats.pockets} receiveShadow />
        <mesh geometry={geo.outerWall} material={mats.track} receiveShadow />
        <mesh geometry={geo.numberRing} material={mats.numbers} receiveShadow />
        <mesh geometry={geo.rotorEdge} material={mats.walnut} receiveShadow />
        <mesh geometry={geo.frets} material={mats.chrome} castShadow receiveShadow />
        <mesh geometry={geo.trims} material={mats.gold} />
        <mesh geometry={geo.coneSpokes} material={mats.gold} castShadow />
        <mesh geometry={geo.turretBody} material={mats.gold} castShadow />
        <mesh geometry={geo.arms} material={mats.gold} castShadow />
      </group>
    </group>
  );
}
