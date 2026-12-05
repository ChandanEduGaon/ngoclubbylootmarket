// Payout values shown right after the game title in the header bar (e.g. Egg Hatch: 0x 0.5x … 15x).
// items: strings, or { label, color } for a coloured swatch (e.g. Arrow Roulette's rings).
// Zero / miss values read dimmer. The row scrolls sideways on narrow screens.
export default function PayoutTags({ items }) {
  if (!items?.length) return null;
  return (
    <div className="flex items-center gap-1 min-w-0 overflow-x-auto scrollbar-hide py-0.5" aria-label="Payouts">
      {items.map((it) => {
        const { label, color } = typeof it === 'string' ? { label: it } : it;
        const dim = label === '0x' || label === 'Miss';
        return (
          <span
            key={label}
            className={`inline-flex items-center gap-1 shrink-0 px-1.5 py-0.5 rounded-md bg-dark-700 border border-white/[0.06] text-[10px] sm:text-[11px] font-semibold tabular-nums ${dim ? 'text-gray-400' : 'text-gray-100'}`}
          >
            {color && <span className="w-2 h-2 rounded-full" style={{ backgroundColor: color }} />}
            {label}
          </span>
        );
      })}
    </div>
  );
}
