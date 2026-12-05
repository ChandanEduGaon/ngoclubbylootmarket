import { FiCrosshair, FiSquare } from '../../icons/fi';
import { BetPanel, AutoPanel, deckPanel, PRIMARY, DANGER } from '../gameShell/DeckPanels';

/**
 * Control deck: Bet panel (left) + Shoot/Auto panel (right). Stacks on mobile.
 * The game has no choice to tap, so its one action (Shoot) is a single button here:
 * one tap shoots at the current bet (or starts auto). No separate CTA row or pinned bar.
 */
export default function ArrowControls({
  amount, setAmount, balance, busy, onTap,
  onShoot, onStopAuto,
  autoEnabled, setAutoEnabled, autoRounds, setAutoRounds, stopProfit, setStopProfit, autoRunning, autoLeft,
}) {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-1 gap-2">
      <BetPanel amount={amount} setAmount={setAmount} balance={balance} busy={busy} onTap={onTap} />

      {/* Shoot + Auto panel */}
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
            onClick={onShoot}
            disabled={busy}
            className={`w-full h-12 mb-3 rounded-xl text-sm tracking-wide inline-flex items-center justify-center gap-2 ${PRIMARY}`}
          >
            <FiCrosshair className="w-4 h-4" />
            {busy ? 'Shooting…' : autoEnabled ? 'Start Auto' : 'Shoot'}
          </button>
        )}

        {/* the big button above is the Stop here, so no onStopAuto */}
        <AutoPanel
          title="Auto-shoot"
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
