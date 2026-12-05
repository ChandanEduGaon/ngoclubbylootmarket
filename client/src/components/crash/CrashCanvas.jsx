import { useEffect, useRef } from 'react';
import { loadJetSprite, JET_ANCHOR, JET_ANGLE, JET_NOZZLE, JET_WIDTH } from './jetSprite';

/**
 * Sky Jet flight view. Renders from `engine.current` (a mutable ref the page
 * updates on server events) in one requestAnimationFrame loop:
 *   - no React re-renders per frame (canvas + direct DOM text writes);
 *   - rAF pauses in hidden tabs; on return everything is recomputed from the
 *     clock, never replayed;
 *   - `engine.current.onFrame` listeners let the bet panels update their live
 *     cash-out amounts the same way.
 *
 * Motion design (all smooth, time-based, no per-frame randomness):
 *   - launch: flame burst, flash and billowing smoke (~1.2s);
 *   - flight: rocket glides steadily, easing its angle along the curve; parallax clouds give a sense of speed;
 *     a live flame (flickering core + exhaust particles that cool from white-hot to smoke);
 *   - crash: the rocket shoots off-screen with a fading flame.
 */

const ACCENT = '#22c55e';
const CRASH = '#ef4444';
const LAUNCH_MS = 700; // takeoff burst duration (kept subtle)
// Graph framing: the x-axis spans at least MIN_SPAN_MS and keeps HEADROOM
// ahead of the rocket. Until elapsed reaches PINNED_AT_MS the rocket travels
// across the screen; after that it stays put and the view scrolls instead.
const MIN_SPAN_MS = 9000;
const HEADROOM = 1.12;
const PINNED_AT_MS = MIN_SPAN_MS / HEADROOM;
// Background drift direction: 65° below horizontal.
const DRIFT_ANGLE = (65 * Math.PI) / 180;
const DRIFT_X = Math.cos(DRIFT_ANGLE);
const DRIFT_Y = Math.sin(DRIFT_ANGLE);
const FLYAWAY_MS = 700; // rocket leaving the screen after a crash
// Smooth takeoff: the visual flight clock accelerates from 0 instead of starting
// at full speed. t²/(2T) for t < T, then t − T/2 (same speed after T, no kink).
// Visual only: the multiplier on screen always uses the real elapsed time.
const TAKEOFF_EASE_MS = 1400;
const flightClock = (t) => (t < TAKEOFF_EASE_MS ? (t * t) / (2 * TAKEOFF_EASE_MS) : t - TAKEOFF_EASE_MS / 2);


/** Smooth pseudo-noise in ~[0, 1] (low frequencies → calm, organic flicker). */
const noise = (time, seed) =>
  0.5 + 0.26 * Math.sin(time * 0.011 + seed) + 0.15 * Math.sin(time * 0.023 + seed * 2.3) + 0.09 * Math.sin(time * 0.041 + seed * 5.1);

const easeOut = (x) => 1 - (1 - x) ** 3;
const clamp01 = (x) => Math.max(0, Math.min(1, x));

/**
 * Rocket image with its body at (x, y) pointing along `angle`.
 * power ≥ 0 scales the flame (1 = cruising, >1 = launch burst); alpha fades it.
 * A live flame core is drawn at the nozzle (the exhaust particles are drawn by
 * the frame loop).
 * Returns the nozzle position and exhaust direction in screen space.
 */
