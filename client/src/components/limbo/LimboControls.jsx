import { useState } from 'react';
import { FiArrowRight } from '../../icons/fi';
import { BetPanel, AutoPanel, deckPanel, deckLabel, deckLabelRow, KEY, KEY_ON, PRIMARY, WELL, WELL_INPUT } from '../gameShell/DeckPanels';
import { LIMBO_MIN_TARGET, LIMBO_MAX_TARGET } from '../../utils/demoGame';

export const TARGETS = [1.5, 2, 3, 5, 10, 50];
const HOUSE = 0.97; // matches the server: P(result >= m) = 0.97 / m

/** Win chance of a target, as the server computes it. */
export const winChance = (t) => Math.min(100, (HOUSE / t) * 100);

/**
 * Control deck: Bet panel + Target/Auto panel. Tap-to-bet: tapping a target plays right away at
 * the current bet (with Auto on it only selects; Start Auto runs it). Custom target: type + arrow.
 */
export default function LimboControls({
  amount, setAmount, balance, busy, onTap,
  target, onPick, onStopAuto, onStartAuto,
  autoEnabled, setAutoEnabled, autoRounds, setAutoRounds, stopProfit, setStopProfit, autoRunning, autoLeft,
}) {
  const [custom, setCustom] = useState('');
  const customValue = parseFloat(custom);
  const customValid = customValue >= LIMBO_MIN_TARGET && customValue <= LIMBO_MAX_TARGET;

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-1 gap-2">
      <BetPanel amount={amount} setAmount={setAmount} balance={balance} busy={busy} onTap={onTap} />

      <div className={deckPanel}>
        <div className={deckLabelRow}>
          <p className={deckLabel}>Target multiplier</p>
          <p className="text-[11px] text-gray-400">
            Win chance <b className="text-gray-100 font-bold tabular-nums">{target != null ? `${winChance(target).toFixed(2)}%` : '–'}</b>
          </p>
        </div>
        <div className="grid grid-cols-6 gap-1.5 mb-2">
          {TARGETS.map((t) => (
            <button
              key={t}
              type="button"
              disabled={busy}
              onClick={() => onPick(t)}
              aria-pressed={target === t}
              aria-label={autoEnabled ? `Select ${t}x for auto` : `Play at ${t}x`}
              className={`h-11 rounded-xl text-[13px] font-extrabold tabular-nums ${target === t ? KEY_ON : KEY}`}
            >
              {t}x
            </button>
          ))}
        </div>
        {/* custom target: type a value, tap the arrow (or Enter) to play */}
        <form
          className={`${WELL} h-11 p-1 pl-3 gap-2 mb-3`}
          onSubmit={(e) => { e.preventDefault(); if (customValid && !busy) onPick(Math.round(customValue * 100) / 100); }}
        >
          <input
            type="number"
            inputMode="decimal"
            min={LIMBO_MIN_TARGET}
            max={LIMBO_MAX_TARGET}
            step="0.01"
            value={custom}
            onChange={(e) => setCustom(e.target.value)}
            disabled={busy}
            placeholder={`Custom ${LIMBO_MIN_TARGET}x – ${LIMBO_MAX_TARGET}x`}
            aria-label="Custom target multiplier"
            className={`${WELL_INPUT} text-sm`}
          />
          <span className="text-gray-500 text-sm font-bold">x</span>
          <button
            type="submit"
            disabled={busy || !customValid}
            aria-label={autoEnabled ? 'Select custom target for auto' : 'Play at custom target'}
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
