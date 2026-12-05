import * as THREE from 'three';
import { SYMBOL_KEYS } from './engine/slotRules.js';

/**
 * Procedurally painted reel symbols on a 4×3 atlas (256 px cells), plus a vertically
 * motion-blurred copy used while the reels spin at speed.
 */
export const CELL = 256;
export const COLS = 4;
export const ROWS_ATLAS = 3;
export const ATLAS_W = CELL * COLS;
export const ATLAS_H = CELL * ROWS_ATLAS;

export const cellOf = (sym) => {
  const i = SYMBOL_KEYS.indexOf(sym);
  return { col: i % COLS, row: Math.floor(i / COLS) };
};

function hexToRgb(h) {
  const n = parseInt(h.slice(1), 16);
  return [n >> 16, (n >> 8) & 255, n & 255];
}
function mix(h, t, to = '#ffffff') {
  const a = hexToRgb(h);
  const b = hexToRgb(to);
  return `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * t)).join(',')})`;
}

function goldGradient(ctx, y0, y1) {
  const g = ctx.createLinearGradient(0, y0, 0, y1);
  g.addColorStop(0, '#fff3c4');
  g.addColorStop(0.35, '#f1cf7a');
  g.addColorStop(0.6, '#c4902f');
  g.addColorStop(1, '#7d5718');
  return g;
}

const HALO = {
  W: '#2dd48a', S: '#ffc94a', 7: '#ff3b3b', D: '#bfe9ff', E: '#21d07a', R: '#ff2c4b',
  B: '#ffcc55', A: '#ff5a5a', K: '#5aa0ff', Q: '#c77dff', J: '#2fd3bd',
};

/** Midnight lacquer reel strip with a soft coloured halo behind the symbol. */
function background(ctx, sym) {
  const g = ctx.createLinearGradient(0, 0, 0, CELL);
  g.addColorStop(0, '#0a1612');
  g.addColorStop(0.5, '#10241d');
  g.addColorStop(1, '#0a1612');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, CELL, CELL);
  const h = HALO[sym] || '#ffffff';
  const r = ctx.createRadialGradient(128, 128, 8, 128, 128, 128);
  r.addColorStop(0, h + '66');
  r.addColorStop(0.45, h + '22');
  r.addColorStop(1, h + '00');
  ctx.fillStyle = r;
  ctx.fillRect(0, 0, CELL, CELL);
  // fine gold separators between symbols
  ctx.fillStyle = 'rgba(214,178,104,0.55)';
  ctx.fillRect(0, 0, CELL, 2);
  ctx.fillRect(0, CELL - 2, CELL, 2);
  ctx.fillStyle = 'rgba(0,0,0,0.5)';
  ctx.fillRect(0, 2, CELL, 2);
}

function softShadow(ctx, blur = 14, y = 6) {
  ctx.shadowColor = 'rgba(0,0,0,0.7)';
  ctx.shadowBlur = blur;
  ctx.shadowOffsetY = y;
}
function noShadow(ctx) {
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
}

