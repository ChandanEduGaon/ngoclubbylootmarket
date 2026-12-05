import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { POCKET_COUNT } from './rouletteSequence.js';

import { WHEEL, POCKET_ANGLE, pocketAngle, polar } from './wheelSpec.js';

export * from './wheelSpec.js';

/* ---------------------------------------------------------------- geometry builders */

export function lathe(points, segments = 160) {
  const g = new THREE.LatheGeometry(
    points.map(([r, y]) => new THREE.Vector2(r, y)),
    segments,
  );
  g.computeVertexNormals();
  return g;
}

/**
 * Flat or conical annulus with planar UVs mapped onto a shared polar texture
 * (u,v derived from world x / −z so a canvas drawn in polar layout lands correctly).
 */
export function polarRing({ rIn, rOut, yIn, yOut, segments = 222, texRadius = WHEEL.textureRadius }) {
  const pos = [];
  const uv = [];
  const idx = [];
  for (let i = 0; i <= segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    const c = Math.cos(a);
    const s = Math.sin(a);
    for (const [r, y] of [
      [rIn, yIn],
      [rOut, yOut],
    ]) {
      pos.push(r * c, y, -r * s);
      uv.push(0.5 + (r * c) / (2 * texRadius), 0.5 + (r * s) / (2 * texRadius));
    }
  }
  for (let i = 0; i < segments; i++) {
    const a = 2 * i;
    idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** The 37 metal separators (frets) between pockets, merged into one geometry. */
export function fretGeometry() {
  const W = WHEEL;
  const len = W.pocketOuter - W.pocketInner + 0.004;
  const parts = [];
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < POCKET_COUNT; i++) {
    const a = pocketAngle(i) + POCKET_ANGLE / 2;
    // blade
    const blade = new THREE.BoxGeometry(len, W.wallY + 0.004, 0.0075, 1, 1, 1);
    q.setFromAxisAngle(up, a);
    m.compose(new THREE.Vector3(...polar((W.pocketInner + W.pocketOuter) / 2, a, (W.wallY + 0.004) / 2)), q, new THREE.Vector3(1, 1, 1));
    blade.applyMatrix4(m);
    parts.push(blade);
    // rounded cap along the top edge
    const cap = new THREE.CylinderGeometry(0.0055, 0.0055, len, 8, 1);
    cap.rotateZ(Math.PI / 2);
    m.compose(new THREE.Vector3(...polar((W.pocketInner + W.pocketOuter) / 2, a, W.wallY + 0.004)), q, new THREE.Vector3(1, 1, 1));
    cap.applyMatrix4(m);
    parts.push(cap);
  }
  const merged = mergeGeometries(parts.map((p) => p.toNonIndexed()));
  merged.computeVertexNormals();
  return merged;
}

/** A thin rod from point A to point B (used for turret arms and cone spokes). */
export function rodBetween(a, b, radius = 0.006, radial = 10) {
  const va = new THREE.Vector3(...a);
  const vb = new THREE.Vector3(...b);
  const dir = vb.clone().sub(va);
  const g = new THREE.CylinderGeometry(radius, radius, dir.length(), radial, 1);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
  g.applyQuaternion(q);
  const mid = va.add(vb).multiplyScalar(0.5);
  g.translate(mid.x, mid.y, mid.z);
  return g;
}

export { mergeGeometries };