function drawRocket(ctx, sprite, x, y, angle, scale, time, power, alpha = 1) {
  const w = JET_WIDTH * scale;
  const h = (w * sprite.height) / sprite.width;
  const left = -JET_ANCHOR.x * w;
  const top = -JET_ANCHOR.y * h;
  const nx = (JET_NOZZLE.x - JET_ANCHOR.x) * w;
  const ny = (JET_NOZZLE.y - JET_ANCHOR.y) * h;
  const dir = JET_ANGLE + Math.PI; // exhaust direction in artwork space
  const rot = angle - JET_ANGLE;

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x, y);
  ctx.rotate(rot);

  // Soft engine glow behind everything.
  const glowR = w * (0.22 + 0.1 * power) * (0.92 + 0.16 * noise(time, 9));
  const gx = nx + Math.cos(dir) * glowR * 0.3;
  const gy = ny + Math.sin(dir) * glowR * 0.3;
  const glow = ctx.createRadialGradient(gx, gy, 0, gx, gy, glowR);
  glow.addColorStop(0, `rgba(255,170,80,${0.3 * Math.min(1.6, power)})`);
  glow.addColorStop(1, 'rgba(255,90,30,0)');
  ctx.globalCompositeOperation = 'lighter';
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(gx, gy, glowR, 0, Math.PI * 2);
  ctx.fill();

  ctx.globalCompositeOperation = 'source-over';

  // The jet (drawn in code, no painted flame).
  ctx.drawImage(sprite, left, top, w, h);

  // Live flame core, drawn ON TOP of the jet and rooted in the nozzle's hot
  // centre so it visibly comes out of the engine. Three nested plumes
  // (orange → yellow → white-hot): narrow at the exit (the nozzle's size),
  // swelling a little just after it, then tapering to a flickering tip.
  if (power > 0.01) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.translate(nx, ny);
    ctx.rotate(dir);
    const base = w * 0.021; // ≈ half-height of the nozzle's hot core
    for (const [len, wid, c0, c1, seed] of [
      [0.42, 1.0, 'rgba(255,120,40,0.55)', 'rgba(255,60,20,0)', 2.1],
      [0.28, 0.75, 'rgba(255,210,90,0.8)', 'rgba(255,140,40,0)', 5.3],
      [0.15, 0.5, 'rgba(255,255,235,0.95)', 'rgba(255,230,150,0)', 8.7],
    ]) {
      const L = w * len * power * (0.8 + 0.4 * noise(time * 1.7, seed));
      const W0 = base * wid;                                        // width at the exit
      const W1 = W0 * (1.7 + 0.3 * noise(time * 2.3, seed + 1));    // swell after the exit
      const g = ctx.createLinearGradient(0, 0, L, 0);
      g.addColorStop(0, c0);
      g.addColorStop(1, c1);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(0, -W0);
      ctx.bezierCurveTo(L * 0.15, -W1, L * 0.55, -W1 * 0.8, L, 0);
      ctx.bezierCurveTo(L * 0.55, W1 * 0.8, L * 0.15, W1, 0, W0);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  ctx.restore();

  // nozzle in screen space, for the particle emitter
  const cr = Math.cos(rot);
  const sr = Math.sin(rot);
  return { x: x + nx * cr - ny * sr, y: y + nx * sr + ny * cr, dir: dir + rot, size: w };
}

// ── Exhaust particles ───────────────────────────────────────────────────────
// Soft dot sprites (pre-rendered once) in the flame's colour ramp; particles
// pick the sprite for their age, grow as they cool and fade into smoke.

const FLAME_RAMP = [
  [255, 250, 220], // white-hot
  [255, 214, 110], // yellow
  [255, 140, 50],  // orange
  [220, 70, 40],   // red
  [120, 110, 130], // smoke
];

function buildDots() {
  return FLAME_RAMP.map(([r, g, b]) => {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const x = c.getContext('2d');
    const grad = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, `rgba(${r},${g},${b},1)`);
    grad.addColorStop(0.4, `rgba(${r},${g},${b},0.45)`);
    grad.addColorStop(1, `rgba(${r},${g},${b},0)`);
    x.fillStyle = grad;
    x.fillRect(0, 0, 64, 64);
    return c;
  });
}

// ── Space background ────────────────────────────────────────────────────────
// Static parts (sky, nebulae, two star layers) are rendered once per
// size into offscreen canvases; each frame only blits them with a parallax
// offset.

/** Small seeded PRNG so the sky looks the same on every visit. */
function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let x = Math.imul(s ^ (s >>> 15), 1 | s);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

function makeLayer(w, h, dpr) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * dpr));
  c.height = Math.max(1, Math.round(h * dpr));
  const x = c.getContext('2d');
  x.setTransform(dpr, 0, 0, dpr, 0, 0);
  return [c, x];
}

/**
 * Background sky in the stylised 2D glossy cel-shaded style, kept as a quiet hint
 * (dark, low contrast) so the jet, curve and multiplier stay the focus:
 * a smooth dark gradient, a few four-point sparkles and a vignette.
 */
