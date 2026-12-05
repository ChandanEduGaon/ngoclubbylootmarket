import * as THREE from 'three';
import { SEQUENCE, SYMBOLS, SEG_ANGLE, SEGMENTS } from './engine/wheelLayout.js';

export const FACE_RADIUS = 1.4;
export const HUB_RADIUS = 0.3;

function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  const c = (v) => Math.max(0, Math.min(255, Math.round(v + 255 * amt)));
  return `rgb(${c(n >> 16)}, ${c((n >> 8) & 255)}, ${c(n & 255)})`;
}

/** NGO house mark (muted, monochrome): a fine ring with the brand name inside. */
export function drawEmblem(ctx, x, y, r, color = '#d5dde3', rot = 0) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = r * 0.08;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `900 ${Math.round(r * 0.62)}px system-ui, "Segoe UI", Arial, sans-serif`;
  ctx.fillText('NGO', 0, r * 0.04);
  ctx.restore();
}

function drawFace(ctx, size) {
  const S = size / 2 / FACE_RADIUS;
  const c = size / 2;
  ctx.clearRect(0, 0, size, size);
  ctx.fillStyle = '#120b07';
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < SEGMENTS; i++) {
    const sym = SYMBOLS[SEQUENCE[i]];
    const a = Math.PI / 2 + i * SEG_ANGLE; // local angle (CCW, from +x)
    const t0 = -a - SEG_ANGLE / 2; // canvas angles (y down)
    const t1 = -a + SEG_ANGLE / 2;

    const g = ctx.createRadialGradient(c, c, HUB_RADIUS * S, c, c, FACE_RADIUS * S);
    g.addColorStop(0, shade(sym.dark, -0.04));
    g.addColorStop(0.55, sym.color);
    g.addColorStop(0.86, shade(sym.color, 0.06));
    g.addColorStop(1, sym.dark);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(c, c, FACE_RADIUS * S, t0 - 0.002, t1 + 0.002);
    ctx.arc(c, c, HUB_RADIUS * S, t1 + 0.002, t0 - 0.002, true);
    ctx.closePath();
    ctx.fill();

    // label, upright when the segment is under the pointer at 12 o'clock
    const rot = Math.PI / 2 - a;
    const at = (r) => [c + Math.cos(a) * r * S, c - Math.sin(a) * r * S];
    ctx.fillStyle = sym.ink;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = 'rgba(0,0,0,0.35)';
    ctx.shadowBlur = 3;
    if (sym.key === 'joker') {
      const letters = 'JOKER';
      ctx.font = `700 ${Math.round(0.085 * S)}px Cinzel, Georgia, serif`;
      letters.split('').forEach((ch, k) => {
        const [x, y] = at(1.25 - k * 0.095);
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(rot);
        ctx.fillText(ch, 0, 0);
        ctx.restore();
      });
      const [sx, sy] = at(0.7);
      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(rot);
      ctx.font = `${Math.round(0.13 * S)}px serif`;
      ctx.fillText('★', 0, 0);
      ctx.restore();
    } else if (sym.key === 'logo') {
      const [x, y] = at(1.16);
      drawEmblem(ctx, x, y, 0.062 * S, sym.ink, rot);
      const [x2, y2] = at(0.78);
      drawEmblem(ctx, x2, y2, 0.04 * S, shade(sym.ink, 0.15), rot);
    } else {
      const [x, y] = at(1.17);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rot);
      const big = sym.label.length > 1;
      ctx.font = `700 ${Math.round((big ? 0.115 : 0.15) * S)}px Cinzel, Georgia, serif`;
      ctx.fillText(sym.label, 0, 0);
      ctx.restore();
      // small pip toward the hub
      const [px, py] = at(0.82);
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(rot + Math.PI / 4);
      ctx.globalAlpha = 0.55;
      const d = 0.018 * S;
      ctx.fillRect(-d, -d, d * 2, d * 2);
      ctx.restore();
    }
    ctx.shadowBlur = 0;
  }

  // gold separators and rings
  ctx.strokeStyle = '#d9b56c';
  ctx.lineWidth = 4;
  for (let i = 0; i < SEGMENTS; i++) {
    const a = Math.PI / 2 + (i + 0.5) * SEG_ANGLE;
    ctx.beginPath();
    ctx.moveTo(c + Math.cos(a) * HUB_RADIUS * S, c - Math.sin(a) * HUB_RADIUS * S);
    ctx.lineTo(c + Math.cos(a) * FACE_RADIUS * S, c - Math.sin(a) * FACE_RADIUS * S);
    ctx.stroke();
  }
  for (const [r, w] of [
    [0.96, 3],
    [FACE_RADIUS - 0.012, 6],
  ]) {
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.arc(c, c, r * S, 0, Math.PI * 2);
    ctx.stroke();
  }
}

export function createFaceTexture(size = 2048) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  drawFace(ctx, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  document.fonts?.load?.('700 64px Cinzel').then(() => {
    drawFace(ctx, size);
    tex.needsUpdate = true;
  }).catch(() => {});
  return tex;
}

export function createHubTexture(size = 512) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const c = size / 2;
  const g = ctx.createRadialGradient(c * 0.8, c * 0.7, 0, c, c, c);
  g.addColorStop(0, '#f7e3ae');
  g.addColorStop(0.5, '#cfa253');
  g.addColorStop(1, '#7a561e');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = '#0d2633';
  ctx.beginPath();
  ctx.arc(c, c, c * 0.8, 0, Math.PI * 2);
  ctx.fill();
  drawEmblem(ctx, c, c, c * 0.62, '#9aa8b3');
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
