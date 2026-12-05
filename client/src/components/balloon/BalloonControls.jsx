import { useState } from 'react';
import { FiArrowRight } from '../../icons/fi';
import { BetPanel, AutoPanel, deckPanel, deckLabel, KEY, KEY_ON, PRIMARY, WELL, WELL_INPUT } from '../gameShell/DeckPanels';

export const TARGETS = [1.5, 2, 3, 5, 10, 25];
export const MIN_TARGET = 1.1;
export const MAX_TARGET = 50;

/**
 * Control deck: Bet panel (left) + Target/Auto panel (right). Stacks on mobile.
 * Tap-to-bet: tapping a target inflates right away at the current bet (or starts auto on it).
 */
export default function BalloonControls({
  amount, setAmount, balance, busy, onTap,
  target, onPick, onStopAuto, onStartAuto,
  autoEnabled, setAutoEnabled, autoRounds, setAutoRounds, stopProfit, setStopProfit, autoRunning, autoLeft,
}) {
  const [custom, setCustom] = useState('');
  const customValue = parseFloat(custom);
  const customValid = customValue >= MIN_TARGET && customValue <= MAX_TARGET;

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-1 gap-2">
      <BetPanel amount={amount} setAmount={setAmount} balance={balance} busy={busy} onTap={onTap} />

      {/* Target + Auto panel */}
      <div className={deckPanel}>
        <p className={`${deckLabel} mb-2`}>Cash-out target</p>
        <div className="grid grid-cols-6 gap-1.5 mb-2">
          {TARGETS.map(t => (
            <button
              key={t}
              type="button"
              disabled={busy}
              onClick={() => onPick(t)}
              aria-pressed={target === t}
              aria-label={autoEnabled ? `Select ${t}x for auto` : `Inflate to ${t}x`}
              className={`h-11 rounded-xl text-[13px] font-extrabold tabular-nums ${target === t ? KEY_ON : KEY}`}
            >
              {t}x
            </button>
          ))}
        </div>
        {/* custom target: type a value, tap the arrow to inflate */}
        <form
          className={`${WELL} h-11 p-1 pl-3 gap-2 mb-3`}
          onSubmit={(e) => { e.preventDefault(); if (customValid && !busy) onPick(Math.round(customValue * 100) / 100); }}
        >
          <input
            type="number"
            inputMode="decimal"
            min={MIN_TARGET}
            max={MAX_TARGET}
            step="0.1"
            value={custom}
            onChange={(e) => setCustom(e.target.value)}
            disabled={busy}
            placeholder={`Custom ${MIN_TARGET}x – ${MAX_TARGET}x`}
            aria-label="Custom cash-out target"
            className={`${WELL_INPUT} text-sm`}
          />
          <span className="text-gray-500 text-sm font-bold">x</span>
          <button
            type="submit"
            disabled={busy || !customValid}
            aria-label={autoEnabled ? "Select custom target for auto" : "Inflate to custom target"}
            className={`h-full w-11 shrink-0 rounded-lg flex items-center justify-center ${PRIMARY}`}
          >
            <FiArrowRight className="w-4 h-4" />
          </button>
        </form>

        <AutoPanel
          autoEnabled={autoEnabled}
          setAutoEnabled={setAutoEnabled}
          autoRounds={autoRounds}
          setAutoRounds={setAutoRounds}
          stopProfit={stopProfit}
          setStopProfit={setStopProfit}
          autoRunning={autoRunning}
          autoLeft={autoLeft}
          onStopAuto={onStopAuto}
          onStartAuto={onStartAuto}
          canStart={target != null}
          startHint="Pick a target to start"
          busy={busy}
        />
      </div>
    </div>
  );
}
