// Sound engine: renders the ZzFX sounds in ./library.js once and plays them reliably.
// Games use it through the hook in components/gameShell/useGameSound.js, not directly.
//
// What it guarantees (see CLAUDE.md "Game sounds"):
// - Never throws and never breaks the page: without Web Audio it is silent; ZzFX is loaded lazily
//   (its module creates an AudioContext on import, which would crash a browser that has none).
// - Every requested sound plays. Browsers start audio "suspended" until a user gesture; a sound
//   asked for before audio is allowed is queued and played the moment it is (e.g. on a phone the
//   first tap's touchend), unless it is already over 1.5 s old. Audio is unlocked on every kind of
//   gesture and resumed when the tab comes back or iOS interrupts it.
// - Fast: each sound is rendered once into an AudioBuffer and replayed; no per-play synthesis.
// - Clean: every play frees its nodes when it ends, at most 8 sounds at once (oldest stopped),
//   identical sounds closer than 12 ms are merged, and a limiter keeps peaks from distorting.
import { SOUNDS } from './library';

const MAX_VOICES = 8;
const MERGE_MS = 12;
const QUEUE_MAX_AGE_MS = 1500;

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

let Z = null;            // the ZZFX object once loaded
let loading = null;      // its load promise
let ctx = null;
let master = null;
const buffers = new Map();   // sound name -> AudioBuffer for the current ctx
const voices = [];           // playing sources, oldest first
const lastPlay = new Map();  // sound name -> time
let queue = [];              // sounds waiting for audio to be allowed: { name, opts, at }

function loadZzfx() {
  if (loading) return loading;
  loading = (async () => {
    if (typeof window === 'undefined') return null;
    if (!window.AudioContext && window.webkitAudioContext) window.AudioContext = window.webkitAudioContext;
    if (!window.AudioContext) return null;
    try {
      const m = await import('zzfx');
      Z = m.ZZFX || null;
    } catch {
      Z = null;
    }
    return Z;
  })();
  return loading;
}

// The AudioContext (ZzFX's own, so there is only one) plus our output chain.
function ensureCtx() {
  if (!Z) return null;
  if (ctx && ctx.state !== 'closed') return ctx;
  try {
    if (!Z.audioContext || Z.audioContext.state === 'closed') Z.audioContext = new window.AudioContext();
    ctx = Z.audioContext;
    Z.sampleRate = ctx.sampleRate;      // render at the device rate: no resampling
    buffers.clear();
    master = ctx.createGain();
    master.gain.value = 1;
    let tail = master;
    if (typeof ctx.createDynamicsCompressor === 'function') {
      const lim = ctx.createDynamicsCompressor();
      lim.threshold.value = -3; lim.knee.value = 2; lim.ratio.value = 20; lim.attack.value = 0.001; lim.release.value = 0.05;
      master.connect(lim);
      tail = lim;
    }
    tail.connect(ctx.destination);
  } catch {
    ctx = null;
  }
  return ctx;
}

// Render a sound's layers with ZzFX, mix and normalise, into an AudioBuffer (cached).
function bufferFor(name) {
  if (buffers.has(name)) return buffers.get(name);
  const def = SOUNDS[name];
  if (!def || !ctx) return null;
  const parts = def.layers.map(([params, gain]) => {
    const p = params.slice();
    p[1] = 0; // no built-in randomness: the buffer is reused, variation comes from playback rate
    return [Z.buildSamples(...p), gain];
  });
  const len = Math.max(1, ...parts.map(([b]) => b.length));
  const mix = new Float32Array(len);
  for (const [b, g] of parts) for (let i = 0; i < b.length; i++) mix[i] += b[i] * g;
  let pk = 0;
  for (let i = 0; i < len; i++) pk = Math.max(pk, Math.abs(mix[i]));
  if (pk > 0) { const k = (def.peak ?? 0.9) / pk; for (let i = 0; i < len; i++) mix[i] *= k; }
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  buf.getChannelData(0).set(mix);
  buffers.set(name, buf);
  return buf;
}

