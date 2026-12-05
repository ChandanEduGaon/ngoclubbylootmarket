import { lazy } from 'react';
import { motion } from 'framer-motion';
import Stage3D from '../three/Stage3D';
import { lerp } from '../gameShell/CollapsingStage';
import { SPLIT_STAGE_H, splitStageHeight } from '../gameShell/SplitLayout';

const DiceScene = lazy(() => import('../three/DiceScene'));

// Stage height in px; the shared split-layout steps (must match SPLIT_STAGE_H).
export const diceStageHeight = splitStageHeight;
const STAGE_H = SPLIT_STAGE_H;

const PIP_POS = {
  tl: { left: '22%', top: '22%' }, tr: { left: '78%', top: '22%' },
  ml: { left: '22%', top: '50%' }, mr: { left: '78%', top: '50%' },
  c: { left: '50%', top: '50%' },
  bl: { left: '22%', top: '78%' }, br: { left: '78%', top: '78%' },
};
const PIPS = {
  1: ['c'], 2: ['tr', 'bl'], 3: ['tr', 'c', 'bl'], 4: ['tl', 'tr', 'bl', 'br'],
  5: ['tl', 'tr', 'c', 'bl', 'br'], 6: ['tl', 'tr', 'ml', 'mr', 'bl', 'br'],
};

/** Flat die face: glossy tile with pips. Used by the number buttons and the 2D fallback. */
export function DieFace({ value, className = 'w-8 h-8', tone = 'idle', active = false }) {
  const body = tone === 'win' ? 'bg-[linear-gradient(160deg,#ecfdf3,#bbf7d0)]'
    : tone === 'lose' ? 'bg-[linear-gradient(160deg,#fff1f1,#fecaca)]'
    : active ? 'bg-[linear-gradient(160deg,#f0fdf4,#c7f0d6)]' : 'bg-[linear-gradient(160deg,#ffffff,#d9e0e7)]';
  return (
    <span className={`relative inline-block shrink-0 rounded-[22%] ${body} shadow-[inset_0_1px_0_rgba(255,255,255,0.9),inset_0_-2px_0_rgba(40,52,66,0.25),0_2px_4px_rgba(0,0,0,0.35)] ${className}`}>
      {(PIPS[value] || PIPS[1]).map((p) => (
        <span
          key={p}
          className={`absolute w-[18%] h-[18%] -translate-x-1/2 -translate-y-1/2 rounded-full ${value === 1 ? 'bg-[#d62828]' : 'bg-[#041b29]'}`}
          style={PIP_POS[p]}
        />
      ))}
    </span>
  );
}

function FlatDie({ value, rolling, tone }) {
  return (
    <div className="absolute inset-0 flex items-center justify-center">
      <motion.div
        animate={rolling ? { rotate: [0, 360], scale: [1, 1.08, 1] } : { rotate: 0, scale: 1 }}
        transition={rolling ? { duration: 0.6, repeat: Infinity, ease: 'linear' } : { duration: 0.3 }}
        className="h-[46%] aspect-square"
      >
        <DieFace value={value || 1} tone={tone} className="w-full h-full" />
      </motion.div>
    </div>
  );
}

/**
 * Center stage: solid glossy surface and the 3D die only.
 * No HUD panels or status text (the result popup reports the outcome). Display only; all values arrive as props from the page.
 *   shrink  phones/tablets scroll state from useShrinkingStage
 */
export default function DiceStage({ large = false, shrink, dieValue, tossing, rolling, result }) {
  const shrinking = !!shrink?.active;
  const sp = shrinking ? shrink.progress : 0;
  const heightClass = shrinking ? 'h-full' : large ? 'h-[34dvh] sm:h-[40dvh] md:h-[48dvh] lg:h-[60dvh]' : STAGE_H;
  const tone = result && !rolling ? (result.isWin ? 'win' : 'lose') : 'idle';

  return (
    <div
      data-game-console
      style={sp > 0 ? { borderRadius: Math.round(lerp(16, 14, sp)) } : undefined}
      className={`relative rounded-2xl overflow-hidden border border-white/10 shrink-0 ${shrinking ? 'h-full' : ''}`}
    >
      <div className={`relative bg-dark-600 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] ${heightClass}`}>
        <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-1/2 bg-gradient-to-b from-white/[0.06] to-transparent" />

        <div className="absolute inset-0 z-[5]">
          <Stage3D
            className="relative h-full"
            camera={{ position: [0, 0, 5.4], fov: 38 }}
            fallback={<FlatDie value={dieValue} rolling={rolling && !tossing} tone={tone} />}
          >
            <DiceScene value={dieValue} tossing={tossing} waiting={rolling && !tossing} tone={tone} />
          </Stage3D>
        </div>

      </div>
    </div>
  );
}
