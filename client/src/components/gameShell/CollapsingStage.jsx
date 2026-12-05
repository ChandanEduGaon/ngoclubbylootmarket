import { useEffect, useState } from 'react';

// Phones + tablets (below lg): the stage itself shrinks and sticks while you scroll.
//
// The stage is sticky under the site header. As the page scrolls past it, its
// height drops from `full` to `compact`, and a bottom margin of (full - height)
// keeps the space it took in the page, so nothing below it moves. Inside, the
// game shifts its own elements into a compact row as `progress` goes 0 → 1.
//
//   ref      the stage element (its previous sibling marks where it sits)
//   getFull  (viewportWidth, viewportHeight) → the stage's normal height in px,
//            matching its responsive height classes
export const COMPACT_STAGE = 76;
export const STICKY_GAP = 8; // space between the site header and the pinned stage

// allSizes: also shrink on desktop (lg+), for pages that scroll there too (e.g. Egg Hatch).
export function useShrinkingStage(ref, getFull, enabled = true, compact = COMPACT_STAGE, { allSizes = false } = {}) {
  const [st, setSt] = useState({ active: false, height: 0, full: 0, top: 0, progress: 0 });

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 1023.98px)');
    let raf = 0;
    const off = () => setSt(s => (s.active ? { active: false, height: 0, full: 0, top: 0, progress: 0 } : s));

    const update = () => {
      raf = 0;
      const el = ref.current;
      if (!enabled || !el || (!allSizes && !mq.matches)) { off(); return; }
      const header = document.querySelector('header');
      // Phones hide the site header on game pages and show a floating back
      // button instead: pin the stage just below that button.
      const back = document.querySelector('[data-game-back]');
      const headerBox = header ? header.getBoundingClientRect().height : 64;
      const backRect = back ? back.getBoundingClientRect() : null; // fixed: no offsetParent, so check its size
      const backBox = backRect && backRect.height > 0 ? backRect.bottom : 0;
      const headerH = Math.round(headerBox > 0 ? headerBox : backBox) + STICKY_GAP;
      const full = Math.round(getFull(window.innerWidth, window.innerHeight));
      // where the stage's top would be if it were not sticky
      const prev = el.previousElementSibling;
      const gap = parseFloat(getComputedStyle(el).marginTop) || 0;
      const naturalTop = prev ? prev.getBoundingClientRect().bottom + gap : el.getBoundingClientRect().top;
      const scrolledPast = Math.max(0, headerH - naturalTop);
      const height = Math.round(Math.max(compact, full - scrolledPast));
      const progress = full > compact ? (full - height) / (full - compact) : 0;
      setSt(s => (s.active && s.height === height && s.full === full && s.top === headerH
        ? s : { active: true, height, full, top: headerH, progress }));
    };
    const schedule = () => { if (!raf) raf = requestAnimationFrame(update); };

    update();
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    mq.addEventListener?.('change', schedule);
    return () => {
      if (raf) cancelAnimationFrame(raf);
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      mq.removeEventListener?.('change', schedule);
    };
    // getFull is a stable module-level function in each game
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ref, enabled, compact, allSizes]);

  return st;
}

/** Inline style for the stage element while shrinking is active. */
export function shrinkStyle(st) {
  if (!st.active) return undefined;
  return { position: 'sticky', top: st.top, height: st.height, marginBottom: st.full - st.height, zIndex: 15 };
}

/** px value between a (progress 0) and b (progress 1). */
export const lerp = (a, b, p) => a + (b - a) * p;
