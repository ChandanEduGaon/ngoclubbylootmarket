import * as THREE from 'three';
import { WHEEL_SEQUENCE, numberColor } from './engine/rouletteSequence.js';
import { POCKET_ANGLE, WHEEL } from './engine/wheelGeometry.js';

/* Procedural canvas textures: no image assets required. */

function makeCanvas(w, h = w) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

// deterministic PRNG so textures look the same on every load
function rng(seed = 7) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

const POCKET_COLORS = {
  red: ['#7d1316', '#5a0c0f'],
  black: ['#151515', '#070707'],
  green: ['#0f6a3d', '#08492a'],
};
const NUMBER_COLORS = {
  red: ['#a8191d', '#86121a'],
  black: ['#1b1b1b', '#0d0d0d'],
  green: ['#13804a', '#0c5c34'],
};

function drawNumberDisc(ctx, size) {
  const S = size / 2 / WHEEL.textureRadius; // px per unit
  const c = size / 2;
  ctx.clearRect(0, 0, size, size);
  ctx.fillStyle = '#120b07';
  ctx.fillRect(0, 0, size, size);

  const sector = (r0, r1, a0, a1, colors) => {
    const g = ctx.createRadialGradient(c, c, r0 * S, c, c, r1 * S);
    g.addColorStop(0, colors[1]);
    g.addColorStop(0.55, colors[0]);
    g.addColorStop(1, colors[1]);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(c, c, r1 * S, a0, a1);
    ctx.arc(c, c, r0 * S, a1, a0, true);
    ctx.closePath();
    ctx.fill();
  };

  for (let i = 0; i < WHEEL_SEQUENCE.length; i++) {
    const n = WHEEL_SEQUENCE[i];
    const col = numberColor(n);
    // canvas angle θ = −(local angle); local pocket angle = −i·P  →  θ = i·P
    const a0 = i * POCKET_ANGLE - POCKET_ANGLE / 2;
    const a1 = i * POCKET_ANGLE + POCKET_ANGLE / 2;
    sector(WHEEL.pocketInner - 0.03, WHEEL.pocketOuter, a0 - 0.002, a1 + 0.002, POCKET_COLORS[col]);
    sector(WHEEL.numberInner, WHEEL.numberOuter + 0.01, a0 - 0.002, a1 + 0.002, NUMBER_COLORS[col]);

    // gold separators in the number band
    ctx.strokeStyle = 'rgba(214,178,104,0.95)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(c + Math.cos(a0) * WHEEL.numberInner * S, c + Math.sin(a0) * WHEEL.numberInner * S);
    ctx.lineTo(c + Math.cos(a0) * WHEEL.numberOuter * S, c + Math.sin(a0) * WHEEL.numberOuter * S);
    ctx.stroke();

    // number, upright when read from outside the wheel
    const theta = i * POCKET_ANGLE;
    const rm = (WHEEL.numberInner + WHEEL.numberOuter) / 2 + 0.006;
    ctx.save();
    ctx.translate(c + Math.cos(theta) * rm * S, c + Math.sin(theta) * rm * S);
    ctx.rotate(theta + Math.PI / 2);
    ctx.fillStyle = '#f4ead2';
    ctx.font = `600 ${Math.round(0.072 * S)}px Cinzel, "Cormorant Garamond", Georgia, serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = 'rgba(0,0,0,0.55)';
    ctx.shadowBlur = 4;
    ctx.fillText(String(n), 0, 0);
    ctx.restore();
  }

  // gold hairlines around the number band
  ctx.strokeStyle = 'rgba(222,188,112,1)';
  for (const [r, w] of [
    [WHEEL.numberInner + 0.004, 4],
    [WHEEL.numberOuter - 0.002, 5],
  ]) {
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.arc(c, c, r * S, 0, Math.PI * 2);
    ctx.stroke();
  }
}

export function createNumberTexture(size = 2048) {
  const canvas = makeCanvas(size);
  const ctx = canvas.getContext('2d');
  drawNumberDisc(ctx, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  // redraw once the display font is available
  if (document.fonts?.load) {
    document.fonts
      .load('600 64px Cinzel')
      .then(() => {
        drawNumberDisc(ctx, size);
        tex.needsUpdate = true;
      })
      .catch(() => {});
  }
  return tex;
}

/** Walnut / burl-ish wood. Grain runs horizontally (around the wheel on lathe UVs). */
export function createWoodTexture({ base = '#3a2214', light = '#6b4126', dark = '#1c0f08', seed = 11, w = 1024, h = 512 } = {}) {
  const canvas = makeCanvas(w, h);
  const ctx = canvas.getContext('2d');
  const rand = rng(seed);
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, base);
  g.addColorStop(0.5, light);
  g.addColorStop(1, base);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  ctx.globalAlpha = 0.5;
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, w, h);
  ctx.globalAlpha = 1;

  for (let k = 0; k < 220; k++) {
    const y0 = rand() * h;
    const amp = 2 + rand() * 10;
    const freq = (1 + Math.floor(rand() * 4)) * ((Math.PI * 2) / w);
    const phase = rand() * Math.PI * 2;
    ctx.strokeStyle = rand() > 0.5 ? dark : light;
    ctx.globalAlpha = 0.06 + rand() * 0.18;
    ctx.lineWidth = 0.6 + rand() * 2.4;
    ctx.beginPath();
    for (let x = 0; x <= w; x += 8) {
      const y = y0 + Math.sin(x * freq + phase) * amp + Math.sin(x * freq * 3.1 + phase) * amp * 0.25;
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  // pores
  ctx.globalAlpha = 0.12;
  ctx.fillStyle = dark;
  for (let k = 0; k < 5000; k++) ctx.fillRect(rand() * w, rand() * h, 1 + rand() * 2, 1);
  ctx.globalAlpha = 1;

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  return tex;
}

/** Casino baize. */
export function createFeltTexture(size = 512) {
  const canvas = makeCanvas(size);
  const ctx = canvas.getContext('2d');
  const rand = rng(3);
  ctx.fillStyle = '#0b4a31';
  ctx.fillRect(0, 0, size, size);
  const img = ctx.getImageData(0, 0, size, size);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (rand() - 0.5) * 22;
    img.data[i] += n * 0.5;
    img.data[i + 1] += n;
    img.data[i + 2] += n * 0.7;
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(10, 10);
  return tex;
}
