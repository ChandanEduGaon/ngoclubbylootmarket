import { useRef } from 'react';
import { motion } from 'framer-motion';
import { lerp } from '../gameShell/CollapsingStage';
import { SPLIT_STAGE_H, splitStageHeight } from '../gameShell/SplitLayout';

// Stage height in px; the shared split-layout steps (must match SPLIT_STAGE_H).
export const spinStageHeight = splitStageHeight;

const SIZE = 340;
const C = SIZE / 2;
const R = 150;
const OUTLINE = 'rgba(14,13,28,0.9)';
export const SPIN_SECONDS = 4;
/** The wheel's spin easing; the spin sound uses the same curve so its ticks land on the edges. */
export const SPIN_EASE = [0.15, 0.85, 0.25, 1];

// Wheel segments in the server's order (index = server segmentIndex), clockwise from the top.
// Muted slate for the low values -> app greens -> gold for the top prize.
export const SEGMENTS = [
  { label: '0x',   color: '#0d2633', dark: '#1b2a37', text: '#94a3b8' },
  { label: '0.5x', color: '#334155', dark: '#273241', text: '#e2e8f0' },
  { label: '1x',   color: '#3d5367', dark: '#2f4152', text: '#ffffff' },
  { label: '1.5x', color: '#1f6f5c', dark: '#185949', text: '#ffffff' },
  { label: '2x',   color: '#15803d', dark: '#116632', text: '#ffffff' },
  { label: '3x',   color: '#16a34a', dark: '#12863d', text: '#ffffff' },
  { label: '5x',   color: '#22c55e', dark: '#1a9e4b', text: '#06210f' },
  { label: '10x',  color: '#facc15', dark: '#d6a90c', text: '#1a1208' },
];
const SEG = 360 / SEGMENTS.length;

/** Next wheel rotation (deg) that lands the server's segment under the top pointer. */
export function spinTarget(current, segmentIndex) {
  const center = segmentIndex * SEG + SEG / 2;
  const target = 360 - center;                                // segment centre at the top
  const jitter = (Math.random() - 0.5) * SEG * 0.6;            // somewhere inside the segment
  const turns = 5 + Math.floor(Math.random() * 3);             // 5-7 full turns
  return current + turns * 360 + ((target + jitter - (current % 360) + 720) % 360);
}

// point on the rim at `deg` clockwise from the top
const at = (deg, r = R) => {
  const a = (deg * Math.PI) / 180;
  return [C + r * Math.sin(a), C - r * Math.cos(a)];
};

