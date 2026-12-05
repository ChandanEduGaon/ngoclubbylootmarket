import { useEffect, useRef, useState } from 'react';
import { FiZoomIn, FiZoomOut, FiChevronsRight } from '../../icons/fi';

// Options Trade live price chart ("advanced view"), drawn on one <canvas> every animation frame.
// The page owns the data: `feed` is a ref to { ticks: [{ seq, t, p }], offset, recvAt, prevP }
// filled from the server's socket ticks (single source of truth). This component only draws it.
//
// Features: candles / line / area, candle interval 1s · 5s · 15s, crosshair with price + time
// (OHLC readout on candles), last-price line + axis tag, open trades (entry line from entry to
// expiry, direction marker, live countdown, expiry line), recently settled trades (result tag),
// zoom (wheel / buttons), drag to pan, "Live" to snap back, HiDPI, ResizeObserver-free (reads size
// each frame), pauses with the tab.

const UP = '#34d399';
const DOWN = '#f87171';
const LINE = '#22c55e';
const GRID = 'rgba(255,255,255,0.05)';
const AXIS_TEXT = '#94a3b8';
const FONT = '500 11px Rubik, system-ui, sans-serif';
const FONT_BOLD = '700 11px Rubik, system-ui, sans-serif';
const AXIS_W = 66;   // right price axis
const TIME_H = 20;   // bottom time axis
const RIGHT_PAD = 0.24; // share of the plot kept free on the right (future: expiries)
const SPAN_MIN = 10_000;
const SPAN_MAX = 10 * 60_000;
const SETTLED_SHOW_MS = 4000;

const MODES = [
  { id: 'candle', label: 'Candles' },
  { id: 'line', label: 'Line' },
  { id: 'area', label: 'Area' },
];
const INTERVALS = [1000, 5000, 15000];

const pad2 = (n) => String(n).padStart(2, '0');
const hms = (t) => { const d = new Date(t); return `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`; };
const niceStep = (raw) => {
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  const f = raw / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p;
};
const TIME_STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600].map((s) => s * 1000);
const decimalsFor = (step) => Math.min(4, Math.max(2, -Math.floor(Math.log10(step)) + 1));

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function tag(ctx, x, y, text, bg, fg = '#04121b', align = 'left') {
  ctx.font = FONT_BOLD;
  const w = ctx.measureText(text).width + 10;
  const bx = align === 'right' ? x - w : align === 'center' ? x - w / 2 : x;
  roundRect(ctx, bx, y - 9, w, 18, 4);
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.fillStyle = fg;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.fillText(text, bx + w / 2, y + 0.5);
  return w;
}

/**
 * props:
 *   feed      ref to the live tick store (see above)
 *   trades    open trades [{ id, direction, entryPrice, entryAt, expiryAt, amount }]
 *   settled   recently settled trades [{ id, direction, entryPrice, exitPrice, expiryAt, status, settledAt }]
 *   compact   the stage is shrunk (sticky strip): hide the toolbar and the time axis
 *   symbol    instrument name shown top-left
 *   formatAmount  (n) => string for trade tags
 */
