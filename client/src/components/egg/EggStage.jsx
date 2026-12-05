import { motion } from 'framer-motion';
import { lerp } from '../gameShell/CollapsingStage';

// Stage height in px on phones/tablets; must match STAGE_H below.
export const eggStageHeight = (w, vh) => (w < 640 ? 240 : w < 768 ? 256 : w < 1024 ? Math.min(640, Math.max(288, vh * 0.4)) : Math.min(576, Math.max(320, vh * 0.55)));
const STAGE_H = 'h-60 sm:h-64 md:h-[clamp(18rem,40dvh,40rem)] lg:h-[clamp(20rem,55dvh,36rem)]';

export const EGG_COUNT = 6;
const OUTLINE = 'rgba(14,13,28,0.9)';

// Pastel shells harmonised with the app palette: base, hard shadow tone, light tone, speckle.
const SHELLS = [
  { base: '#f3e7cf', shadow: '#d9c7a3', light: '#fff8ea', dot: '#c9b48a' },
  { base: '#d3e3ef', shadow: '#adc4d6', light: '#f0f7fc', dot: '#93adc2' },
  { base: '#d2efdc', shadow: '#a7d6b8', light: '#effbf3', dot: '#86c19c' },
  { base: '#f4d9cc', shadow: '#dcb4a2', light: '#fff1ea', dot: '#c99c88' },
  { base: '#e5e9ee', shadow: '#c1c9d3', light: '#ffffff', dot: '#a4afbb' },
  { base: '#f2eccb', shadow: '#d8cd9c', light: '#fffbe6', dot: '#c4b77d' },
];

const EGG = 'M50 4 C74 4 92 44 92 76 C92 106 73 126 50 126 C27 126 8 106 8 76 C8 44 26 4 50 4 Z';
// zigzag crack line across the middle
const CRACK = 'M8 70 L20 62 L30 72 L42 60 L52 72 L64 60 L74 72 L84 62 L92 70';
const TOP = `M8 70 C8 40 26 4 50 4 C74 4 92 40 92 70 L84 62 L74 72 L64 60 L52 72 L42 60 L30 72 L20 62 Z`;
const BOTTOM = `M8 70 L20 62 L30 72 L42 60 L52 72 L64 60 L74 72 L84 62 L92 70 C92 104 73 126 50 126 C27 126 8 104 8 70 Z`;

function Shell({ s, d, clip }) {
  return (
    <g>
      <path d={d} fill={s.base} />
      <g clipPath={`url(#${clip})`}>
        <path d="M66 0 C100 30 104 110 50 132 L110 132 L110 0 Z" fill={s.shadow} />
        <path d="M16 70 C16 38 30 12 48 8 C34 22 26 44 26 70 Z" fill={s.light} />
        {[[34, 40, 2.4], [60, 30, 1.8], [70, 58, 2.2], [40, 92, 2], [62, 100, 2.6], [24, 78, 1.6]].map(([x, y, r]) => (
          <circle key={`${x}-${y}`} cx={x} cy={y} r={r} fill={s.dot} />
        ))}
      </g>
      <path d="M24 46 C26 32 34 18 44 12" fill="none" stroke="#fff" strokeOpacity="0.9" strokeWidth="4" strokeLinecap="round" />
      <path d={d} fill="none" stroke={OUTLINE} strokeWidth="2.8" strokeLinejoin="round" />
    </g>
  );
}

/** Cel-shaded egg: whole, or cracked open with the revealed multiplier inside. */
function EggArt({ i, cracked, value }) {
  const s = SHELLS[i % SHELLS.length];
  const id = `egg${i}`;
  const win = value > 0;
  return (
    <svg viewBox="0 0 100 130" className="w-full h-full overflow-visible" aria-hidden>
      <defs>
        <clipPath id={`${id}w`}><path d={EGG} /></clipPath>
        <clipPath id={`${id}t`}><path d={TOP} /></clipPath>
        <clipPath id={`${id}b`}><path d={BOTTOM} /></clipPath>
      </defs>
      {!cracked ? (
        <Shell s={s} d={EGG} clip={`${id}w`} />
      ) : (
        <g>
          {/* inside of the shell */}
          <path d={BOTTOM} fill="#041b29" />
          <Shell s={s} d={BOTTOM} clip={`${id}b`} />
          <path d={CRACK} fill="none" stroke={OUTLINE} strokeWidth="2.4" strokeLinejoin="round" />
          {/* the revealed multiplier sits in the open shell */}
          <text
            x="50" y="54" textAnchor="middle" dominantBaseline="central"
            fontSize="26" fontWeight="900"
            fill={win ? '#4ade80' : '#fb7185'} stroke={OUTLINE} strokeWidth="4" paintOrder="stroke"
            style={{ fontFamily: 'Orbitron, Rubik, sans-serif' }}
          >
            {value}x
          </text>
          {/* the top half lifts off and tilts away */}
          <motion.g
            initial={{ x: 0, y: 0, rotate: 0, opacity: 1 }}
            animate={{ x: 16, y: -34, rotate: 24, opacity: 0.95 }}
            transition={{ type: 'spring', stiffness: 260, damping: 18 }}
            style={{ transformOrigin: '92px 70px', transformBox: 'view-box' }}
          >
            <Shell s={s} d={TOP} clip={`${id}t`} />
          </motion.g>
        </g>
      )}
    </svg>
  );
}

/**
 * Center stage: solid glossy surface with six eggs. Tapping an egg hatches it (tap-to-bet).
 * Only the picked egg reveals its multiplier (the server decides only that one); the rest dim.
 * No HUD panels or result text (the result popup reports the outcome).
 *   eggs   [{ cracked, value }] per egg
 *   picked index of the egg in play, or null
 */
export default function EggStage({ large = false, shrink, eggs, picked, busy, onPick, autoEnabled }) {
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

        {/* eggs: 3 x 2 grid at full size, gliding into one row of 6 as the stage compacts.
            Laid out inside a padded area (more room at full size, easing down as it compacts). */}
        <div className="absolute" style={{ inset: `${lerp(40, 8, sp)}px ${lerp(48, 12, sp)}px` }}>
        {eggs.map((egg, i) => {
          const fx = ((i % 3) + 0.5) / 3;
          const fy = (Math.floor(i / 3) + 0.5) / 2;
          const cx = lerp(fx, (i + 0.5) / EGG_COUNT, sp);
          const cy = lerp(fy, 0.5, sp);
          const h = lerp(38, 80, sp); // % of the padded egg area
          const dim = picked !== null && picked !== i;
          return (
            <div
              key={i}
              className="absolute aspect-[100/130] -translate-x-1/2 -translate-y-1/2"
              style={{ left: `${cx * 100}%`, top: `${cy * 100}%`, height: `${h}%`, opacity: dim ? 0.35 : 1, transition: 'opacity 200ms' }}
            >
              <motion.button
                type="button"
                onClick={() => onPick(i)}
                disabled={busy}
                aria-label={autoEnabled ? `Select egg ${i + 1} for auto` : `Hatch egg ${i + 1}`}
                whileHover={!busy ? { y: -4 } : undefined}
                whileTap={!busy ? { scale: 0.95 } : undefined}
                className="w-full h-full disabled:cursor-default"
              >
                <EggArt i={i} cracked={egg.cracked} value={egg.value} />
              </motion.button>
            </div>
          );
        })}
        </div>
      </div>
    </div>
  );
}
