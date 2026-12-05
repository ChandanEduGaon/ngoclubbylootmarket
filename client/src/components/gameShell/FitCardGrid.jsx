import { useEffect, useRef, useState } from 'react';

const LG = '(min-width: 1024px)';
const SM = '(min-width: 640px)';

function useMedia(q) {
  const [on, setOn] = useState(() => window.matchMedia(q).matches);
  useEffect(() => {
    const mq = window.matchMedia(q);
    const f = () => setOn(mq.matches);
    mq.addEventListener?.('change', f);
    return () => mq.removeEventListener?.('change', f);
  }, [q]);
  return on;
}

/**
 * A grid of 5:7 cards that uses all the space it is given.
 * Desktop (lg+): it fills the rest of its flex column (the controls column), and each card is as big
 * as fits both the width and the height left, so the whole grid shows without scrolling.
 * Smaller screens: the cards fill the width (the page scrolls there).
 * Left-aligned. `render(i, cardWidthPx)` draws card i.
 */
export default function FitCardGrid({ count, cols = 13, phoneCols = cols, gap = 4, minCard = 16, render }) {
  const ref = useRef(null);
  const isLg = useMedia(LG);
  const isSm = useMedia(SM);
  const c = isSm ? cols : phoneCols;
  const rows = Math.ceil(count / c);
  const [cw, setCw] = useState(0);

  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const fit = () => {
      const pad = 6; // room for the selected ring / hover lift
      const byW = (el.clientWidth - pad - gap * (c - 1)) / c;
      const byH = isLg && el.clientHeight > 0 ? ((el.clientHeight - pad - gap * (rows - 1)) / rows) * (5 / 7) : Infinity;
      setCw(Math.max(minCard, Math.floor(Math.min(byW, byH))));
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [c, rows, gap, isLg, minCard]);

  return (
    <div ref={ref} className="p-[3px] lg:flex-1 lg:min-h-0 overflow-hidden">
      <div
        className="grid justify-start"
        style={{ gap, gridTemplateColumns: `repeat(${c}, ${cw ? `${cw}px` : 'minmax(0, 1fr)'})` }}
      >
        {Array.from({ length: count }, (_, i) => render(i, cw))}
      </div>
    </div>
  );
}