export default function PriceChart({ feed, trades = [], settled = [], compact = 0, symbol = 'NGO Index', formatAmount = (n) => String(n) }) {
  const wrapRef = useRef(null);
  const canvasRef = useRef(null);
  const [mode, setMode] = useState('area');
  const [interval, setIntervalMs] = useState(5000);
  const [isLive, setIsLive] = useState(true);

  // everything the frame loop reads, kept in one ref so the loop never restarts
  const live = useRef({});
  live.current.mode = mode;
  live.current.interval = interval;
  live.current.trades = trades;
  live.current.settled = settled;
  live.current.compact = compact;
  live.current.symbol = symbol;
  live.current.formatAmount = formatAmount;

  const view = useRef({ span: 90_000, back: 0, yMin: null, yMax: null, pointer: null, drag: null });

  const zoom = (factor) => {
    const v = view.current;
    v.span = Math.min(SPAN_MAX, Math.max(SPAN_MIN, v.span * factor));
  };
  const goLive = () => { view.current.back = 0; setIsLive(true); };

  // pointer: crosshair, drag to pan, wheel to zoom
  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return undefined;
    const v = view.current;
    const local = (e) => { const r = el.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top, w: r.width }; };
    const onDown = (e) => {
      const p = local(e);
      v.drag = { x: p.x, back: v.back, w: p.w };
      try { el.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    };
    const onMove = (e) => {
      const p = local(e);
      v.pointer = e.pointerType === 'touch' && !v.drag ? null : p;
      if (v.drag) {
        const plotW = Math.max(1, p.w - AXIS_W);
        const msPerPx = v.span / (plotW * (1 - RIGHT_PAD));
        const ticks = feed.current?.ticks || [];
        const maxBack = ticks.length ? Math.max(0, (ticks[ticks.length - 1].t - ticks[0].t) - v.span * 0.5) : 0;
        v.back = Math.min(maxBack, Math.max(0, v.drag.back + (p.x - v.drag.x) * msPerPx));
        setIsLive(v.back < 1);
      }
    };
    const onUp = (e) => { v.drag = null; if (e.pointerType === 'touch') v.pointer = null; };
    const onLeave = () => { if (!v.drag) v.pointer = null; };
    const onWheel = (e) => { e.preventDefault(); zoom(e.deltaY > 0 ? 1.15 : 1 / 1.15); };
    el.addEventListener('pointerdown', onDown);
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointercancel', onUp);
    el.addEventListener('pointerleave', onLeave);
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onUp);
      el.removeEventListener('pointercancel', onUp);
      el.removeEventListener('pointerleave', onLeave);
      el.removeEventListener('wheel', onWheel);
    };
  }, [feed]);

  // frame loop
  useEffect(() => {
    let raf = 0;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      try { frame(); } catch { /* never break the page */ }
    };
    const frame = () => {
      const canvas = canvasRef.current;
      const wrap = wrapRef.current;
      const f = feed.current;
      if (!canvas || !wrap || !f) return;
      const W = wrap.clientWidth;
      const H = wrap.clientHeight;
      if (W < 10 || H < 10) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) {
        canvas.width = Math.round(W * dpr);
        canvas.height = Math.round(H * dpr);
        canvas.style.width = `${W}px`;
        canvas.style.height = `${H}px`;
      }
      const ctx = canvas.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);

      const L = live.current;
      const v = view.current;
      const ticks = f.ticks;
      if (!ticks.length) {
        ctx.font = FONT; ctx.fillStyle = AXIS_TEXT; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText('Connecting to the live price…', W / 2, H / 2);
        return;
      }

      const compactP = L.compact || 0;
      const timeH = compactP > 0.5 ? 0 : TIME_H;
      const plotW = W - AXIS_W;
      const top = compactP > 0.5 ? 6 : 34;
      const plotH = H - timeH - top - 6;
      if (plotH < 10) return;

      // time scale: "now" sits at (1 - RIGHT_PAD) of the plot when live
      const now = Date.now() + (f.offset || 0);
      const end = now - v.back;
      const pxPerMs = (plotW * (1 - RIGHT_PAD)) / v.span;
      const x = (t) => (t - end) * pxPerMs + plotW * (1 - RIGHT_PAD);
      const tFrom = end - v.span * 1.05;
      const tTo = end + (plotW * RIGHT_PAD) / pxPerMs;

      // animated last price: glide from the previous tick's price over 200 ms
      const last = ticks[ticks.length - 1];
      const k = Math.min(1, (performance.now() - (f.recvAt || 0)) / 200);
      const ease = 1 - Math.pow(1 - k, 3);
      const lastP = f.prevP != null ? f.prevP + (last.p - f.prevP) * ease : last.p;

      // visible ticks (binary search the start)
      let lo = 0; let hi = ticks.length - 1;
      while (lo < hi) { const m = (lo + hi) >> 1; if (ticks[m].t < tFrom) lo = m + 1; else hi = m; }
      const start = Math.max(0, lo - 1);
      const vis = ticks.slice(start);
      const priceOf = (i) => (start + i === ticks.length - 1 ? lastP : vis[i].p);

      // candles
      let candles = null;
      if (L.mode === 'candle') {
        candles = [];
        const iv = L.interval;
        let cur = null;
        for (let i = 0; i < vis.length; i++) {
          const b = Math.floor(vis[i].t / iv) * iv;
          const p = priceOf(i);
          if (!cur || cur.b !== b) {
            const open = cur ? cur.c : p;
            cur = { b, o: open, h: Math.max(open, p), l: Math.min(open, p), c: p };
            candles.push(cur);
          } else {
            cur.h = Math.max(cur.h, p); cur.l = Math.min(cur.l, p); cur.c = p;
          }
        }
      }

      // price range (smoothed, includes open trades' entries)
      let mn = Infinity; let mx = -Infinity;
      for (let i = 0; i < vis.length; i++) { const p = priceOf(i); if (p < mn) mn = p; if (p > mx) mx = p; }
      for (const t of L.trades) { mn = Math.min(mn, t.entryPrice); mx = Math.max(mx, t.entryPrice); }
      const padY = Math.max((mx - mn) * 0.18, lastP * 0.0002);
      const tMin = mn - padY; const tMax = mx + padY;
      if (v.yMin == null) { v.yMin = tMin; v.yMax = tMax; }
      v.yMin += (tMin - v.yMin) * 0.12;
      v.yMax += (tMax - v.yMax) * 0.12;
      const y = (p) => top + (1 - (p - v.yMin) / (v.yMax - v.yMin)) * plotH;
      const yToP = (yy) => v.yMin + (1 - (yy - top) / plotH) * (v.yMax - v.yMin);

      // grid + price axis labels
      const pStep = niceStep((v.yMax - v.yMin) / Math.max(2, plotH / 48));
      const dec = decimalsFor(pStep);
      ctx.font = FONT;
      ctx.lineWidth = 1;
      for (let p = Math.ceil(v.yMin / pStep) * pStep; p <= v.yMax; p += pStep) {
        const yy = Math.round(y(p)) + 0.5;
        ctx.strokeStyle = GRID;
        ctx.beginPath(); ctx.moveTo(0, yy); ctx.lineTo(plotW, yy); ctx.stroke();
        if (compactP < 0.5) {
          ctx.fillStyle = AXIS_TEXT; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
          ctx.fillText(p.toFixed(dec), plotW + 8, yy);
        }
      }
      // time grid + labels
      const tStep = TIME_STEPS.find((s) => s * pxPerMs >= 90) || TIME_STEPS[TIME_STEPS.length - 1];
      for (let t = Math.ceil(tFrom / tStep) * tStep; t <= tTo; t += tStep) {
        const xx = Math.round(x(t)) + 0.5;
        if (xx < 0 || xx > plotW) continue;
        ctx.strokeStyle = GRID;
        ctx.beginPath(); ctx.moveTo(xx, top); ctx.lineTo(xx, top + plotH); ctx.stroke();
        if (timeH) {
          ctx.fillStyle = AXIS_TEXT; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillText(hms(t), xx, H - timeH / 2 - 1);
        }
      }
      // axis separator
      ctx.strokeStyle = 'rgba(255,255,255,0.08)';
      ctx.beginPath(); ctx.moveTo(plotW + 0.5, 0); ctx.lineTo(plotW + 0.5, H); ctx.stroke();

      // series
      ctx.save();
      ctx.beginPath(); ctx.rect(0, 0, plotW, H); ctx.clip();
      const lastX = x(last.t);
      if (candles) {
        const cw = Math.max(1, L.interval * pxPerMs * 0.68);
        for (const c of candles) {
          const cx = x(c.b + L.interval / 2);
          if (cx < -cw || cx > plotW + cw) continue;
          const upC = c.c >= c.o;
          ctx.strokeStyle = upC ? UP : DOWN;
          ctx.fillStyle = upC ? UP : DOWN;
          ctx.beginPath(); ctx.moveTo(Math.round(cx) + 0.5, y(c.h)); ctx.lineTo(Math.round(cx) + 0.5, y(c.l)); ctx.stroke();
          const yo = y(c.o); const yc = y(c.c);
          ctx.fillRect(cx - cw / 2, Math.min(yo, yc), cw, Math.max(1, Math.abs(yc - yo)));
        }
      } else {
        const step = Math.max(1, Math.floor(vis.length / (plotW * 1.5)));
        const pts = [];
        for (let i = 0; i < vis.length; i += step) pts.push([x(vis[i].t), y(priceOf(i))]);
        if (pts.length && (vis.length - 1) % step) pts.push([lastX, y(lastP)]);
        pts.push([x(now), y(lastP)]); // flat to "now" until the next tick
        if (L.mode === 'area' && pts.length > 1) {
          const g = ctx.createLinearGradient(0, top, 0, top + plotH);
          g.addColorStop(0, 'rgba(34,197,94,0.28)');
          g.addColorStop(1, 'rgba(34,197,94,0)');
          ctx.beginPath();
          ctx.moveTo(pts[0][0], top + plotH);
          for (const [px, py] of pts) ctx.lineTo(px, py);
          ctx.lineTo(pts[pts.length - 1][0], top + plotH);
          ctx.closePath();
          ctx.fillStyle = g;
          ctx.fill();
        }
        ctx.beginPath();
        pts.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
        ctx.strokeStyle = LINE;
        ctx.lineWidth = 2;
        ctx.lineJoin = 'round';
        ctx.stroke();
        ctx.lineWidth = 1;
      }

      // open trades: entry line from entry to expiry, marker, countdown, expiry line
      for (const t of L.trades) {
        const up = t.direction === 'up';
        const col = up ? UP : DOWN;
        const winning = up ? lastP > t.entryPrice : lastP < t.entryPrice;
        const x0 = x(t.entryAt); const x1 = x(t.expiryAt); const yy = Math.round(y(t.entryPrice)) + 0.5;
        ctx.globalAlpha = winning ? 1 : 0.7;
        ctx.strokeStyle = col;
        ctx.setLineDash([]);
        ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(x0, yy); ctx.lineTo(x1, yy); ctx.stroke();
        ctx.setLineDash([4, 4]);
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(Math.round(x1) + 0.5, top); ctx.lineTo(Math.round(x1) + 0.5, top + plotH); ctx.stroke();
        ctx.setLineDash([]);
        // entry marker
        ctx.fillStyle = col;
        ctx.beginPath(); ctx.arc(x0, yy, 4, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#04121b'; ctx.lineWidth = 1.5; ctx.stroke(); ctx.lineWidth = 1;
        // countdown at the expiry line
        const left = Math.max(0, (t.expiryAt - now) / 1000);
        if (compactP < 0.5) tag(ctx, x1, top + 10, `${left.toFixed(1)}s`, col, '#04121b', 'center');
        // amount tag on the line
        tag(ctx, Math.max(2, x0 + 8), yy - (up ? 13 : -13), `${up ? '▲' : '▼'} ${L.formatAmount(t.amount)}`, 'rgba(4,18,27,0.85)', col);
        ctx.globalAlpha = 1;
      }

      // recently settled trades: result at the expiry point, fading out
      const wall = Date.now();
      for (const t of L.settled) {
        const age = wall - (t.settledAt || 0);
        if (age > SETTLED_SHOW_MS || t.exitPrice == null) continue;
        ctx.globalAlpha = 1 - age / SETTLED_SHOW_MS;
        const col = t.status === 'won' ? UP : t.status === 'tie' ? '#cbd5e1' : DOWN;
        const x1 = x(t.expiryAt); const ye = y(t.exitPrice);
        ctx.strokeStyle = col; ctx.setLineDash([3, 3]);
        ctx.beginPath(); ctx.moveTo(x(t.entryAt), y(t.entryPrice)); ctx.lineTo(x1, ye); ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = col; ctx.beginPath(); ctx.arc(x1, ye, 4, 0, Math.PI * 2); ctx.fill();
        tag(ctx, x1 + 8, ye, t.status === 'won' ? `WIN +${L.formatAmount(t.winAmount)}` : t.status === 'tie' ? 'TIE' : 'LOSS', col);
        ctx.globalAlpha = 1;
      }
      ctx.restore();

      // last price: dashed line, pulsing dot, axis tag
      const lastUp = f.prevP == null || last.p >= f.prevP;
      const lc = lastUp ? UP : DOWN;
      const ly = Math.round(y(lastP)) + 0.5;
      ctx.strokeStyle = lc; ctx.globalAlpha = 0.6; ctx.setLineDash([2, 3]);
      ctx.beginPath(); ctx.moveTo(0, ly); ctx.lineTo(plotW, ly); ctx.stroke();
      ctx.setLineDash([]); ctx.globalAlpha = 1;
      const nowX = Math.min(plotW, x(now));
      if (v.back < 1 && L.mode !== 'candle') {
        const pulse = (performance.now() % 1400) / 1400;
        ctx.fillStyle = LINE; ctx.globalAlpha = 0.35 * (1 - pulse);
        ctx.beginPath(); ctx.arc(nowX, ly, 4 + pulse * 8, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = 1;
        ctx.beginPath(); ctx.arc(nowX, ly, 3.5, 0, Math.PI * 2); ctx.fill();
      }
      ctx.save();
      ctx.font = FONT_BOLD;
      roundRect(ctx, plotW + 2, ly - 10, AXIS_W - 4, 20, 4);
      ctx.fillStyle = lc; ctx.fill();
      ctx.fillStyle = '#04121b'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(lastP.toFixed(Math.max(2, dec)), plotW + AXIS_W / 2, ly + 0.5);
      ctx.restore();

      // crosshair
      const ptr = v.pointer;
      if (ptr && ptr.x < plotW && ptr.y > top && ptr.y < top + plotH) {
        ctx.strokeStyle = 'rgba(226,232,240,0.45)'; ctx.setLineDash([3, 3]);
        ctx.beginPath(); ctx.moveTo(Math.round(ptr.x) + 0.5, top); ctx.lineTo(Math.round(ptr.x) + 0.5, top + plotH);
        ctx.moveTo(0, Math.round(ptr.y) + 0.5); ctx.lineTo(plotW, Math.round(ptr.y) + 0.5); ctx.stroke();
        ctx.setLineDash([]);
        tag(ctx, plotW + 2, ptr.y, yToP(ptr.y).toFixed(Math.max(2, dec)), '#e2e8f0');
        const tAt = end + (ptr.x - plotW * (1 - RIGHT_PAD)) / pxPerMs;
        if (timeH) tag(ctx, ptr.x, H - timeH / 2 - 1, hms(tAt), '#e2e8f0', '#04121b', 'center');
        if (candles) {
          const b = Math.floor(tAt / L.interval) * L.interval;
          const c = candles.find((cc) => cc.b === b);
          if (c) {
            ctx.font = FONT; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
            ctx.fillStyle = c.c >= c.o ? UP : DOWN;
            ctx.fillText(`O ${c.o.toFixed(dec)}  H ${c.h.toFixed(dec)}  L ${c.l.toFixed(dec)}  C ${c.c.toFixed(dec)}`, 10, top + 10);
          }
        }
      }

      // header: symbol, price, change over the visible window
      if (compactP < 0.5) {
        const first = vis[0]?.p ?? last.p;
        const ch = ((lastP - first) / first) * 100;
        ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
        ctx.font = '600 11px Rubik, system-ui, sans-serif'; ctx.fillStyle = AXIS_TEXT;
        ctx.fillText(L.symbol.toUpperCase(), 10, 12);
        const sw = ctx.measureText(L.symbol.toUpperCase()).width;
        ctx.font = '800 15px Rubik, system-ui, sans-serif'; ctx.fillStyle = '#ffffff';
        const priceTxt = lastP.toFixed(2);
        ctx.fillText(priceTxt, 18 + sw, 12);
        const pw = ctx.measureText(priceTxt).width;
        ctx.font = FONT_BOLD; ctx.fillStyle = ch >= 0 ? UP : DOWN;
        ctx.fillText(`${ch >= 0 ? '+' : ''}${ch.toFixed(2)}%`, 26 + sw + pw, 12);
      } else {
        ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
        ctx.font = '800 14px Rubik, system-ui, sans-serif'; ctx.fillStyle = '#ffffff';
        ctx.fillText(lastP.toFixed(2), 10, H / 2);
      }
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [feed]);

  const btn = 'h-7 px-2 rounded-md text-[11px] font-bold transition-colors';
  const on = 'bg-accent/20 text-accent-100';
  const off = 'text-gray-400 hover:text-white hover:bg-white/5';
  const hideBar = compact > 0.5;

  return (
    <div ref={wrapRef} className="absolute inset-0 select-none">
      <canvas ref={canvasRef} className="absolute inset-0 touch-pan-y cursor-crosshair" aria-label="Live price chart" role="img" />
      {!hideBar && (
        <div className="absolute top-1.5 right-[70px] flex items-center gap-1 rounded-lg bg-dark-700/85 border border-white/[0.06] p-0.5" style={{ opacity: 1 - compact * 2 }}>
          {MODES.map((m) => (
            <button key={m.id} type="button" onClick={() => setMode(m.id)} className={`${btn} ${mode === m.id ? on : off}`}>{m.label}</button>
          ))}
          {mode === 'candle' && (
            <>
              <span className="w-px h-4 bg-white/10 mx-0.5" />
              {INTERVALS.map((iv) => (
                <button key={iv} type="button" onClick={() => setIntervalMs(iv)} className={`${btn} ${interval === iv ? on : off}`}>{iv / 1000}s</button>
              ))}
            </>
          )}
          <span className="w-px h-4 bg-white/10 mx-0.5 hidden sm:block" />
          <button type="button" onClick={() => zoom(1 / 1.4)} aria-label="Zoom in" className={`${btn} ${off} hidden sm:inline-flex items-center`}><FiZoomIn className="w-3.5 h-3.5" /></button>
          <button type="button" onClick={() => zoom(1.4)} aria-label="Zoom out" className={`${btn} ${off} hidden sm:inline-flex items-center`}><FiZoomOut className="w-3.5 h-3.5" /></button>
        </div>
      )}
      {!isLive && !hideBar && (
        <button type="button" onClick={goLive} className="absolute bottom-7 right-[74px] h-7 px-2.5 rounded-md bg-accent text-dark-900 text-[11px] font-bold inline-flex items-center gap-1 shadow-lg">
          Live <FiChevronsRight className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
}
