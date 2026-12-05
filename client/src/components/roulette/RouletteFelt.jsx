import { memo, useCallback, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { getPosition, insideHotspots, numberAt, numberColor, formatChip } from '../../utils/rouletteRules';

/**
 * The betting layout (the game's tap-to-bet choices). Tapping a number, an outside box or the line
 * between numbers (split / street / corner / six line) adds the selected chip there.
 *
 *   variant 'horizontal'  tablets and desktop: zero on the left, 12 × 3 numbers, outside bets below
 *   variant 'vertical'    phones: zero on top, 12 rows of 3, outside bets down the left
 *
 * Cells are <button>s; the site-wide 15px button corner rule is overridden with inline radii.
 */

const HOTSPOTS = insideHotspots();
const HOTSPOT_POS = Object.fromEntries(HOTSPOTS.map((h) => [h.key, h]));
const OUTSIDE = [
  { key: 'low', label: '1–18' },
  { key: 'even', label: 'Even' },
  { key: 'red', label: 'Red' },
  { key: 'black', label: 'Black' },
  { key: 'odd', label: 'Odd' },
  { key: 'high', label: '19–36' },
];
const INSIDE_TYPES = new Set(['straight', 'split', 'street', 'trio', 'corner', 'basket', 'line']);

// Chip colours by denomination (a stack shows the largest chip it holds).
export const CHIP_COLORS = {
  5: { face: '#64748b', edge: '#334155', ink: '#fff' },
  10: { face: '#0284c7', edge: '#075985', ink: '#fff' },
  25: { face: '#16a34a', edge: '#14532d', ink: '#fff' },
  100: { face: '#1e293b', edge: '#020617', ink: '#fff' },
  500: { face: '#d97706', edge: '#7c2d12', ink: '#1c1917' },
  1000: { face: '#e11d48', edge: '#881337', ink: '#fff' },
};
const chipColorFor = (amount) => {
  let v = 5;
  for (const c of [5, 10, 25, 100, 500, 1000]) if (c <= amount) v = c;
  return CHIP_COLORS[v];
};

/** A flat casino chip: solid face, dashed edge inserts, value in the middle. */
export function Chip({ amount, value, size = 28, label, dim = false, glow = false }) {
  const c = value != null ? CHIP_COLORS[value] || CHIP_COLORS[5] : chipColorFor(amount);
  return (
    <span
      className="relative grid shrink-0 place-items-center rounded-full font-extrabold tabular-nums leading-none"
      style={{
        width: size,
        height: size,
        fontSize: Math.max(8, Math.round(size * 0.32)),
        color: c.ink,
        background: `radial-gradient(circle at 50% 50%, ${c.face} 0 54%, ${c.edge} 55% 60%, ${c.face} 61%)`,
        boxShadow: `inset 0 0 0 ${Math.max(2, Math.round(size * 0.09))}px rgba(255,255,255,0.55), inset 0 1px 0 rgba(255,255,255,0.35), 0 2px 0 ${c.edge}, 0 3px 6px rgba(0,0,0,0.45)`,
        outline: glow ? '2px solid #4ade80' : undefined,
        outlineOffset: 1,
        opacity: dim ? 0.35 : 1,
        transition: 'opacity 400ms ease',
      }}
    >
      {label ?? formatChip(value ?? amount)}
    </span>
  );
}

function PlacedChip({ amount, size, state, style }) {
  // The outer span centres the chip on its anchor; the inner one pops (framer-motion writes its
  // own transform, which would replace a translate on the same element).
  return (
    <span className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-1/2" style={style}>
      <motion.span
        key={amount}
        className="block"
        initial={{ scale: 1.35, y: -6 }}
        animate={{ scale: 1, y: 0 }}
        transition={{ type: 'spring', stiffness: 520, damping: 18 }}
      >
        <Chip amount={amount} size={size} dim={state === 'lost'} glow={state === 'won'} />
      </motion.span>
    </span>
  );
}

const NUM_BG = {
  red: 'linear-gradient(180deg,#e2414b,#b91c26)',
  black: 'linear-gradient(180deg,#243442,#0b141c)',
  green: 'linear-gradient(180deg,#22c55e,#15803d)',
};

const SIZES = {
  horizontal: { row: 'clamp(38px, 5vh, 52px)', sub: 'clamp(32px, 4.2vh, 42px)', disc: 'clamp(24px, 3.4vh, 32px)', chip: 26, chipSmall: 22, shape: { v: [14, 28], h: [28, 14], dot: [18, 18] }, font: 'text-[13px]', label: 'text-[11px]' },
  vertical: { row: 'clamp(30px, 4.3svh, 40px)', sub: 'clamp(30px, 4.3svh, 40px)', zero: 'clamp(34px, 5svh, 44px)', disc: 'clamp(23px, 3.4svh, 29px)', chip: 24, chipSmall: 20, shape: { v: [22, 14], h: [14, 22], dot: [16, 16] }, font: 'text-[12px]', label: 'text-[10.5px]' },
};

function Felt({ variant = 'horizontal', bets, onPlace, locked, result }) {
  const V = variant === 'vertical';
  const P = SIZES[variant];
  const [hover, setHover] = useState(null);
  const hoverSet = useMemo(() => new Set(hover || []), [hover]);
  const onHover = useCallback((nums) => setHover(locked ? null : nums), [locked]);
  const showResult = result != null;

  const tf = (x, y) => (V ? { left: 1 - y, top: x } : { left: x, top: y });
  const straightXY = (n) => {
    const c = Math.floor((n - 1) / 3);
    const r = 3 - (n - 3 * c);
    return { x: (c + 0.5) / 12, y: (r + 0.5) / 3 };
  };

  const area = {
    grid: V
      ? { gridTemplateColumns: 'minmax(0,0.8fr) minmax(0,0.8fr) repeat(3,minmax(0,1fr))', gridTemplateRows: `${P.zero} repeat(12, ${P.row}) ${P.sub}` }
      : { gridTemplateColumns: 'minmax(34px,1.1fr) repeat(12,minmax(30px,1fr)) minmax(36px,1fr)', gridTemplateRows: `repeat(3, ${P.row}) ${P.sub} ${P.sub}` },
    zero: V ? { gridColumn: '3 / 6', gridRow: '1', borderRadius: '50% 50% 6px 6px / 70% 70% 6px 6px' } : { gridColumn: '1', gridRow: '1 / 4', borderRadius: '45% 6px 6px 45% / 50% 6px 6px 50%' },
    number: (n) => {
      if (V) return { gridColumn: 3 + ((n - 1) % 3), gridRow: 2 + Math.floor((n - 1) / 3) };
      const c = Math.floor((n - 1) / 3);
      return { gridColumn: c + 2, gridRow: 3 - (n - 3 * c) + 1 };
    },
    column: (col) => (V ? { gridColumn: 2 + col, gridRow: 14 } : { gridColumn: 14, gridRow: 4 - col }),
    dozen: (d) => (V ? { gridColumn: 2, gridRow: `${2 + (d - 1) * 4} / span 4` } : { gridColumn: `${2 + (d - 1) * 4} / span 4`, gridRow: 4 }),
    outside: (i) => (V ? { gridColumn: 1, gridRow: `${2 + i * 2} / span 2` } : { gridColumn: `${2 + i * 2} / span 2`, gridRow: 5 }),
    overlay: V ? { gridColumn: '3 / 6', gridRow: '2 / 14' } : { gridColumn: '2 / 14', gridRow: '1 / 4' },
  };
  const sideText = V ? '[writing-mode:vertical-rl] rotate-180' : '';
  const chipState = (key) => (!showResult ? 'idle' : getPosition(key)?.numbers.includes(result) ? 'won' : 'lost');
  const center = { left: '50%', top: '50%' };

  const cell = ({ key, betKey, style, children, chipSize = P.chipSmall, isNumber }) => {
    const pos = getPosition(betKey);
    const nums = pos.numbers;
    const hovered = !locked && hover && (isNumber ? hoverSet.has(nums[0]) : nums.length === hover.length && nums.every((n) => hoverSet.has(n)));
    const winning = showResult && nums.includes(result);
    return (
      <button
        key={key ?? betKey}
        type="button"
        aria-label={`${pos.label}, pays ${pos.payout} to 1`}
        title={`${pos.label} · ${pos.payout}:1`}
        disabled={locked}
        onClick={() => onPlace(betKey)}
        onPointerEnter={() => onHover(nums)}
        onPointerLeave={() => onHover(null)}
        className={`relative grid place-items-center border border-white/[0.09] transition-colors disabled:cursor-default ${
          winning ? 'bg-accent/25' : hovered ? 'bg-white/[0.12]' : 'bg-dark-400 hover:bg-white/[0.08]'
        }`}
        style={{ borderRadius: 6, margin: 1, boxShadow: winning ? 'inset 0 0 0 2px #4ade80' : 'inset 0 1px 0 rgba(255,255,255,0.05)', ...style }}
      >
        {children}
        {bets[betKey] ? <PlacedChip amount={bets[betKey]} size={chipSize} state={chipState(betKey)} style={center} /> : null}
      </button>
    );
  };

  const numbers = [];
  for (let c = 0; c < 12; c++) for (let r = 0; r < 3; r++) numbers.push(numberAt(c, r));
  const insideChips = Object.keys(bets).filter((k) => k !== 'straight:0' && INSIDE_TYPES.has(k.split(':')[0]));

  const disc = (n, extra = 0) => (
    <span
      className={`grid place-items-center rounded-full font-bold text-white tabular-nums ${P.font}`}
      style={{
        width: `calc(${P.disc} + ${extra}px)`,
        height: `calc(${P.disc} + ${extra}px)`,
        background: NUM_BG[numberColor(n)],
        boxShadow: showResult && n === result ? '0 0 0 2px #fff' : 'inset 0 1px 0 rgba(255,255,255,0.25), inset 0 -2px 3px rgba(0,0,0,0.35)',
      }}
    >
      {n}
    </span>
  );

  return (
    <div className="relative grid select-none" style={area.grid} onPointerLeave={() => setHover(null)}>
      {cell({ betKey: 'straight:0', style: area.zero, chipSize: P.chip, isNumber: true, children: disc(0, 4) })}

      {numbers.map((n) => (
        cell({ betKey: `straight:${n}`, style: area.number(n), isNumber: true, children: disc(n) })
      ))}

      {[3, 2, 1].map((col) => (
        cell({ betKey: `column:${col}`, style: area.column(col), children: <span className={`font-bold tracking-wider text-gray-200 ${P.label}`}>2:1</span> })
      ))}

      {[1, 2, 3].map((d) => (
        cell({ betKey: `dozen:${d}`, style: area.dozen(d), children: <span className={`whitespace-nowrap font-bold uppercase tracking-wider text-gray-200 ${P.label} ${sideText}`}>{['1st', '2nd', '3rd'][d - 1]} 12</span> })
      ))}

      {OUTSIDE.map((o, i) => (
        cell({ betKey: o.key, style: area.outside(i), children: o.key === 'red' || o.key === 'black' ? (
            <span className="block rotate-45" style={{ width: V ? 14 : 18, height: V ? 14 : 18, borderRadius: 3, background: NUM_BG[o.key], boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.35)' }} />
          ) : (
            <span className={`whitespace-nowrap font-bold uppercase tracking-wider text-gray-200 ${P.label} ${sideText}`}>{o.label}</span>
          ) })
      ))}

      {/* inside-bet hotspots on the lines between numbers, and their chips */}
      <div className="pointer-events-none relative z-[4]" style={area.overlay}>
        {!locked && HOTSPOTS.map((h) => {
          const pos = getPosition(h.key);
          const p = tf(h.x, h.y);
          const [w, hh] = P.shape[h.shape];
          return (
            <button
              key={h.key}
              type="button"
              aria-label={`${pos.label}, pays ${pos.payout} to 1`}
              title={`${pos.label} · ${pos.payout}:1`}
              onClick={() => onPlace(h.key)}
              onPointerEnter={() => setHover(pos.numbers)}
              onPointerLeave={() => setHover(null)}
              className="group pointer-events-auto absolute z-[5] -translate-x-1/2 -translate-y-1/2 rounded-full"
              style={{ left: `${p.left * 100}%`, top: `${p.top * 100}%`, width: w, height: hh }}
            >
              <span className="absolute inset-[28%] rounded-full transition-colors group-hover:bg-accent/70" />
            </button>
          );
        })}
        {insideChips.map((key) => {
          const xy = key.startsWith('straight:') ? straightXY(Number(key.split(':')[1])) : HOTSPOT_POS[key];
          if (!xy) return null;
          const p = tf(xy.x, xy.y);
          return (
            <PlacedChip key={key} amount={bets[key]} state={chipState(key)} size={key.startsWith('straight') ? P.chip : P.chipSmall}
              style={{ left: `${p.left * 100}%`, top: `${p.top * 100}%` }} />
          );
        })}
      </div>
    </div>
  );
}

export default memo(Felt);