function buildSky(w, h, dpr) {
  const [c, x] = makeLayer(w, h, dpr);
  // smooth dark sky gradient
  const base = x.createLinearGradient(0, 0, 0, h);
  base.addColorStop(0, '#0e0e22');
  base.addColorStop(0.5, '#18173d');
  base.addColorStop(1, '#322554');
  x.fillStyle = base;
  x.fillRect(0, 0, w, h);

  const R = Math.max(w, h);
  // a few four-point sparkles high up
  const rnd = seeded(7);
  const n = Math.max(5, Math.round((w * h) / 40000));
  for (let i = 0; i < n; i++) {
    const px = rnd() * w;
    const py = rnd() * h * 0.45;
    const r = 1 + rnd() * 1.6;
    x.fillStyle = `rgba(225,215,255,${0.25 + rnd() * 0.25})`;
    x.beginPath();
    x.moveTo(px, py - r * 2.2); x.lineTo(px + r * 0.45, py - r * 0.45); x.lineTo(px + r * 2.2, py);
    x.lineTo(px + r * 0.45, py + r * 0.45); x.lineTo(px, py + r * 2.2); x.lineTo(px - r * 0.45, py + r * 0.45);
    x.lineTo(px - r * 2.2, py); x.lineTo(px - r * 0.45, py - r * 0.45);
    x.closePath(); x.fill();
  }

  // vignette: darker edges, focus in the middle
  const vig = x.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, R * 0.75);
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(0,0,0,0.35)');
  x.fillStyle = vig;
  x.fillRect(0, 0, w, h);
  return c;
}

/**
 * A tileable layer of stylised cel-shaded clouds: long, flat, wind-swept
 * streaks (flattened lobes on a thin flat base), one flat body colour, one
 * hard-edged shadow tone underneath, a soft outline and a thin highlight on
 * the top lobe. `alpha` keeps the layer faint.
 * Each cloud is also drawn wrapped across the edges so the tile has no seams.
 */
function buildClouds(w, h, dpr, count, size, alpha, seed) {
  const [c, x] = makeLayer(w, h, dpr);
  const rnd = seeded(seed);
  const clouds = Array.from({ length: count }, () => {
    const cw = size * (0.75 + rnd() * 0.5);
    const n = 5 + Math.floor(rnd() * 3);
    const puffs = Array.from({ length: n }, (_, i) => {
      const t = i / (n - 1) - 0.5;                        // -0.5 .. 0.5
      const mid = 1 - Math.abs(t) * 1.5;                   // taller lobes near the middle
      const r = cw * (0.09 + 0.07 * Math.max(0, mid)) * (0.85 + rnd() * 0.3);
      return { dx: t * cw * 0.85 + (rnd() - 0.5) * cw * 0.05, dy: -r * 0.3, r };
    });
    return { cx: rnd() * w, cy: rnd() * h, cw, puffs };
  });

  // union of the puffs + a rounded flat base, optionally grown by `g` (outline)
  const shape = (cl, ox, oy, g = 0) => {
    x.beginPath();
    for (const pf of cl.puffs) {
      // flattened lobes (wider than tall) read as wind-swept, not puffy
      x.moveTo(cl.cx + ox + pf.dx + pf.r * 1.3 + g, cl.cy + oy + pf.dy);
      x.ellipse(cl.cx + ox + pf.dx, cl.cy + oy + pf.dy, pf.r * 1.3 + g, pf.r * 0.6 + g, 0, 0, Math.PI * 2);
    }
    const bw = cl.cw * 0.58 + g;
    const bh = cl.cw * 0.045 + g;
    x.moveTo(cl.cx + ox + bw, cl.cy + oy);
    x.ellipse(cl.cx + ox, cl.cy + oy, bw, bh, 0, 0, Math.PI * 2);
  };

  const drawCloud = (cl, ox, oy) => {
    const ol = Math.max(1, cl.cw * 0.018);
    x.fillStyle = 'rgba(20,16,44,0.9)';                    // outline (grown union)
    shape(cl, ox, oy, ol); x.fill();
    x.fillStyle = '#8b86c2';                               // flat body
    shape(cl, ox, oy); x.fill();
    x.save();                                              // hard shadow underneath
    shape(cl, ox, oy); x.clip();
    x.fillStyle = '#625d9a';
    x.fillRect(cl.cx + ox - cl.cw, cl.cy + oy - cl.cw * 0.015, cl.cw * 2, cl.cw);
    x.restore();
    const top = cl.puffs.reduce((m, pf) => (pf.dy - pf.r < m.dy - m.r ? pf : m), cl.puffs[0]);
    x.beginPath();                                         // small highlight on the top puff
    x.ellipse(cl.cx + ox + top.dx - top.r * 0.2, cl.cy + oy + top.dy - top.r * 0.32, top.r * 0.7, top.r * 0.1, 0, 0, Math.PI * 2);
    x.fillStyle = 'rgba(255,255,255,0.55)'; x.fill();
  };

  // draw opaque, then fade the finished layer once, so outlines stay clean edges
  for (const cl of clouds) {
    for (const ox of [-w, 0, w]) {
      for (const oy of [-h, 0, h]) {
        if (Math.abs(cl.cx + ox - w / 2) > w / 2 + cl.cw || Math.abs(cl.cy + oy - h / 2) > h / 2 + cl.cw) continue;
        drawCloud(cl, ox, oy);
      }
    }
  }
  x.globalCompositeOperation = 'destination-in';
  x.fillStyle = `rgba(0,0,0,${alpha})`;
  x.fillRect(0, 0, w, h);
  x.globalCompositeOperation = 'source-over';
  return c;
}