function sparkle(ctx, x, y, r) {
  ctx.save();
  ctx.fillStyle = 'rgba(255,255,255,0.95)';
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    const rr = i % 2 ? r * 0.18 : r;
    ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/** Brilliant-cut gem seen from above: girdle octagon, table, star & kite facets. */
function gem(ctx, base, { light = 0.55, dark = 0.45, size = 92 } = {}) {
  const cx = 128;
  const cy = 132;
  const R = size;
  const r = R * 0.5;
  const pts = (rad, rot = Math.PI / 8) => Array.from({ length: 8 }, (_, i) => [cx + Math.cos(rot + (i * Math.PI) / 4) * rad, cy + Math.sin(rot + (i * Math.PI) / 4) * rad]);
  const outer = pts(R);
  const inner = pts(r);
  softShadow(ctx, 18, 8);
  ctx.fillStyle = mix(base, 0, '#000');
  ctx.beginPath();
  outer.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
  ctx.fill();
  noShadow(ctx);
  // facets between girdle and table, shaded by direction to a top-left light
  for (let i = 0; i < 8; i++) {
    const a = outer[i];
    const b = outer[(i + 1) % 8];
    const c = inner[(i + 1) % 8];
    const d = inner[i];
    const ang = Math.PI / 8 + (i + 0.5) * (Math.PI / 4);
    const lit = 0.5 + 0.5 * Math.cos(ang - (-Math.PI * 0.75));
    ctx.fillStyle = lit > 0.5 ? mix(base, (lit - 0.5) * light * 2) : mix(base, (0.5 - lit) * dark * 2, '#000000');
    ctx.beginPath();
    ctx.moveTo(...a);
    ctx.lineTo(...b);
    ctx.lineTo(...c);
    ctx.lineTo(...d);
    ctx.closePath();
    ctx.fill();
    // kite split
    ctx.fillStyle = lit > 0.5 ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.12)';
    ctx.beginPath();
    ctx.moveTo(...a);
    ctx.lineTo(...b);
    ctx.lineTo((c[0] + d[0]) / 2, (c[1] + d[1]) / 2);
    ctx.closePath();
    ctx.fill();
  }
  // table
  const tg = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
  tg.addColorStop(0, mix(base, 0.55));
  tg.addColorStop(0.5, mix(base, 0.15));
  tg.addColorStop(1, mix(base, 0.25, '#000'));
  ctx.fillStyle = tg;
  ctx.beginPath();
  inner.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
  ctx.fill();
  // star facets inside the table
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 1.5;
  inner.forEach(([x, y], i) => {
    const [x2, y2] = inner[(i + 3) % 8];
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  });
  // rim
  ctx.strokeStyle = mix(base, 0.6);
  ctx.lineWidth = 3;
  ctx.beginPath();
  outer.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
  ctx.stroke();
  sparkle(ctx, cx - r * 0.55, cy - r * 0.6, 26);
  sparkle(ctx, cx + R * 0.62, cy + R * 0.2, 14);
}

