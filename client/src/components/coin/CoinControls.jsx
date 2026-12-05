import CoinBadge from './CoinBadge';
import { BetPanel, AutoPanel, deckPanel, KEY, KEY_ON, KEY_ON_SLATE } from '../gameShell/DeckPanels';

/**
 * Bottom dual-action control deck: Bet panel (left) + Side/Auto panel (right).
 * Stacks on mobile. Tap-to-bet: tapping Heads/Tails flips (or starts auto-flip).
 */
export function CoinControls({
  amount, setAmount, balance, busy, onTap,
  prediction, onPick, onStopAuto, onStartAuto,
  autoEnabled, setAutoEnabled, autoRounds, setAutoRounds, stopProfit, setStopProfit, autoRunning, autoLeft,
}) {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-1 gap-2">
      <BetPanel amount={amount} setAmount={setAmount} balance={balance} busy={busy} onTap={onTap} />

      {/* Side + Auto panel */}
      <div className={deckPanel}>
        <div className="grid grid-cols-2 gap-2 mb-3">
          {[
            { id: 'heads', name: 'Heads' },
            { id: 'tails', name: 'Tails' },
          ].map(({ id, name }) => (
            <button
              key={id}
              type="button"
              disabled={busy}
              onClick={() => onPick(id)}
              aria-pressed={prediction === id}
              className={`h-12 rounded-xl flex items-center justify-center gap-2 text-sm font-extrabold tracking-wide ${prediction === id ? (id === 'heads' ? KEY_ON : KEY_ON_SLATE) : KEY}`}
            >
              <CoinBadge side={id} className="w-7 h-7 text-[28px]" /> {name}
            </button>
          ))}
        </div>
        <AutoPanel
          title="Auto-flip"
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
          startHint="Pick a side to start"
          busy={busy}
        />
      </div>
    </div>
  );
}