/** Blit a tileable layer with a wrapping offset (covers the view with ≤4 draws). */
function drawTiled(ctx, layer, w, h, ox, oy) {
  const x0 = ((ox % w) + w) % w;
  const y0 = ((oy % h) + h) % h;
  for (const dx of [x0 - w, x0]) {
    for (const dy of [y0 - h, y0]) ctx.drawImage(layer, dx, dy, w, h);
  }
}

// overlayScale (< 1) shrinks the centred multiplier text with the phone/tablet shrinking stage.
export default function CrashCanvas({ engine, overlayScale = 1 }) {
  const wrapRef = useRef(null);
  const canvasRef = useRef(null);
  const bigRef = useRef(null);
  const subRef = useRef(null);
  const barRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    const ctx = canvas.getContext('2d');
    let w = 0;
    let h = 0;
    let raf = 0;
    let lastBig = '';
    let lastSub = '';
    let sprite = null;
    let alive = true;
    loadJetSprite().then((s) => { if (alive) sprite = s; }).catch(() => {});

    // Animation state (local to this view, all time-based).
    let lastPhase = null;
    let phaseAt = 0; // performance.now() when the current phase began on screen
    let rocketAngle = -0.35; // smoothed heading
    let lastTip = null; // last rocket position in flight (for the fly-away)
    let scroll = 0; // background scroll distance
    let speed = 0; // smoothed sense-of-speed factor (0..1)
    let lastT = 0;

    let sky = null;
    let cloudsFar = null;
    const dots = buildDots();
    let particles = []; // { x, y, vx, vy, age, life, size }
    let emitCarry = 0;
    let rebuildTimer = 0;
    let cloudsMid = null;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = wrap.clientWidth;
      h = wrap.clientHeight;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      // Rebuilding the sky + soft clouds is the expensive part. While the size is
      // changing (e.g. the phone stage shrinking on scroll) keep drawing the old
      // layers stretched, and rebuild once the size has settled.
      clearTimeout(rebuildTimer);
      const rebuild = () => {
        if (!w || !h) return;
        sky = buildSky(w, h, dpr);
        const unit = Math.max(w, h);
        cloudsFar = buildClouds(w, h, dpr, Math.max(4, Math.round((w * h) / 50000)), unit * 0.12, 0.22, 11);
        cloudsMid = buildClouds(w, h, dpr, Math.max(3, Math.round((w * h) / 90000)), unit * 0.18, 0.32, 23);
      };
      if (!sky) rebuild();
      else rebuildTimer = setTimeout(rebuild, 150);
    };
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);
    resize();

    const setText = (big, sub, bigColor) => {
      if (big !== lastBig) { bigRef.current.textContent = big; lastBig = big; }
      if (bigColor) bigRef.current.style.color = bigColor;
      if (sub !== lastSub) { subRef.current.textContent = sub; lastSub = sub; }
    };

    // Plot area shared by the curve and the waiting rocket, so takeoff is seamless.
    // The curve starts at the bottom-left corner (0, 0 of the chart).
    // eslint-disable-next-line no-unused-vars
    const plot = (scale) => {
      const padL = 0;
      const padB = 0;
      return { padL, padB, plotW: w - 70, plotH: h - 56 };
    };

    const drawBackground = () => {
      ctx.clearRect(0, 0, w, h);
      if (sky) {
        ctx.drawImage(sky, 0, 0, w, h);
        // Parallax at 65° below horizontal (down-left), opposite to the rocket's
        // steep climb: far clouds drift slowly, near clouds faster.
        drawTiled(ctx, cloudsFar, w, h, -scroll * 0.17 * DRIFT_X, scroll * 0.17 * DRIFT_Y);
        drawTiled(ctx, cloudsMid, w, h, -scroll * 0.51 * DRIFT_X, scroll * 0.51 * DRIFT_Y);
      }
      // Engine-lit glow that strengthens with speed.
      const g = ctx.createRadialGradient(w * 0.55, h * 0.5, 10, w * 0.55, h * 0.5, Math.max(w, h) * 0.75);
      g.addColorStop(0, `rgba(34,197,94,${0.04 + 0.06 * speed})`);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);

    };

    // Stylised J-curve from takeoff to `elapsed` (display only — the real
    // multiplier is the number on screen). Until PINNED_AT_MS the tip travels
    // along the J; after that the J is fully drawn and the rocket holds at its
    // tip while the background scrolls. Returns the tip position and heading.
    // eslint-disable-next-line no-unused-vars
    const drawCurve = (elapsed, rate, color, scale) => {
      const { padL, padB, plotW, plotH } = plot(scale);
      const xMax = plotW / HEADROOM; // where the rocket cruises
      const yMax = plotH * 0.9;
      const p = Math.min(1, elapsed / PINNED_AT_MS); // progress along the J
      const J = 2.6; // bend: higher = flatter start, steeper end
      const N = 60;
      const pts = [];
      for (let i = 0; i <= N; i++) {
        const q = (p * i) / N;
        pts.push([padL + q * xMax, h - padB - q ** J * yMax]);
      }
      const fill = ctx.createLinearGradient(0, pts[N][1], 0, h - padB);
      // Glow under the curve: strong under the line, fading but still visible to the bottom.
      fill.addColorStop(0, color === CRASH ? 'rgba(239,68,68,0.45)' : 'rgba(34,197,94,0.45)');
      fill.addColorStop(0.5, color === CRASH ? 'rgba(239,68,68,0.2)' : 'rgba(34,197,94,0.2)');
      fill.addColorStop(1, color === CRASH ? 'rgba(239,68,68,0.06)' : 'rgba(34,197,94,0.06)');
      ctx.beginPath();
      ctx.moveTo(pts[0][0], h - padB);
      for (const [x, y] of pts) ctx.lineTo(x, y);
      ctx.lineTo(pts[N][0], h - padB);
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (const [x, y] of pts) ctx.lineTo(x, y);
      ctx.strokeStyle = color;
      ctx.lineWidth = 2.5;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.shadowColor = color;
      ctx.shadowBlur = 8;
      ctx.stroke();
      ctx.shadowBlur = 0;
      const [ex, ey] = pts[N];
      const [bx, by] = pts[N - 3];
      return { ex, ey, angle: Math.atan2(ey - by, ex - bx) };
    };

    // Launch smoke: deterministic puffs that grow and fade (no particle state).
    const drawLaunchSmoke = (x, y, t, scale) => {
      const k = clamp01(t / 1400);
      if (k >= 1) return;
      ctx.save();
      for (let i = 0; i < 9; i++) {
        const a = Math.PI * (0.55 + (i / 8) * 0.9); // fan out to the left/back
        const dist = easeOut(k) * (22 + 10 * (i % 3)) * scale;
        const r = (8 + 12 * easeOut(k) + (i % 4) * 2) * scale;
        const px = x + Math.cos(a) * dist;
        const py = y + Math.sin(a) * dist * 0.45 + 6 * scale;
        const g = ctx.createRadialGradient(px, py, 0, px, py, r);
        const alpha = 0.14 * (1 - k);
        g.addColorStop(0, `rgba(220,226,230,${alpha})`);
        g.addColorStop(1, 'rgba(200,210,215,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(px, py, r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    };

    // Move, age and draw the exhaust. `drift` pushes particles with the
    // background flow while cruising, so the trail streams away behind the jet.
    const drawExhaust = (dt, driftX, driftY) => {
      if (!particles.length) return;
      const k = dt / 16;
      const alive = [];
      for (const pt of particles) {
        pt.age += dt;
        if (pt.age >= pt.life) continue;
        pt.vx *= 0.96 ** k;
        pt.vy = pt.vy * 0.96 ** k - 0.012 * k; // hot gas rises a little
        pt.x += (pt.vx + driftX) * k;
        pt.y += (pt.vy + driftY) * k;
        alive.push(pt);
      }
      particles = alive;
      ctx.save();
      for (const pt of particles) {
        const t = pt.age / pt.life;                       // 0 → 1
        const stage = Math.min(FLAME_RAMP.length - 1, Math.floor(t * (FLAME_RAMP.length + 0.6)));
        const smoke = stage === FLAME_RAMP.length - 1;
        const r = pt.size * (0.6 + t * (smoke ? 2.4 : 1.4));
        ctx.globalCompositeOperation = smoke ? 'source-over' : 'lighter';
        ctx.globalAlpha = smoke ? 0.18 * (1 - t) : 0.75 * (1 - t * 0.85);
        ctx.drawImage(dots[stage], pt.x - r, pt.y - r, r * 2, r * 2);
      }
      ctx.restore();
    };
    const emitExhaust = (nozzle, power, dt) => {
      if (!nozzle || power <= 0.02) return;
      emitCarry += (dt / 16) * (1.2 + 2.6 * power);
      const base = nozzle.size * 0.03;
      // spawn just inside the nozzle (hidden by the jet, which is drawn on top),
      // so the flame emerges right at the exit with no gap
      const inset = nozzle.size * 0.012;
      while (emitCarry >= 1 && particles.length < 260) {
        emitCarry -= 1;
        const a = nozzle.dir + (Math.random() - 0.5) * 0.35;
        const v = (1.6 + Math.random() * 1.8) * (0.6 + 0.5 * power);
        particles.push({
          x: nozzle.x - Math.cos(nozzle.dir) * inset,
          y: nozzle.y - Math.sin(nozzle.dir) * inset,
          vx: Math.cos(a) * v,
          vy: Math.sin(a) * v,
          age: 0,
          life: 260 + Math.random() * 380 * Math.min(1.4, power),
          size: base * (0.9 + Math.random() * 0.8),
        });
      }
      if (emitCarry > 3) emitCarry = 3;
    };

    const frame = () => {
      raf = requestAnimationFrame(frame);
      const e = engine.current;
      if (!w || !h) return;
      const now = performance.now();
      const dt = lastT ? Math.min(50, now - lastT) : 16;
      lastT = now;
      const serverNow = Date.now() + (e.offset || 0);
      const scale = Math.max(0.6, Math.min(1.45, w / 580));
      const { padL, padB } = plot(scale);

      if (e.phase !== lastPhase) {
        lastPhase = e.phase;
        phaseAt = now;
      }
      const sincePhase = now - phaseAt;

      // Sense of speed: eases in while flying, eases out otherwise.
      let targetSpeed = 0;
      let m = 1;
      if (e.phase === 'running') {
        const elapsed = Math.max(0, serverNow - e.startedAt);
        m = Math.exp(e.rate * elapsed);
        // Background stays still while the rocket is still crossing the screen;
        // it starts flowing only once the rocket has reached its cruise spot.
        targetSpeed = flightClock(elapsed) >= PINNED_AT_MS ? Math.min(1, 0.35 + Math.log(m) * 0.35) : 0;
      }
      speed += (targetSpeed - speed) * Math.min(1, dt / 350);
      const ds = dt * (0.05 + 0.5 * speed) * speed;
      scroll += ds;
      // exhaust drift with the background flow (same direction as the near clouds)
      const flowX = -(ds / (dt || 16)) * 16 * 0.8 * DRIFT_X;
      const flowY = (ds / (dt || 16)) * 16 * 0.8 * DRIFT_Y;

      // Launch burst factor (1 → 0 over LAUNCH_MS).
      const burst = e.phase === 'running' ? 1 - easeOut(clamp01(sincePhase / LAUNCH_MS)) : 0;

      ctx.save();

      drawBackground();

      if (e.phase === 'running') {
        const elapsed = Math.max(0, serverNow - e.startedAt);
        const flightT = flightClock(elapsed); // eased for a smooth takeoff
        const { ex, ey, angle } = drawCurve(flightT, e.rate, ACCENT, scale);

        // Ease the heading along the climb. Never flatter than the pad pose (-0.35),
        // so the nose doesn't dip at takeoff before lifting.
        const target = Math.min(-0.35, angle);
        rocketAngle += (target - rocketAngle) * Math.min(1, dt / 350); // gentle nose changes
        // Once airborne, drift gently up and down (two slow waves, fading in over ~1.2s).
        const floatAmp = 3.5 * scale * clamp01(flightT / 1200);
        const float = (Math.sin(now / 650) + 0.4 * Math.sin(now / 1700 + 1.3)) * floatAmp;
        const rx = ex;
        const ry = ey + float;
        lastTip = { x: rx, y: ry, angle: rocketAngle };

        drawLaunchSmoke(padL, h - padB, sincePhase, scale);
        if (burst > 0.01) {
          // Launch flash at the pad.
          const fr = 80 * scale * (0.6 + burst);
          const fg = ctx.createRadialGradient(padL, h - padB, 0, padL, h - padB, fr);
          fg.addColorStop(0, `rgba(217,249,157,${0.15 * burst})`);
          fg.addColorStop(1, 'rgba(34,197,94,0)');
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          ctx.fillStyle = fg;
          ctx.fillRect(0, 0, w, h);
          ctx.restore();
        }
        drawExhaust(dt, flowX, flowY);
        if (sprite) emitExhaust(drawRocket(ctx, sprite, rx, ry, rocketAngle, scale, now, 1 + 0.4 * burst), 1 + 0.4 * burst, dt);

        const shown = Math.floor(m * 100) / 100;
        setText(`${shown.toFixed(2)}x`, '', '#ffffff');
        barRef.current.style.opacity = '0';
        e.onFrame?.forEach((fn) => fn(shown));
      } else if (e.phase === 'crashed') {
        // No curve after the crash: just the rocket flying away + the result.
        // Fly away: accelerate off-screen along the last heading, flame fading.
        drawExhaust(dt, 0, 0);
        if (sprite && lastTip && sincePhase < FLYAWAY_MS) {
          const k = sincePhase / FLYAWAY_MS;
          const d = (k * k) * (w * 0.9);
          const nz = drawRocket(
            ctx, sprite,
            lastTip.x + Math.cos(lastTip.angle) * d,
            lastTip.y + Math.sin(lastTip.angle) * d,
            lastTip.angle, scale, now, 1.4 * (1 - k), 1 - k * k,
          );
          emitExhaust(nz, 1.4 * (1 - k), dt);
        }
        setText(`${(e.crashPoint ?? 1).toFixed(2)}x`, 'FLEW AWAY!', CRASH);
        barRef.current.style.opacity = '0';
      } else {
        // Waiting on the pad (exactly where the curve starts): idle flame + gentle bob.
        lastTip = null;
        rocketAngle = -0.35;
        // bob only at/below the start line, so takeoff never starts with a drop
        const bob = (1 + Math.sin(now / 520)) * 1.25;
        drawExhaust(dt, 0, 0);
        if (sprite) emitExhaust(drawRocket(ctx, sprite, padL, h - padB + bob, -0.35 + 0.015 * Math.sin(now / 700), scale, now, 0.45), 0.45, dt);
        if (e.phase === 'betting') {
          const left = Math.max(0, (e.bettingEndsAt || 0) - serverNow);
          setText(`${(left / 1000).toFixed(1)}s`, 'Taking off in', '#ffffff');
          barRef.current.style.opacity = '1';
          barRef.current.firstChild.style.transform = `scaleX(${e.bettingMs ? left / e.bettingMs : 0})`;
        } else {
          setText('', 'Connecting…', '#ffffff');
          barRef.current.style.opacity = '0';
        }
      }

      ctx.restore();
    };
    raf = requestAnimationFrame(frame);

    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      clearTimeout(rebuildTimer);
      ro.disconnect();
    };
  }, [engine]);

  return (
    <div ref={wrapRef} className="relative h-full w-full overflow-hidden">
      <canvas ref={canvasRef} className="absolute inset-0" aria-hidden="true" />
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center" style={overlayScale < 1 ? { transform: `scale(${overlayScale})` } : undefined}>
        <p ref={subRef} className="mb-1 text-sm font-semibold uppercase tracking-[0.18em] text-gray-300 sm:text-base" />
        <p
          ref={bigRef}
          aria-live="off"
          className="font-['Oswald',sans-serif] text-5xl font-bold tabular-nums text-white drop-shadow-[0_4px_20px_rgba(0,0,0,0.5)] sm:text-7xl lg:text-8xl"
        />
        <div ref={barRef} className="mt-4 h-1.5 w-48 overflow-hidden rounded-full bg-white/10 transition-opacity">
          <div className="h-full w-full origin-left rounded-full bg-accent" />
        </div>
      </div>
    </div>
  );
}
