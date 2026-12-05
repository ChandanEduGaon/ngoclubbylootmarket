import { motion, AnimatePresence } from 'framer-motion';
import { lerp } from '../gameShell/CollapsingStage';
import { SPLIT_STAGE_H, splitStageHeight } from '../gameShell/SplitLayout';

// Stage height in px; the shared split-layout steps (must match SPLIT_STAGE_H).
export const arrowStageHeight = splitStageHeight;
const STAGE_H = SPLIT_STAGE_H;

const SIZE = 340;
const C = SIZE / 2;
const OUTLINE = 'rgba(14,13,28,0.9)';

// Rings from outermost to innermost. Muted slate -> app green -> gold bullseye.
// Backend ringIndex: 0 = miss, 1 = 0.5x, 2 = 1x, 3 = 1.5x, 4 = 2x, 5 = 5x, 6 = 10x
export const RINGS = [
  { label: '0.5x', outerR: 152, innerR: 126, color: '#334155', dark: '#273241' },
  { label: '1x',   outerR: 126, innerR: 100, color: '#3d5367', dark: '#2f4152' },
  { label: '1.5x', outerR: 100, innerR: 74,  color: '#1f6f5c', dark: '#185949' },
  { label: '2x',   outerR: 74,  innerR: 50,  color: '#15803d', dark: '#116632' },
  { label: '5x',   outerR: 50,  innerR: 28,  color: '#22c55e', dark: '#1a9e4b' },
  { label: '10x',  outerR: 28,  innerR: 0,   color: '#facc15', dark: '#d6a90c' },
];

/** Random landing point (viewBox coords) inside the ring the server picked. */
export function arrowLanding(ringIndex) {
  const angle = Math.random() * Math.PI * 2;
  if (!ringIndex) {
    const dist = 157 + Math.random() * 10; // just outside the board
    return { x: C + Math.cos(angle) * dist, y: C + Math.sin(angle) * dist };
  }
  const ring = RINGS[ringIndex - 1];
  const pad = ring.innerR === 0 ? 0 : 3;
  const dist = ring.innerR + pad + Math.random() * (ring.outerR - ring.innerR - pad * 2);
  return { x: C + Math.cos(angle) * dist, y: C + Math.sin(angle) * dist };
}

/** Cel-shaded arrow stuck in the board: tip at (0,0), shaft trailing to the lower right. */
function ArrowArt() {
  return (
    <g>
      <line x1="0" y1="0" x2="46" y2="46" stroke={OUTLINE} strokeWidth="6" strokeLinecap="round" />
      <line x1="0" y1="0" x2="46" y2="46" stroke="#e2e8f0" strokeWidth="3" strokeLinecap="round" />
      <line x1="2" y1="1" x2="44" y2="43" stroke="#ffffff" strokeOpacity="0.8" strokeWidth="1" strokeLinecap="round" />
      {/* fletching */}
      <path d="M36 36 L52 38 L56 50 L44 46 Z" fill="#ef4444" stroke={OUTLINE} strokeWidth="2" strokeLinejoin="round" />
      <path d="M36 36 L38 52 L50 56 L46 44 Z" fill="#b91c1c" stroke={OUTLINE} strokeWidth="2" strokeLinejoin="round" />
      {/* impact point */}
      <circle cx="0" cy="0" r="3.2" fill="#0f172a" stroke="#fff" strokeOpacity="0.85" strokeWidth="1.2" />
    </g>
  );
}

/**
 * Center stage: solid glossy surface and the target. Tapping the target shoots.
 * No HUD panels or result text (the result popup reports the outcome).
 * Display only; all values arrive as props from the page.
 */