function bigText(ctx, text, fill, { size = 190, font = 'Cinzel, Georgia, serif', weight = 700, y = 140, stroke = '#6b4512', italic = false } = {}) {
  ctx.font = `${italic ? 'italic ' : ''}${weight} ${size}px ${font}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  softShadow(ctx, 12, 7);
  ctx.lineJoin = 'round';
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 16;
  ctx.strokeText(text, 128, y);
  noShadow(ctx);
  ctx.strokeStyle = goldGradient(ctx, y - size / 2, y + size / 2);
  ctx.lineWidth = 9;
  ctx.strokeText(text, 128, y);
  ctx.fillStyle = fill;
  ctx.fillText(text, 128, y);
  // gloss
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, CELL, y - size * 0.05);
  ctx.clip();
  ctx.fillStyle = 'rgba(255,255,255,0.22)';
  ctx.fillText(text, 128, y);
  ctx.restore();
}

function royal(ctx, letter, color) {
  const g = ctx.createLinearGradient(0, 50, 0, 220);
  g.addColorStop(0, mix(color, 0.35));
  g.addColorStop(0.55, color);
  g.addColorStop(1, mix(color, 0.45, '#000'));
  bigText(ctx, letter, g, { size: 170, y: 136 });
}

function seven(ctx) {
  const g = ctx.createLinearGradient(0, 40, 0, 230);
  g.addColorStop(0, '#ff6b6b');
  g.addColorStop(0.5, '#d90f1c');
  g.addColorStop(1, '#6e050b');
  bigText(ctx, '7', g, { size: 230, y: 140, font: 'Georgia, "Times New Roman", serif', weight: 900, italic: true, stroke: '#4a0d06' });
  sparkle(ctx, 178, 62, 20);
}

function bell(ctx) {
  softShadow(ctx, 16, 8);
  ctx.fillStyle = goldGradient(ctx, 40, 210);
  ctx.beginPath();
  ctx.moveTo(128, 38);
  ctx.bezierCurveTo(70, 40, 74, 120, 64, 160);
  ctx.bezierCurveTo(58, 182, 36, 186, 36, 196);
  ctx.lineTo(220, 196);
  ctx.bezierCurveTo(220, 186, 198, 182, 192, 160);
  ctx.bezierCurveTo(182, 120, 186, 40, 128, 38);
  ctx.closePath();
  ctx.fill();
  noShadow(ctx);
  ctx.strokeStyle = '#7d5718';
  ctx.lineWidth = 4;
  ctx.stroke();
  // lip band
  ctx.fillStyle = '#a8761f';
  ctx.fillRect(42, 186, 172, 12);
  // clapper
  ctx.fillStyle = goldGradient(ctx, 196, 228);
  ctx.beginPath();
  ctx.arc(128, 212, 16, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#7d5718';
  ctx.stroke();
  // crown loop
  ctx.lineWidth = 8;
  ctx.strokeStyle = goldGradient(ctx, 18, 44);
  ctx.beginPath();
  ctx.arc(128, 34, 13, Math.PI, 0);
  ctx.stroke();
  // highlight
  ctx.fillStyle = 'rgba(255,255,255,0.45)';
  ctx.beginPath();
  ctx.ellipse(98, 104, 10, 42, 0.18, 0, Math.PI * 2);
  ctx.fill();
  sparkle(ctx, 96, 70, 18);
}

function ribbon(ctx, text, y, colorA, colorB, ink) {
  softShadow(ctx, 10, 5);
  const g = ctx.createLinearGradient(0, y - 24, 0, y + 24);
  g.addColorStop(0, colorA);
  g.addColorStop(1, colorB);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(18, y - 22);
  ctx.lineTo(238, y - 22);
  ctx.lineTo(224, y);
  ctx.lineTo(238, y + 22);
  ctx.lineTo(18, y + 22);
  ctx.lineTo(32, y);
  ctx.closePath();
  ctx.fill();
  noShadow(ctx);
  ctx.strokeStyle = '#6b4512';
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.fillStyle = ink;
  ctx.font = '700 38px Cinzel, Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 128, y + 2);
}

function wild(ctx) {
  softShadow(ctx, 18, 8);
  ctx.fillStyle = goldGradient(ctx, 18, 210);
  ctx.beginPath();
  ctx.arc(128, 112, 92, 0, Math.PI * 2);
  ctx.fill();
  noShadow(ctx);
  const g = ctx.createRadialGradient(108, 90, 10, 128, 112, 80);
  g.addColorStop(0, '#2fa36e');
  g.addColorStop(1, '#063d27');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(128, 112, 78, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(241,207,122,0.8)';
  ctx.setLineDash([7, 5]);
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(128, 112, 64, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = goldGradient(ctx, 50, 175);
  ctx.beginPath();
  ctx.moveTo(128, 50);
  ctx.lineTo(150, 112);
  ctx.lineTo(128, 174);
  ctx.lineTo(106, 112);
  ctx.closePath();
  ctx.fill();
  sparkle(ctx, 96, 76, 18);
  ribbon(ctx, 'WILD', 206, '#f6dc94', '#b9862c', '#3a2408');
}

function scatter(ctx) {
  softShadow(ctx, 18, 8);
  const g = ctx.createRadialGradient(100, 80, 10, 128, 112, 100);
  g.addColorStop(0, '#fff2c0');
  g.addColorStop(0.5, '#e2b24e');
  g.addColorStop(1, '#8a5d17');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(128, 110, 92, 0, Math.PI * 2);
  ctx.fill();
  noShadow(ctx);
  // reeded edge
  ctx.strokeStyle = 'rgba(110,70,15,0.7)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 72; i++) {
    const a = (i / 72) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(128 + Math.cos(a) * 84, 110 + Math.sin(a) * 84);
    ctx.lineTo(128 + Math.cos(a) * 92, 110 + Math.sin(a) * 92);
    ctx.stroke();
  }
  ctx.strokeStyle = '#8a5d17';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(128, 110, 72, 0, Math.PI * 2);
  ctx.stroke();
  // star
  ctx.fillStyle = '#9b1b23';
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 ? 26 : 58;
    ctx.lineTo(128 + Math.cos(a) * rr, 108 + Math.sin(a) * rr);
  }
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#fff0bd';
  ctx.lineWidth = 3;
  ctx.stroke();
  sparkle(ctx, 84, 62, 20);
  ribbon(ctx, 'BONUS', 206, '#c6303a', '#6e0c12', '#fff0c8');
}

const PAINTERS = {
  W: wild,
  S: scatter,
  7: seven,
  D: (ctx) => gem(ctx, '#bfe6ff', { light: 0.85, dark: 0.35, size: 94 }),
  E: (ctx) => gem(ctx, '#0f9b5c', { size: 90 }),
  R: (ctx) => gem(ctx, '#c4122a', { size: 86 }),
  B: bell,
  A: (ctx) => royal(ctx, 'A', '#b3192b'),
  K: (ctx) => royal(ctx, 'K', '#1f5bb3'),
  Q: (ctx) => royal(ctx, 'Q', '#7b2fa8'),
  J: (ctx) => royal(ctx, 'J', '#127a6c'),
};

function paintAtlas(ctx) {
  ctx.clearRect(0, 0, ATLAS_W, ATLAS_H);
  for (const sym of SYMBOL_KEYS) {
    const { col, row } = cellOf(sym);
    ctx.save();
    ctx.translate(col * CELL, row * CELL);
    ctx.beginPath();
    ctx.rect(0, 0, CELL, CELL);
    ctx.clip();
    background(ctx, sym);
    PAINTERS[sym](ctx);
    ctx.restore();
  }
}

function blurAtlas(src, dst) {
  const ctx = dst.getContext('2d');
  ctx.clearRect(0, 0, ATLAS_W, ATLAS_H);
  const taps = 14;
  const spread = 70;
  for (let c = 0; c < COLS; c++) {
    for (let r = 0; r < ROWS_ATLAS; r++) {
      const x = c * CELL;
      const y = r * CELL;
      ctx.save();
      ctx.beginPath();
      ctx.rect(x, y, CELL, CELL);
      ctx.clip();
      ctx.globalAlpha = 1;
      ctx.drawImage(src, x, y, CELL, CELL, x, y, CELL, CELL);
      for (let k = 0; k < taps; k++) {
        const off = ((k / (taps - 1)) * 2 - 1) * spread;
        ctx.globalAlpha = 0.16;
        // wrap within the cell so the strip stays continuous
        ctx.drawImage(src, x, y, CELL, CELL, x, y + off, CELL, CELL);
        ctx.drawImage(src, x, y, CELL, CELL, x, y + off - Math.sign(off) * CELL, CELL, CELL);
      }
      ctx.restore();
    }
  }
}

export function createAtlases() {
  const sharpCanvas = document.createElement('canvas');
  sharpCanvas.width = ATLAS_W;
  sharpCanvas.height = ATLAS_H;
  const blurCanvas = document.createElement('canvas');
  blurCanvas.width = ATLAS_W;
  blurCanvas.height = ATLAS_H;
  const ctx = sharpCanvas.getContext('2d');
  paintAtlas(ctx);
  blurAtlas(sharpCanvas, blurCanvas);
  const make = (c) => {
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    t.generateMipmaps = true;
    return t;
  };
  const sharp = make(sharpCanvas);
  const blur = make(blurCanvas);
  document.fonts?.load?.('700 64px Cinzel').then(() => {
    paintAtlas(ctx);
    blurAtlas(sharpCanvas, blurCanvas);
    sharp.needsUpdate = true;
    blur.needsUpdate = true;
  }).catch(() => {});
  return { sharp, blur, sharpCanvas };
}

/** Standalone canvas of one symbol (for the HTML paytable). */
export function symbolDataURL(canvas, sym, size = 96) {
  const { col, row } = cellOf(sym);
  const c = document.createElement('canvas');
  c.width = c.height = size;
  c.getContext('2d').drawImage(canvas, col * CELL, row * CELL, CELL, CELL, 0, 0, size, size);
  return c.toDataURL('image/png');
}

/** Sharp atlas canvas only (for HTML views such as the paytable). */
export function createSymbolCanvas() {
  const c = document.createElement('canvas');
  c.width = ATLAS_W;
  c.height = ATLAS_H;
  paintAtlas(c.getContext('2d'));
  return c;
}