function Wheel() {
  return (
    <svg viewBox={`0 0 ${SIZE} ${SIZE}`} className="absolute inset-0 w-full h-full overflow-visible" aria-hidden>
      {SEGMENTS.map((s, i) => {
        const a0 = i * SEG; const a1 = (i + 1) * SEG; const mid = a0 + SEG / 2;
        const [x0, y0] = at(a0); const [x1, y1] = at(a1);
        // hard-edged shadow tone on the trailing half of each segment (cel shading)
        const [xm, ym] = at(mid);
        const [tx, ty] = at(mid, R * 0.68);
        return (
          <g key={s.label}>
            <path d={`M ${C} ${C} L ${x0} ${y0} A ${R} ${R} 0 0 1 ${x1} ${y1} Z`} fill={s.color} />
            <path d={`M ${C} ${C} L ${xm} ${ym} A ${R} ${R} 0 0 1 ${x1} ${y1} Z`} fill={s.dark} fillOpacity="0.55" />
            <path d={`M ${C} ${C} L ${x0} ${y0}`} stroke={OUTLINE} strokeOpacity="0.6" strokeWidth="2" />
            <text
              x={tx}
              y={ty}
              transform={`rotate(${mid} ${tx} ${ty})`}
              textAnchor="middle"
              dominantBaseline="central"
              fontSize={s.label === '10x' ? 22 : 18}
              fontWeight="800"
              fill={s.text}
              style={{ fontFamily: 'Rubik, system-ui, sans-serif' }}
            >
              {s.label}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

// Top pointer: a pin (round cap + tapered body) pointing down, fully inside the drawing (no edge
// clipping). Its tip just reaches into the segments. Tangent points of the body on the cap circle:
// cap centre (C, PIN_CY), radius PIN_R, tip at (C, PIN_TIP).
const PIN_CY = 17;
const PIN_R = 12;
const PIN_TIP = C - R + 18;
const PIN_T = (() => {
  const d = PIN_TIP - PIN_CY; const cos = PIN_R / d; const sin = Math.sqrt(1 - cos * cos);
  return { dx: PIN_R * sin, dy: PIN_R * cos };
})();
const PIN_PATH = `M ${C - PIN_T.dx} ${PIN_CY + PIN_T.dy} A ${PIN_R} ${PIN_R} 0 1 1 ${C + PIN_T.dx} ${PIN_CY + PIN_T.dy} L ${C} ${PIN_TIP} Z`;
// right half of the pin, for the one hard cel-shadow tone
const PIN_SHADE = `M ${C} ${PIN_CY - PIN_R} A ${PIN_R} ${PIN_R} 0 0 1 ${C + PIN_T.dx} ${PIN_CY + PIN_T.dy} L ${C} ${PIN_TIP} Z`;

/** Fixed (non-rotating) gloss, rim, hub and pointer drawn over the wheel. */
function Overlay({ pointerRef }) {
  return (
    <svg viewBox={`0 0 ${SIZE} ${SIZE}`} className="absolute inset-0 w-full h-full overflow-visible pointer-events-none" aria-hidden>
      <defs>
        <linearGradient id="spinSheen" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#fff" stopOpacity="0.2" />
          <stop offset="50%" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
      </defs>
      <circle cx={C} cy={C} r={R} fill="url(#spinSheen)" />
      {/* crisp specular streak along the upper left */}
      <path d={`M ${C - 118} ${C - 78} A 142 142 0 0 1 ${C - 40} ${C - 136}`} fill="none" stroke="#fff" strokeOpacity="0.5" strokeWidth="4" strokeLinecap="round" />
      {/* rim */}
      <circle cx={C} cy={C} r={R + 5} fill="none" stroke="#173240" strokeWidth="10" />
      <circle cx={C} cy={C} r={R + 10} fill="none" stroke={OUTLINE} strokeWidth="3" />
      <circle cx={C} cy={C} r={R} fill="none" stroke={OUTLINE} strokeWidth="3" />
      {/* hub */}
      <circle cx={C} cy={C} r="26" fill="#173240" stroke={OUTLINE} strokeWidth="3" />
      <path d={`M ${C - 26} ${C} A 26 26 0 0 0 ${C + 26} ${C} Z`} fill="#041b29" />
      <circle cx={C} cy={C} r="9" fill="#22c55e" stroke={OUTLINE} strokeWidth="2" />
      <circle cx={C - 3} cy={C - 3} r="2.5" fill="#fff" fillOpacity="0.85" />
      {/* pointer at the top, pointing down onto the wheel; it flicks back a little as each peg passes */}
      <g ref={pointerRef} style={{ transformBox: 'view-box', transformOrigin: `${C}px ${PIN_CY}px` }}>
        {/* soft contact shadow (an offset copy: no CSS filter) */}
        <path d={PIN_PATH} transform="translate(0 3)" fill="#010a0f" fillOpacity="0.45" />
        <path d={PIN_PATH} fill="#f1f5f9" />
        <path d={PIN_SHADE} fill="#cbd5e1" />
        <path d={PIN_PATH} fill="none" stroke={OUTLINE} strokeWidth="3" strokeLinejoin="round" />
        {/* cap: green jewel like the hub, with a glint */}
        <circle cx={C} cy={PIN_CY} r="5" fill="#22c55e" stroke={OUTLINE} strokeWidth="2" />
        <circle cx={C - 1.6} cy={PIN_CY - 1.6} r="1.4" fill="#fff" fillOpacity="0.9" />
        {/* specular streak on the lit side */}
        <path d={`M ${C - 6.5} ${PIN_CY + 8} L ${C - 3} ${PIN_CY + 14}`} stroke="#fff" strokeOpacity="0.85" strokeWidth="2" strokeLinecap="round" />
      </g>
    </svg>
  );
}

/**
 * Center stage: solid glossy surface and the wheel. Tapping the wheel spins.
 * The wheel only shows the server's segment (rotation comes from spinTarget).
 * No HUD or result text; the result popup reports the outcome.
 */
export default function SpinStage({ large = false, shrink, rotation, spinning, onSpin, canSpin, onSegmentTick }) {
  // Peg ticks: read the wheel's real rotation every frame; each time a segment edge passes the
  // pointer at the top (rotation crosses a multiple of SEG), call onSegmentTick. Driven by what is
  // drawn, so the ticks always match the wheel, even when frames drop.
  const edgeRef = useRef(null);
  const pointerRef = useRef(null);
  // the pointer flicks back as a peg passes (mechanical feedback, same moment as the tick sound)
  const flick = () => {
    try {
      pointerRef.current?.animate?.(
        [{ transform: 'rotate(0deg)' }, { transform: 'rotate(-12deg)' }, { transform: 'rotate(0deg)' }],
        { duration: 110, easing: 'ease-out' },
      );
    } catch { /* visual only */ }
  };
  const onWheelFrame = (latest) => {
    const rot = parseFloat(latest?.rotate);
    if (!Number.isFinite(rot)) return;
    const edge = Math.floor(rot / SEG);
    if (edgeRef.current !== null && edge !== edgeRef.current && spinning) {
      flick();
      try { onSegmentTick?.(); } catch { /* sound must never break the wheel */ }
    }
    edgeRef.current = edge;
  };
  const shrinking = !!shrink?.active;
  const sp = shrinking ? shrink.progress : 0;
  const heightClass = shrinking ? 'h-full' : large ? 'h-[34dvh] sm:h-[40dvh] md:h-[48dvh] lg:h-[60dvh]' : SPLIT_STAGE_H;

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
          onClick={onSpin}
          disabled={!canSpin}
          aria-label="Spin the wheel"
          className="absolute flex items-center justify-center disabled:cursor-default enabled:cursor-pointer"
          style={{ inset: `${lerp(18, 6, sp)}px` }}
        >
          <div className="relative h-full aspect-square max-w-full">
            <motion.div
              className="absolute inset-0"
              animate={{ rotate: rotation }}
              onUpdate={onWheelFrame}
              transition={spinning ? { duration: SPIN_SECONDS, ease: SPIN_EASE } : { duration: 0 }}
            >
              <Wheel />
            </motion.div>
            <Overlay pointerRef={pointerRef} />
          </div>
        </button>

        {spinning && <span className="sr-only" role="status">Spinning</span>}
      </div>
    </div>
  );
}
