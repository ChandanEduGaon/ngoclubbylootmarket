import { FiRepeat, FiSquare, FiPlay } from '../../icons/fi';
import BetStepper from '../BetStepper';
import { useCurrency } from '../../contexts/CurrencyContext';
import { KEY, KEY_ON, PRIMARY, DANGER, WELL, WELL_INPUT } from './controlStyles';
export { default as PayoutTag } from './PayoutTag';

export { KEY, KEY_ON, KEY_ON_SLATE, PRIMARY, DANGER, WELL, WELL_INPUT } from './controlStyles';

// Shared control-deck design (see CLAUDE.md "Control deck").

export const deckPanel = 'p-1.5 sm:p-2';
export const deckLabel = 'text-[11px] font-semibold uppercase tracking-[0.14em] text-gray-400';
export const deckLabelRow = 'flex items-center justify-between gap-2 mb-2';

const PRESETS = [5, 25, 100, 500, 1000];
const ROUND_OPTIONS = [5, 10, 25, 0]; // 0 = unlimited

/** Small pressable chip (presets, quick adjust, round counts). */
export function Chip({ active, disabled, onClick, children, className = '', ...rest }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={active || undefined}
      {...rest}
      className={`flex-1 min-w-0 h-8 rounded-lg text-xs font-bold tabular-nums ${active ? KEY_ON : KEY} ${className}`}
    >
      {children}
    </button>
  );
}

/** Bet panel: label + balance, stepper well, quick presets, ½ 2× MAX. */
export function BetPanel({ amount, setAmount, balance, busy, onTap }) {
  const { formatCurrency } = useCurrency();
  const max = Math.floor(parseFloat(balance) || 0);
  const set = (v) => { if (!busy) { setAmount(String(v)); onTap?.(); } };
  const cur = parseFloat(amount) || 0;
  return (
    <div className={deckPanel}>
      <div className={deckLabelRow}>
        <p className={deckLabel}>Bet amount</p>
        <p className="text-[11px] text-gray-400">Balance <b className="text-gray-100 font-bold tabular-nums">{formatCurrency(parseFloat(balance) || 0)}</b></p>
      </div>
      <BetStepper amount={amount} setAmount={setAmount} disabled={busy} />
      <div className="grid grid-cols-5 gap-1.5 mb-1.5">
        {PRESETS.map(p => (
          <Chip key={p} disabled={busy} active={amount === String(p)} onClick={() => set(p)}>
            {p >= 1000 ? `${p / 1000}K` : p}
          </Chip>
        ))}
      </div>
      <div className="grid grid-cols-3 gap-1.5">
        <Chip disabled={busy || cur <= 1} onClick={() => set(Math.max(1, Math.floor(cur / 2)))} aria-label="Halve bet">½</Chip>
        <Chip disabled={busy || !cur} onClick={() => set(Math.min(max || Infinity, Math.floor(cur * 2)))} aria-label="Double bet">2×</Chip>
        <Chip disabled={busy || !max} onClick={() => set(max)} active={!!max && amount === String(max)}>MAX</Chip>
      </div>
    </div>
  );
}

/** Premium switch: recessed track, glossy knob. */
export function Switch({ on, onChange, disabled, label }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className={`relative w-11 h-6 rounded-full border transition-colors duration-150 disabled:opacity-50 ${
        on
          ? 'bg-accent border-accent shadow-[inset_0_1px_3px_rgba(0,0,0,0.25)]'
          : 'bg-dark-700 border-white/[0.08] shadow-[inset_0_2px_4px_rgba(0,0,0,0.5)]'
      }`}
    >
      <span
        className={`absolute top-[2px] w-[18px] h-[18px] rounded-full bg-gradient-to-b from-white to-[#d9e0e7] shadow-[0_1px_0_rgba(255,255,255,0.6)_inset,0_2px_4px_rgba(0,0,0,0.45)] transition-[left] duration-150 ${on ? 'left-[22px]' : 'left-[2px]'}`}
      />
    </button>
  );
}

/**
 * Auto-play block: switch; when on, rounds + stop-at-profit + a Start Auto button (tapping a choice
 * only selects it while Auto is on); while running, live status + Stop.
 * onStartAuto: starts the run (omit it when the game's own main button starts auto, e.g. Arrow Roulette).
 * startHint: label shown on the disabled Start button while nothing is selected.
 * children: extra game-specific auto settings, shown under Rounds (e.g. Egg Hatch's egg order).
 */
export function AutoPanel({ title = 'Auto-play', autoEnabled, setAutoEnabled, autoRounds, setAutoRounds, stopProfit, setStopProfit, autoRunning, autoLeft, onStopAuto, onStartAuto, canStart = true, startHint = 'Pick to start', busy = false, children }) {
  const { selectedCurrency } = useCurrency();
  return (
    <div>
      <div className="flex items-center justify-between gap-2">
        <p className={`${deckLabel} inline-flex items-center gap-1.5`}><FiRepeat className="w-3.5 h-3.5" />{title}</p>
        <Switch on={autoEnabled} onChange={setAutoEnabled} disabled={autoRunning} label={title} />
      </div>
      {autoEnabled && (
        <div className="mt-2.5 space-y-2">
          <div>
            <p className="text-[11px] text-gray-400 mb-1.5">Rounds</p>
            <div className="grid grid-cols-4 gap-1.5">
              {ROUND_OPTIONS.map(r => (
                <Chip key={r} disabled={autoRunning} active={autoRounds === r} onClick={() => setAutoRounds(r)}>
                  {r === 0 ? '∞' : r}
                </Chip>
              ))}
            </div>
          </div>
          {children}
          <label className="block">
            <span className="block text-[11px] text-gray-400 mb-1.5">Stop at profit</span>
            <span className={`${WELL} h-9 px-3 gap-1.5`}>
              <span className="text-gray-500 text-sm font-bold">{selectedCurrency?.symbol || '₹'}</span>
              <input
                type="number"
                inputMode="decimal"
                min="0"
                value={stopProfit}
                onChange={(e) => setStopProfit(e.target.value)}
                disabled={autoRunning}
                placeholder="Off"
                className={`${WELL_INPUT} text-sm`}
              />
            </span>
          </label>
          {!autoRunning && onStartAuto && (
            <button
              type="button"
              onClick={onStartAuto}
              disabled={!canStart || busy}
              className={`w-full h-11 rounded-xl text-sm tracking-wide inline-flex items-center justify-center gap-2 ${PRIMARY}`}
            >
              <FiPlay className="w-4 h-4 fill-current" />
              {canStart ? `Start Auto${autoRounds ? ` · ${autoRounds} rounds` : ''}` : startHint}
            </button>
          )}
          {autoRunning && onStopAuto && (
            <div className="flex items-center justify-between gap-2 pt-0.5">
              <p className="inline-flex items-center gap-2 text-xs font-semibold text-accent-200">
                <span className="relative flex w-2 h-2">
                  <span className="absolute inset-0 rounded-full bg-accent animate-ping opacity-60" />
                  <span className="relative w-2 h-2 rounded-full bg-accent" />
                </span>
                Running{autoLeft > 0 ? ` · ${autoLeft} left` : ' · until stopped'}
              </p>
              {(
                <button type="button" onClick={onStopAuto} className={`h-8 px-3.5 rounded-lg text-xs inline-flex items-center gap-1.5 ${DANGER}`}>
                  <FiSquare className="w-3 h-3 fill-current" />Stop
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
