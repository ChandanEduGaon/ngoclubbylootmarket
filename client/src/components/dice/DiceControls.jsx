import { BetPanel, AutoPanel, deckPanel, KEY, KEY_ON } from '../gameShell/DeckPanels';
import { DieFace } from './DiceStage';

/**
 * Control deck: Bet panel (left) + Number/Auto panel (right). Stacks on mobile.
 * Tap-to-bet: tapping a number rolls right away at the current bet (or starts auto-roll on it).
 */
export default function DiceControls({
  amount, setAmount, balance, busy, onTap,
  prediction, onPick, onStopAuto, onStartAuto,
  autoEnabled, setAutoEnabled, autoRounds, setAutoRounds, stopProfit, setStopProfit, autoRunning, autoLeft,
}) {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-1 gap-2">
      <BetPanel amount={amount} setAmount={setAmount} balance={balance} busy={busy} onTap={onTap} />

      {/* Number + Auto panel */}
      <div className={deckPanel}>
        <div className="grid grid-cols-6 gap-1.5 mb-3">
          {[1, 2, 3, 4, 5, 6].map(n => {
            const on = prediction === n;
            return (
              <button
                key={n}
                type="button"
                disabled={busy}
                onClick={() => onPick(n)}
                aria-pressed={on}
                aria-label={autoEnabled ? `Select ${n} for auto` : `Roll on ${n}`}
                className={`h-12 rounded-xl flex items-center justify-center ${on ? KEY_ON : KEY}`}
              >
                <DieFace value={n} active={on} className="w-7 h-7 sm:w-8 sm:h-8" />
              </button>
            );
          })}
        </div>
        <AutoPanel
          title="Auto-roll"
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
          canStart={prediction != null}
          startHint="Pick a number to start"
          busy={busy}
        />
      </div>
    </div>
  );
}