export default function ArrowStage({ large = false, shrink, arrowPos, shooting, onShoot, canShoot }) {
  const shrinking = !!shrink?.active;
  const sp = shrinking ? shrink.progress : 0;
  const heightClass = shrinking ? 'h-full' : large ? 'h-[34dvh] sm:h-[40dvh] md:h-[48dvh] lg:h-[60dvh]' : STAGE_H;

  return (
    <div
      data-game-console
      style={sp > 0 ? { borderRadius: Math.round(lerp(16, 14, sp)) } : undefined}
      className={`relative rounded-2xl overflow-hidden border border-white/10 shrink-0 ${shrinking ? 'h-full' : ''}`}
    >
      <div className={`relative bg-dark-600 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] ${heightClass}`}>
        <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-1/2 bg-gradient-to-b from-white/[0.06] to-transparent" />

        <button
          type="button"
          onClick={onShoot}
          disabled={!canShoot}
          aria-label="Shoot"
          className="absolute flex items-center justify-center disabled:cursor-default enabled:cursor-crosshair"
          style={{ inset: `${lerp(10, 6, sp)}px` }}
        >
          <svg viewBox={`0 0 ${SIZE} ${SIZE}`} className="h-full w-auto max-w-full overflow-visible" aria-hidden>
            <defs>
              <clipPath id="arrowBoard"><circle cx={C} cy={C} r={152} /></clipPath>
              <linearGradient id="arrowSheen" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#fff" stopOpacity="0.18" />
                <stop offset="55%" stopColor="#fff" stopOpacity="0" />
              </linearGradient>
            </defs>

            {/* rings: flat base + one hard shadow tone on the lower right */}
            {RINGS.map((r) => (
              <g key={r.label}>
                <circle cx={C} cy={C} r={r.outerR} fill={r.color} />
                <path
                  d={`M ${C + r.outerR * Math.cos(-0.35)} ${C + r.outerR * Math.sin(-0.35)} A ${r.outerR} ${r.outerR} 0 0 1 ${C + r.outerR * Math.cos(1.95)} ${C + r.outerR * Math.sin(1.95)} Z`}
                  fill={r.dark}
                />
                <circle cx={C} cy={C} r={r.outerR} fill="none" stroke={OUTLINE} strokeOpacity="0.55" strokeWidth="1.5" />
              </g>
            ))}

            {/* glossy sheen + crisp highlight */}
            <circle cx={C} cy={C} r={152} fill="url(#arrowSheen)" clipPath="url(#arrowBoard)" />
            <path d={`M ${C - 120} ${C - 70} A 140 140 0 0 1 ${C - 40} ${C - 136}`} fill="none" stroke="#fff" strokeOpacity="0.5" strokeWidth="4" strokeLinecap="round" />
            <circle cx={C} cy={C} r={152} fill="none" stroke={OUTLINE} strokeWidth="3" />

            {/* ring values along the right */}
            {RINGS.map((r) => {
              const mid = (r.outerR + r.innerR) / 2;
              const big = r.innerR === 0;
              return (
                <text
                  key={r.label}
                  x={big ? C : C + mid}
                  y={C}
                  textAnchor="middle"
                  dominantBaseline="central"
                  fontSize={big ? 13 : 12}
                  fontWeight="800"
                  fill={big ? '#1a1208' : '#fff'}
                  fillOpacity={big ? 0.9 : 0.85}
                  style={{ fontFamily: 'Rubik, system-ui, sans-serif' }}
                >
                  {r.label}
                </text>
              );
            })}

            {/* the arrow flies in and sticks at the server's ring */}
            <AnimatePresence>
              {arrowPos && (
                <motion.g
                  key={`${arrowPos.x}-${arrowPos.y}`}
                  initial={{ x: arrowPos.x + 140, y: arrowPos.y + 140, opacity: 0 }}
                  animate={{ x: arrowPos.x, y: arrowPos.y, opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.35, ease: [0.3, 0.6, 0.3, 1] }}
                >
                  <ArrowArt />
                </motion.g>
              )}
            </AnimatePresence>
          </svg>
        </button>

        {shooting && <span className="sr-only" role="status">Shooting</span>}
      </div>
    </div>
  );
}
