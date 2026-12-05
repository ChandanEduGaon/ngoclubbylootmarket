import { FiMinus, FiPlus } from '../icons/fi';
import { useCurrency } from '../contexts/CurrencyContext';
import { KEY, WELL, WELL_INPUT } from './gameShell/controlStyles';

// Bet amount stepper: one recessed well with pressable - / + keys and a large, clear amount.
export default function BetStepper({ amount, setAmount, disabled, step = 5, min = 5, max }) {
  const { formatCurrency, selectedCurrency } = useCurrency();
  const current = parseFloat(amount) || 0;

  const adjust = (delta) => {
    if (disabled) return;
    let next = current + delta;
    if (next < min) next = min;
    if (max != null && next > max) next = max;
    setAmount(String(next));
  };

  return (
    <div className={`${WELL} h-12 p-1 gap-1 mb-2`}>
      <button
        type="button"
        onClick={() => adjust(-step)}
        disabled={disabled || current <= min}
        className={`w-10 h-full shrink-0 rounded-lg flex items-center justify-center ${KEY}`}
        aria-label="Decrease bet"
      >
        <FiMinus className="w-4 h-4" />
      </button>
      <div className="flex-1 min-w-0 h-full flex items-center justify-center gap-1">
        <span className="text-gray-500 text-base font-bold">{selectedCurrency?.symbol || '₹'}</span>
        <input
          type="number"
          inputMode="decimal"
          min="0"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          disabled={disabled}
          placeholder="0"
          aria-label={`Bet amount, minimum ${formatCurrency(min)}`}
          className={`${WELL_INPUT} text-lg text-center max-w-[9rem]`}
        />
      </div>
      <button
        type="button"
        onClick={() => adjust(step)}
        disabled={disabled || (max != null && current >= max)}
        className={`w-10 h-full shrink-0 rounded-lg flex items-center justify-center ${KEY}`}
        aria-label="Increase bet"
      >
        <FiPlus className="w-4 h-4" />
      </button>
    </div>
  );
}