function start(name, opts = {}) {
  const def = SOUNDS[name];
  const buf = bufferFor(name);
  if (!def || !buf) return;
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const vary = def.vary ?? 0;
  src.playbackRate.value = (opts.rate ?? 1) * (1 + (Math.random() * 2 - 1) * vary);
  const g = ctx.createGain();
  g.gain.value = (def.volume ?? 1) * (opts.volume ?? 1);
  src.connect(g);
  g.connect(master);
  const voice = { src, g };
  let freed = false;
  const free = () => {
    if (freed) return;
    freed = true;
    const i = voices.indexOf(voice);
    if (i >= 0) voices.splice(i, 1);
    try { src.disconnect(); } catch { /* gone */ }
    try { g.disconnect(); } catch { /* gone */ }
  };
  src.onended = free;
  setTimeout(free, Math.ceil((buf.duration / src.playbackRate.value) * 1000) + 500); // if onended never fires
  voices.push(voice);
  while (voices.length > MAX_VOICES) {
    const old = voices.shift();
    try { old.src.stop(); } catch { /* already stopped */ }
  }
  src.start();
}

function flushQueue() {
  if (!ctx || ctx.state !== 'running' || !queue.length) return;
  const t = now();
  const pending = queue;
  queue = [];
  for (const q of pending) {
    if (t - q.at <= QUEUE_MAX_AGE_MS) { try { start(q.name, q.opts); } catch { /* skip */ } }
  }
}

function resume() {
  if (!ctx || ctx.state === 'running' || ctx.state === 'closed') return;
  try {
    const p = ctx.resume();
    if (p && typeof p.then === 'function') p.then(flushQueue, () => {});
  } catch { /* not allowed yet: the next gesture tries again */ }
}

let unlockedOnce = false;
// Called on every user gesture: allow audio and play anything that was waiting.
// Runs synchronously inside the gesture once ZzFX is loaded (older iOS only allows audio there).
function unlock() {
  if (Z) { unlockNow(); return; }
  loadZzfx().then(unlockNow).catch(() => {});
}
function unlockNow() {
  try {
    if (!ensureCtx()) return;
    resume();
    if (!unlockedOnce && ctx.state === 'running') {
      // iOS: a silent buffer started inside a gesture fully unlocks output
      try {
        const s = ctx.createBufferSource();
        s.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
        s.connect(ctx.destination);
        s.onended = () => { try { s.disconnect(); } catch { /* gone */ } };
        s.start();
        unlockedOnce = true;
      } catch { /* ignore */ }
    }
    flushQueue();
  } catch { /* never break the gesture */ }
}

let installed = false;
function installUnlock() {
  if (installed || typeof document === 'undefined') return;
  installed = true;
  const opts = { capture: true, passive: true };
  for (const type of ['pointerdown', 'pointerup', 'touchstart', 'touchend', 'mousedown', 'keydown', 'click']) {
    document.addEventListener(type, unlock, opts);
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) resume(); });
}

/** Load ZzFX and render a sound ahead of time, so its first play is instant. */
export function preloadSounds(names = Object.keys(SOUNDS)) {
  installUnlock();
  return loadZzfx().then(() => {
    if (!ensureCtx()) return;
    for (const n of names) { try { bufferFor(n); } catch { /* skip */ } }
  }).catch(() => {});
}

/** Play a sound from the library. Fire and forget; never throws. */
export function playSound(name, opts) {
  try {
    installUnlock();
    if (!SOUNDS[name]) return;
    const t = now();
    if (t - (lastPlay.get(name) || -Infinity) < MERGE_MS) return;
    lastPlay.set(name, t);

    const go = () => {
      if (!ensureCtx()) return;
      if (ctx.state === 'running') { start(name, opts); return; }
      // not allowed yet (no gesture so far, iOS interruption, background tab): queue and ask
      queue.push({ name, opts, at: t });
      if (queue.length > 16) queue.shift();
      resume();
    };
    if (Z) go();
    else loadZzfx().then(go).catch(() => {});
  } catch { /* sound must never break the game */ }
}
