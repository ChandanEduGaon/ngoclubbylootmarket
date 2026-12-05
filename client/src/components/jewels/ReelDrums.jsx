import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { REELS, STRIP_LENGTH } from './engine/slotRules.js';
import { DELTA, HIDDEN_BEYOND, faceAngle, faceSymbol } from './engine/reelMotion.js';
import { cellOf, COLS, ROWS_ATLAS } from './symbolAtlas.js';

export const SYMBOL_H = 0.62;
export const REEL_W = 0.66;
export const REEL_PITCH = 0.735;
export const DRUM_R = SYMBOL_H / DELTA;
const SUB = 6;
const INSET = 1.5 / 1024;

export const reelX = (r) => (r - (REELS - 1) / 2) * REEL_PITCH;
export const rowY = (row) => (1 - row) * SYMBOL_H; // row 0 = top

/** One drum: STRIP_LENGTH curved faces whose UVs point into the symbol atlas (relabelled while hidden). */
function buildDrum() {
  const vertsPerFace = (SUB + 1) * 2;
  const pos = new Float32Array(STRIP_LENGTH * vertsPerFace * 3);
  const nor = new Float32Array(STRIP_LENGTH * vertsPerFace * 3);
  const uv = new Float32Array(STRIP_LENGTH * vertsPerFace * 2);
  const idx = [];
  for (let f = 0; f < STRIP_LENGTH; f++) {
    const top = -f * DELTA + DELTA / 2;
    for (let j = 0; j <= SUB; j++) {
      const phi = top - (j / SUB) * DELTA;
      for (let side = 0; side < 2; side++) {
        const v = f * vertsPerFace + j * 2 + side;
        const x = (side ? 0.5 : -0.5) * REEL_W;
        pos.set([x, DRUM_R * Math.sin(phi), DRUM_R * Math.cos(phi)], v * 3);
        nor.set([0, Math.sin(phi), Math.cos(phi)], v * 3);
      }
      if (j < SUB) {
        const a = f * vertsPerFace + j * 2;
        idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  const uvAttr = new THREE.BufferAttribute(uv, 2);
  uvAttr.setUsage(THREE.DynamicDrawUsage);
  g.setAttribute('uv', uvAttr);
  g.setIndex(idx);
  return g;
}

function paintFace(geometry, f, sym) {
  const uv = geometry.attributes.uv;
  const { col, row } = cellOf(sym);
  const u0 = col / COLS + INSET;
  const u1 = (col + 1) / COLS - INSET;
  const vTop = 1 - row / ROWS_ATLAS - INSET;
  const vBot = 1 - (row + 1) / ROWS_ATLAS + INSET;
  const vertsPerFace = (SUB + 1) * 2;
  for (let j = 0; j <= SUB; j++) {
    const v = vTop - (j / SUB) * (vTop - vBot);
    const base = f * vertsPerFace + j * 2;
    uv.setXY(base, u0, v);
    uv.setXY(base + 1, u1, v);
  }
}

export default function ReelDrums({ motion, atlas }) {
  const groups = useRef([]);
  const drums = useMemo(
    () =>
      Array.from({ length: REELS }, (_, r) => {
        const geometry = buildDrum();
        const shifts = new Array(STRIP_LENGTH).fill(motion.shifts[r]);
        for (let f = 0; f < STRIP_LENGTH; f++) paintFace(geometry, f, faceSymbol(r, f, shifts[f]));
        geometry.attributes.uv.needsUpdate = true;
        const material = new THREE.MeshStandardMaterial({ map: atlas.sharp, roughness: 0.42, metalness: 0.02 });
        return { geometry, material, shifts };
      }),
    [motion, atlas],
  );

  useEffect(
    () => () =>
      drums.forEach((d) => {
        d.geometry.dispose();
        d.material.dispose();
      }),
    [drums],
  );

  useFrame(({ clock }) => {
    const states = motion.sample(clock.elapsedTime);
    states.forEach(({ angle, speed, shift }, r) => {
      const d = drums[r];
      const g = groups.current[r];
      if (g) g.rotation.x = angle;
      // virtual reel: relabel faces only while they are out of sight
      let dirty = false;
      for (let f = 0; f < STRIP_LENGTH; f++) {
        if (d.shifts[f] !== shift && Math.abs(faceAngle(f, angle)) > HIDDEN_BEYOND) {
          d.shifts[f] = shift;
          paintFace(d.geometry, f, faceSymbol(r, f, shift));
          dirty = true;
        }
      }
      if (dirty) d.geometry.attributes.uv.needsUpdate = true;
      const map = speed > 7 ? atlas.blur : atlas.sharp;
      if (d.material.map !== map) {
        d.material.map = map;
        d.material.needsUpdate = true;
      }
    });
  });

  return (
    <group>
      {drums.map((d, r) => (
        <group key={r} position={[reelX(r), 0, -DRUM_R]}>
          <group ref={(el) => (groups.current[r] = el)}>
            <mesh geometry={d.geometry} material={d.material} receiveShadow />
          </group>
        </group>
      ))}
    </group>
  );
}
