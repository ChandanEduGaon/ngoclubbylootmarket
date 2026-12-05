import { FiRefreshCw, FiSquare } from '../../icons/fi';
import { BetPanel, AutoPanel, deckPanel, PRIMARY, DANGER } from '../gameShell/DeckPanels';

/**
 * Control deck: Bet panel + Spin/Auto panel (side by side on tablets, stacked in the
 * desktop controls column). Lucky Spin has no choice to tap, so its one action (Spin) is a
 * single button here; tapping the wheel does the same. No separate CTA row or pinned bar.
 */
export default function SpinControls({
  amount, setAmount, balance, busy, onTap,
  onSpin, onStopAuto,
  autoEnabled, setAutoEnabled, autoRounds, setAutoRounds, stopProfit, setStopProfit, autoRunning, autoLeft,
}) {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-1 gap-2">
      <BetPanel amount={amount} setAmount={setAmount} balance={balance} busy={busy} onTap={onTap} />

      {/* Spin + Auto panel */}
      <div className={deckPanel}>
        {autoRunning ? (
          <button
            type="button"
            onClick={onStopAuto}
            className={`w-full h-12 mb-3 rounded-xl text-sm tracking-wide inline-flex items-center justify-center gap-2 ${DANGER}`}
          >
            <FiSquare className="w-3.5 h-3.5 fill-current" />
            Stop Auto{autoLeft > 0 ? ` · ${autoLeft} left` : ''}
          </button>
        ) : (
          <button
            type="button"
            onClick={onSpin}
            disabled={busy}
            className={`w-full h-12 mb-3 rounded-xl text-sm tracking-wide inline-flex items-center justify-center gap-2 ${PRIMARY}`}
          >
            <FiRefreshCw className="w-4 h-4" />
            {busy ? 'Spinning…' : autoEnabled ? 'Start Auto' : 'Spin'}
          </button>
        )}

        {/* the big button above is the Stop here, so no onStopAuto */}
        <AutoPanel
          title="Auto-spin"
          autoEnabled={autoEnabled}
          setAutoEnabled={setAutoEnabled}
          autoRounds={autoRounds}
          setAutoRounds={setAutoRounds}
          stopProfit={stopProfit}
          setStopProfit={setStopProfit}
          autoRunning={autoRunning}
          autoLeft={autoLeft}
        />
      </div>
    </div>
  );
}
