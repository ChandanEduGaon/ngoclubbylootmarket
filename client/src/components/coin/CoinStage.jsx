import { lazy } from 'react';
import { motion } from 'framer-motion';
import CoinBadge from './CoinBadge';
import Stage3D from '../three/Stage3D';
import { lerp } from '../gameShell/CollapsingStage';
import { SPLIT_STAGE_H, splitStageHeight } from '../gameShell/SplitLayout';

// Stage height in px; the shared split-layout steps (must match SPLIT_STAGE_H).
export const coinStageHeight = splitStageHeight;

const CoinScene = lazy(() => import('../three/CoinScene'));

// 2D fallback face (used only when WebGL is unavailable).
function FlatFace({ side, z, flip }) {
  return (
    <div
      className="absolute inset-0 flex items-center justify-center text-[128px]"
      style={{ transform: `translateZ(${z}px)${flip ? ' rotateX(180deg)' : ''}`, backfaceVisibility: 'hidden' }}
    >
      <CoinBadge side={side} className="w-full h-full" label />
    </div>
  );
}

function FlatCoin({ angle, heightClass }) {
  return (
    <div className={`relative ${heightClass} flex items-center justify-center [perspective:900px]`}>
      <motion.div
        animate={{ rotateX: angle }}
        transition={{ duration: 1.7, ease: [0.2, 0.7, 0.25, 1] }}
        className="relative w-32 h-32"
        style={{ transformStyle: 'preserve-3d' }}
      >
        <FlatFace side="heads" z={4} />
        <FlatFace side="tails" z={-4} flip />
      </motion.div>
    </div>
  );
}

/**
 * Center stage: solid surface and the coin. No decorative animation.
 * Display only; all values arrive as props from the page.
 */
// large = full screen: stage height follows the viewport instead of fixed steps
// shrink = phones/tablets scroll state from useShrinkingStage: the stage fills the
// shrinking height.
export default function CoinStage({ large = false, shrink, angle, tossing, flipping, landed, result, winStreak, net, formatCurrency }) {
  const shrinking = !!shrink?.active;
  const sp = shrinking ? shrink.progress : 0;
  const compact = sp > 0.6;
  const heightClass = shrinking ? 'h-full' : large ? 'h-[34dvh] sm:h-[40dvh] md:h-[48dvh] lg:h-[60dvh]' : SPLIT_STAGE_H;

  return (
    <div data-game-console style={sp > 0 ? { borderRadius: Math.round(lerp(16, 14, sp)) } : undefined} className={`relative rounded-2xl overflow-hidden border border-white/10 shrink-0 ${shrinking ? 'h-full' : ''}`}>
      <div className={`relative bg-dark-600 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] ${shrinking ? 'h-full' : ''}`}>
        <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-1/2 bg-gradient-to-b from-white/[0.06] to-transparent" />
        <Stage3D
          className={`relative z-[5] ${heightClass}`}
          camera={{ position: [0, 0, 5.2], fov: 38 }}
          fallback={<FlatCoin angle={angle} heightClass={heightClass} />}
        >
          <CoinScene angle={angle} tossing={tossing} waiting={flipping && !tossing} />
        </Stage3D>


      </div>
    </div>
  );
}
