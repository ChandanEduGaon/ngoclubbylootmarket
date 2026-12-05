import { motion, AnimatePresence } from 'framer-motion';
import { lerp } from '../gameShell/CollapsingStage';
import { SPLIT_STAGE_H, splitStageHeight } from '../gameShell/SplitLayout';

// Stage height in px; the shared split-layout steps (must match SPLIT_STAGE_H).
export const balloonStageHeight = splitStageHeight;
const STAGE_H = SPLIT_STAGE_H;

const OUTLINE = 'rgba(14,13,28,0.9)';

/** Mix a #rrggbb colour toward white (amt > 0) or black (amt < 0). */
function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => Math.round(amt >= 0 ? c + (255 - c) * amt : c * (1 + amt)));
  return `rgb(${ch[0]},${ch[1]},${ch[2]})`;
}

// Teardrop balloon body in a 100 x 140 box (knot at 50,112).
const BODY = 'M50 6 C77 6 92 28 92 52 C92 80 70 104 54 110 L46 110 C30 104 8 80 8 52 C8 28 23 6 50 6 Z';

/** Cel-shaded glossy balloon: flat base, one hard shadow tone, one hard light tone, specular streak, dark outline. */
function BalloonArt({ color }) {
  return (
    <svg viewBox="0 0 100 140" className="h-full w-auto overflow-visible" aria-hidden>
      <defs>
        <clipPath id="balloonBody"><path d={BODY} /></clipPath>
      </defs>
      {/* string */}
      <path d="M50 116 C44 124 56 130 50 139" fill="none" stroke="rgba(203,213,225,0.55)" strokeWidth="1.6" strokeLinecap="round" />
      {/* body */}
      <path d={BODY} fill={color} />
      <g clipPath="url(#balloonBody)">
        {/* hard shadow tone on the away side */}
        <path d="M70 0 C104 30 100 92 54 116 L100 140 L100 0 Z" fill={shade(color, -0.32)} />
        {/* hard light tone on the top */}
        <path d="M14 46 C16 22 34 10 52 10 C40 16 30 30 28 48 Z" fill={shade(color, 0.32)} />
      </g>
      {/* specular streak + glint */}
      <path d="M26 40 C28 28 36 20 46 17" fill="none" stroke="#fff" strokeOpacity="0.9" strokeWidth="4.5" strokeLinecap="round" />
      <circle cx="58" cy="17" r="2.6" fill="#fff" fillOpacity="0.85" />
      {/* rim light on the lit edge */}
      <path d="M12 60 C10 40 20 20 38 11" fill="none" stroke="#fff" strokeOpacity="0.35" strokeWidth="1.4" strokeLinecap="round" />
      <path d={BODY} fill="none" stroke={OUTLINE} strokeWidth="2.8" strokeLinejoin="round" />
      {/* knot */}
      <path d="M45 110 L55 110 L52.5 117 L47.5 117 Z" fill={shade(color, -0.2)} stroke={OUTLINE} strokeWidth="2.2" strokeLinejoin="round" />
    </svg>
  );
}

/** Pop: a crisp jagged burst in the balloon colour that snaps open and fades, leaving the knot and string. */
function BurstArt({ color }) {
  const pts = Array.from({ length: 16 }, (_, i) => {
    const a = (i / 16) * Math.PI * 2;
    const r = i % 2 ? 22 : 46;
    return `${50 + Math.cos(a) * r},${58 + Math.sin(a) * r}`;
  }).join(' ');
  return (
    <svg viewBox="0 0 100 140" className="h-full w-auto overflow-visible" aria-hidden>
      <path d="M50 116 C44 124 56 130 50 139" fill="none" stroke="rgba(203,213,225,0.55)" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M45 110 L55 110 L52.5 117 L47.5 117 Z" fill={shade(color, -0.2)} stroke={OUTLINE} strokeWidth="2.2" strokeLinejoin="round" />
      <motion.g
        initial={{ scale: 0.55, opacity: 1 }}
        animate={{ scale: 1.1, opacity: 0 }}
        transition={{ duration: 0.45, ease: 'easeOut' }}
        style={{ transformOrigin: '50px 58px', transformBox: 'view-box' }}
      >
        <polygon points={pts} fill={color} stroke={OUTLINE} strokeWidth="2.5" strokeLinejoin="round" />
        <polygon points={pts} fill="#fff" fillOpacity="0.35" transform="translate(50 58) scale(0.45) translate(-50 -58)" />
      </motion.g>
    </svg>
  );
}

/**
 * Center stage: solid glossy surface, the balloon and its live multiplier.
 * No HUD panels or result text (the result popup reports the outcome).
 * Display only; all values arrive as props from the page.
 *   progress  0-1 inflation toward the target (drives size)
 *   shrink    phones/tablets scroll state from useShrinkingStage
 */
export default function BalloonStage({ large = false, shrink, multiplier, progress, color, popped, active }) {
  const shrinking = !!shrink?.active;
  const sp = shrinking ? shrink.progress : 0;
  const heightClass = shrinking ? 'h-full' : large ? 'h-[34dvh] sm:h-[40dvh] md:h-[48dvh] lg:h-[60dvh]' : STAGE_H;
  const size = 0.55 + Math.min(Math.max(progress, 0), 1) * 0.45; // balloon grows 55% -> 100% of its box

  // Compact (sticky) layout: multiplier on the left, balloon on the right, both vertically centred.
  const balloonBox = {
    left: `${lerp(0, 52, sp)}%`, right: 0,
    top: `${lerp(5, 8, sp)}%`, bottom: `${lerp(24, 8, sp)}%`,
  };
  const readout = {
    left: `calc(${lerp(50, 0, sp)}% + ${lerp(0, 14, sp)}px)`,
    top: `calc(${lerp(100, 50, sp)}% - ${lerp(12, 0, sp)}px)`,
    transform: `translate(${lerp(-50, 0, sp)}%, ${lerp(-100, -50, sp)}%)`,
    fontSize: `${lerp(30, 22, sp)}px`,
  };

  return (
    <div
      data-game-console
      style={sp > 0 ? { borderRadius: Math.round(lerp(16, 14, sp)) } : undefined}
      className={`relative rounded-2xl overflow-hidden border border-white/10 shrink-0 ${shrinking ? 'h-full' : ''}`}
    >
      <div className={`relative bg-dark-600 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] ${heightClass}`}>
        <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-1/2 bg-gradient-to-b from-white/[0.06] to-transparent" />

        <div className="absolute flex items-end justify-center" style={balloonBox}>
          <div className="h-full flex items-end justify-center" style={{ transform: `scale(${size})`, transformOrigin: '50% 100%', transition: 'transform 80ms linear' }}>
            <AnimatePresence mode="wait" initial={false}>
              <motion.div key={popped ? 'burst' : 'balloon'} className="h-full" initial={{ opacity: popped ? 1 : 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }}>
                {popped ? <BurstArt color={color} /> : <BalloonArt color={color} />}
              </motion.div>
            </AnimatePresence>
          </div>
        </div>

        {/* live multiplier: the key readout, brightest thing on the stage */}
        <div className="absolute z-10 pointer-events-none" style={readout} aria-live="off">
          <span className={`block font-black tabular-nums leading-none font-['Orbitron',sans-serif] ${popped ? 'text-rose-400' : active ? 'text-white' : 'text-gray-400'}`}>
            {multiplier.toFixed(2)}x
          </span>
        </div>
      </div>
    </div>
  );
}
