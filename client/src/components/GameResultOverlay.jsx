import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { useCurrency } from '../contexts/CurrencyContext';

// Win / loss result card, shared by every game (see CLAUDE.md "win/lose result popup").
// Just two things: the multiplier, large, and the amount under a short divider, on a dark card with
// a coloured border: green for a win, red for a loss. No title, verdict text, particles or spotlight.
//
// Props:
//   result: { isWin, winAmount, betAmount, multiplier } | null   (other fields are ignored)
//   show: boolean
//   onClose: () => void
//   autoCloseMs?: number (default 3000)
//   title?: kept for compatibility; not shown
//
// Placement: inside the game's play area (`data-game-console`) when there is one, so the controls
// stay usable; otherwise centred on the screen. Tap anywhere on it to close; it also closes by itself.

// Result colours: solid text, a slightly softer shade for the × sign, the accent, the coin and a
// faint wash for the stub. No glows.
const WIN = { text: '#4ade80', soft: '#86efac', accent: '#22c55e', coin: '#22c55e', coinRing: '#16a34a', wash: 'rgba(34,197,94,0.10)' };
const LOSS = { text: '#f87171', soft: '#fca5a5', accent: '#ef4444', coin: '#ef4444', coinRing: '#dc2626', wash: 'rgba(239,68,68,0.10)' };
const TEAR_Y = 78;  // px from the card top to the tear line
const NOTCH_R = 8;  // radius of the side notches

/** Currency coin: flat solid disc with a fine inner ring and a heavy dark symbol: clean and legible. */
function CurrencyCoin({ symbol, c }) {
  return (
    <span
      aria-hidden
      className="shrink-0 w-5 h-5 rounded-full flex items-center justify-center"
      style={{ background: c.coin, boxShadow: `inset 0 0 0 1.5px ${c.coinRing}, inset 0 1px 0 1.5px rgba(255,255,255,0.25)` }}
    >
      <span className="text-[11px] leading-none font-extrabold text-dark-900">{symbol}</span>
    </span>
  );
}

const num = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : 0; };

function ResultCard({ result }) {
  const { formatCurrency, selectedCurrency } = useCurrency();
  const isWin = !!result.isWin;
  const c = isWin ? WIN : LOSS;
  const bet = num(result.betAmount);
  const win = num(result.winAmount);
  const mult = isWin ? (num(result.multiplier) || (bet > 0 ? win / bet : 0)) : 0;
  const amount = isWin ? win : bet;
  const symbol = selectedCurrency?.symbol || '₹';

  // Ticket stub: a fine accent line on top, the multiplier, a dotted perforation with a notch cut into
  // each side (CSS mask: real cut-outs), then the amount on a darker stub.
  const notch = `radial-gradient(circle at 0 ${TEAR_Y}px, transparent ${NOTCH_R}px, #000 ${NOTCH_R + 0.5}px), radial-gradient(circle at 100% ${TEAR_Y}px, transparent ${NOTCH_R}px, #000 ${NOTCH_R + 0.5}px)`;
  return (
    <motion.div
      initial={{ y: 10, scale: 0.97, opacity: 0 }}
      animate={{ y: 0, scale: 1, opacity: 1 }}
      exit={{ y: 6, opacity: 0 }}
      transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
      role="status"
      aria-label={`${isWin ? 'Win' : 'Loss'}: ${mult.toFixed(2)} times, ${formatCurrency(amount)}`}
      className="relative w-[220px] max-w-[82%] antialiased [backface-visibility:hidden]"
    >
      {/* shadow on its own layer (a CSS filter on the card would blur its text) */}
      <div aria-hidden className="absolute inset-0 rounded-[14px] shadow-[0_12px_28px_-6px_rgba(0,0,0,0.6),0_2px_6px_rgba(0,0,0,0.35)]" />
      <div
        className="relative rounded-[14px] overflow-hidden bg-dark-400 text-center"
        style={{ maskImage: notch, WebkitMaskImage: notch, maskComposite: 'intersect', WebkitMaskComposite: 'source-in' }}
      >
        {/* hairline frame + glossy sheen + a soft wash of the result colour from the top */}
        <div aria-hidden className="pointer-events-none absolute inset-0 rounded-[14px] shadow-[inset_0_0_0_1px_rgba(255,255,255,0.07)]" />
        <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0" style={{ height: TEAR_Y, background: `radial-gradient(120% 90% at 50% 0%, ${c.wash}, transparent 70%), linear-gradient(180deg, rgba(255,255,255,0.05), transparent)` }} />
        {/* fine accent line, fading at both ends */}
        <div aria-hidden className="absolute inset-x-0 top-0 h-[2px]" style={{ background: `linear-gradient(90deg, transparent, ${c.accent} 22%, ${c.accent} 78%, transparent)` }} />

        {/* multiplier */}
        <div className="relative flex items-center justify-center" style={{ height: TEAR_Y }}>
          <p className="leading-none tabular-nums tracking-[-0.03em]" style={{ color: c.text }}>
            <span className="text-[36px] font-extrabold">{mult.toFixed(2)}</span>
            <span className="ml-1 text-[22px] font-bold align-[0.32em]" style={{ color: c.soft }}>×</span>
          </p>
        </div>

        {/* dotted perforation between the notches */}
        <div
          aria-hidden
          className="absolute h-[2px]"
          style={{
            top: TEAR_Y - 1,
            left: NOTCH_R + 5,
            right: NOTCH_R + 5,
            backgroundImage: 'radial-gradient(circle, rgba(148,163,184,0.45) 1px, transparent 1.4px)',
            backgroundSize: '7px 2px',
            backgroundRepeat: 'repeat-x',
          }}
        />

        {/* amount stub */}
        <div className="relative flex items-center justify-center gap-2 min-w-0 px-4 h-11 bg-dark-500/70">
          <span className="min-w-0 truncate text-[15px] font-bold tabular-nums tracking-[-0.01em]" style={{ color: c.text }}>
            {isWin ? '+' : '−'}{formatCurrency(amount)}
          </span>
          <CurrencyCoin symbol={symbol} c={c} />
        </div>
      </div>
    </motion.div>
  );
}

function GameResultOverlay({ result, show, onClose, autoCloseMs = 3000 }) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const [consoleEl, setConsoleEl] = useState(null);
  useLayoutEffect(() => {
    if (show) setConsoleEl(document.querySelector('[data-game-console]'));
  }, [show]);

  // Close by itself; keyed on the result's data so parent re-renders don't restart the timer.
  const fingerprint = show && result
    ? `${result.isWin ? 1 : 0}|${result.betAmount ?? ''}|${result.winAmount ?? ''}|${result.result ?? ''}|${result.multiplier ?? ''}`
    : '';
  useEffect(() => {
    if (!fingerprint) return undefined;
    const id = setTimeout(() => onCloseRef.current?.(), Math.max(1200, autoCloseMs || 3000));
    return () => clearTimeout(id);
  }, [fingerprint, autoCloseMs]);

  const contained = !!consoleEl;
  const body = (
    <AnimatePresence>
      {show && result && (
        <motion.div
          key="game-result"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={() => onClose?.()}
          className={`${contained ? 'absolute z-30' : 'fixed z-50 !mt-0'} inset-0 flex items-center justify-center cursor-pointer`}
        >
          <div className="absolute inset-0 bg-dark-900/30" />
          <ResultCard result={result} />
        </motion.div>
      )}
    </AnimatePresence>
  );
  return contained ? createPortal(body, consoleEl) : body;
}

export default GameResultOverlay;
