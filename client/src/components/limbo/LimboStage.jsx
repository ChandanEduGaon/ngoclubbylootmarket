import { useEffect, useRef } from 'react';
import { lerp } from '../gameShell/CollapsingStage';
import { SPLIT_STAGE_H, splitStageHeight } from '../gameShell/SplitLayout';

// Limbo stage: the game object is the result multiplier, in white. On a round it counts up from
// 1.00× and lands exactly on the server's result. Nothing else on the stage: win / loss is reported
// by the result popup.

export const limboStageHeight = splitStageHeight;
export const ROLL_MS = 900;

const easeOut = (t) => 1 - Math.pow(1 - t, 3);

/**
 * props:
 *   result   server result multiplier for the current/last round (number) or null
 *   rollKey  changes on every new round: starts the count-up
 *   tone     'idle' while counting up, then 'win' | 'lose' (only used to know the count is done)
 *   shrink   useShrinkingStage state
 */
export default function LimboStage({ large = false, shrink, result, rollKey, tone = 'idle' }) {
  const numRef = useRef(null);
  const shrinking = !!shrink?.active;
  const sp = shrinking ? shrink.progress : 0;
  const heightClass = shrinking ? 'h-full' : large ? 'h-[34dvh] sm:h-[40dvh] md:h-[48dvh] lg:h-[60dvh]' : SPLIT_STAGE_H;

  // count-up: written straight to the DOM every frame (no React render per frame)
  useEffect(() => {
    if (!rollKey || result == null) return undefined;
    let raf = 0;
    const start = performance.now();
    const end = Math.max(1, result);
    const step = (now) => {
      const t = Math.min(1, (now - start) / ROLL_MS);
      const v = t >= 1 ? end : Math.exp(Math.log(end) * easeOut(t));
      if (numRef.current) numRef.current.textContent = v.toFixed(2);
      if (t < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [rollKey, result]);

  // while counting up, React renders the start value (the frame loop writes the rest), so the
  // final result never flashes before the count
  const rolling = tone === 'idle' && result != null;
  const shown = result != null && !rolling ? Math.max(1, result) : 1;
  const fontPx = Math.round(lerp(72, 30, sp));

  return (
    <div
      data-game-console
      style={sp > 0 ? { borderRadius: Math.round(lerp(16, 14, sp)) } : undefined}
      className={`relative rounded-2xl overflow-hidden border border-white/10 shrink-0 ${shrinking ? 'h-full' : ''}`}
    >
      <div className={`relative bg-dark-600 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] ${heightClass}`}>
        <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-1/2 bg-gradient-to-b from-white/[0.06] to-transparent" />

        <div className="absolute inset-0 flex items-center justify-center">
          <p
            className="leading-none font-extrabold tabular-nums tracking-[-0.03em] text-white"
            style={{ fontSize: `clamp(28px, ${fontPx / 4.2}vw, ${fontPx}px)` }}
            aria-live="polite"
          >
            <span ref={numRef}>{shown.toFixed(2)}</span>
            <span className="ml-1 align-[0.3em]" style={{ fontSize: '0.55em' }}>×</span>
          </p>
        </div>
      </div>
    </div>
  );
}
