import { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { toast } from 'react-hot-toast';
import {
  FiCreditCard,
  FiArrowUpCircle,
  FiClock,
  FiLock,
  FiEye,
  FiEyeOff,
  FiAlertTriangle,
  FiArrowUpRight,
  FiPlus,
  FiCheck,
  FiChevronDown,
} from '../icons/fi';
import { SiBitcoin } from 'react-icons/si';
import { BsBank2 } from 'react-icons/bs';
import useStore from '../store/useStore';
import { useCurrency } from '../contexts/CurrencyContext';
import { requestWithdrawal } from '../services/api';
import { EmptyState, HistoryTable, Panel, StepLabel, SummaryRow, withdrawalDestination } from '../components/WalletUI';

// Minimum withdrawal amount — kept in sync with the backend validator
// (routes/wallet.js: body('amount').isFloat({ min: 50000 })).
const MIN_WITHDRAWAL = 50000;

// Lifetime completed-deposit total (in ₹) a user must reach before they can
// withdraw. Kept in sync with the backend gate (routes/wallet.js:
// MIN_DEPOSIT_INR_FOR_WITHDRAWAL). This is never surfaced in the page UI — the
// user only learns about it via the popup shown when they try to withdraw.
const MIN_DEPOSIT_FOR_WITHDRAWAL = 1000;

const RULES = (fmt) => [
  <>Minimum withdrawal amount is {fmt(MIN_WITHDRAWAL)}.</>,
  <>You can make a maximum of <b>7 withdrawals</b> per day.</>,
  <>Withdrawals require approval/completion and may take <b>24-48 hours</b> to process.</>,
  <>Funds are sent only to your registered &amp; verified payment methods.</>,
  <>Once a request is approved, it <b>cannot be cancelled</b>.</>,
  <>Bonus/promotional credits are <b>also withdrawable</b>.</>,
  <>Network or bank processing fees (if any) will be deducted from the payout.</>,
  <>Suspicious activity may pause your withdrawal pending KYC verification.</>,
];

const methodIcon = (type) =>
  type === 'crypto' ? SiBitcoin : type === 'bank' ? BsBank2 : FiCreditCard;
const methodTint = (type) =>
  type === 'upi' ? 'bg-purple-500/15 text-purple-300' : type === 'crypto' ? 'bg-orange-500/15 text-orange-300' : 'bg-blue-500/15 text-blue-300';
const methodDetail = (m) =>
  m.type === 'upi' ? m.upi_id
    : m.type === 'crypto' ? `${m.wallet_type} · ${m.wallet_address?.slice(0, 8)}…${m.wallet_address?.slice(-6)}`
    : m.type === 'bank' ? `${m.bank_name} · ••••${m.account_number?.slice(-4)}`
    : '';

const STATUS_STYLES = {
  pending: 'bg-yellow-500/15 text-yellow-300',
  approved: 'bg-blue-500/15 text-blue-300',
  completed: 'bg-green-500/15 text-green-300',
  rejected: 'bg-red-500/15 text-red-300',
};
const StatusPill = ({ status }) => (
  <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold capitalize ${STATUS_STYLES[status] || STATUS_STYLES.pending}`}>
    {status}
  </span>
);

/**
 * Withdraw section of the Wallet page (/wallet?tab=withdraw).
 * The Wallet page owns the data; onRefresh reloads it quietly after a request.
 */
export function WithdrawSection({ balance, setBalance, paymentMethods, withdrawals, onRefresh, showRecent = true, onDone }) {
  const navigate = useNavigate();
  const { updateBalance } = useStore();
  const { formatCurrency } = useCurrency();

  const [submitting, setSubmitting] = useState(false);
  const [form, setForm] = useState({ amount: '', payment_method_id: '', password: '' });
  const [showPassword, setShowPassword] = useState(false);
  const [passwordError, setPasswordError] = useState('');
  // Deposit-gate popup — the ONLY place the deposit requirement is revealed,
  // and only when the user actually tries to withdraw.
  const [showDepositGate, setShowDepositGate] = useState(false);

  // Pre-select the primary payout method so most users only enter an amount.
  useEffect(() => {
    setForm((f) => {
      if (f.payment_method_id && paymentMethods.some((m) => String(m.id) === f.payment_method_id)) return f;
      const pick = paymentMethods.find((m) => m.is_primary) || paymentMethods[0];
      return { ...f, payment_method_id: pick ? String(pick.id) : '' };
    });
  }, [paymentMethods]);

  const handleSubmit = async (e) => {
    e.preventDefault();

    // Deposit gate — the only place this requirement is surfaced. If the user
    // hasn't deposited the minimum lifetime total, show the popup and stop.
    const depositThreshold = balance.minDepositForWithdrawal || MIN_DEPOSIT_FOR_WITHDRAWAL;
    if ((parseFloat(balance.totalDeposited) || 0) < depositThreshold) {
      setShowDepositGate(true);
      return;
    }

    // Walk through every failure case so the user always gets a toast.
    if (paymentMethods.length === 0) {
      toast.error('Add a payment method before requesting a withdrawal.');
      return;
    }
    const withdrawable = parseFloat(balance.balance) || 0;
    if (withdrawable <= 0) {
      toast.error('Your withdrawable balance is ₹0.');
      return;
    }
    const amount = parseFloat(form.amount);
    if (!form.amount || isNaN(amount)) {
      toast.error('Please enter a valid amount.');
      return;
    }
    if (amount < MIN_WITHDRAWAL) {
      toast.error(`Minimum withdrawal is ${formatCurrency(MIN_WITHDRAWAL)}.`);
      return;
    }
    if (amount > withdrawable) {
      toast.error(`Amount exceeds your withdrawable balance (${formatCurrency(withdrawable)}).`);
      return;
    }
    if (!form.payment_method_id) {
      toast.error('Please select a payment method.');
      return;
    }
    if (!form.password) {
      toast.error('Please enter your account password to confirm.');
      return;
    }

    setSubmitting(true);
    setPasswordError('');
    try {
      const res = await requestWithdrawal(amount, parseInt(form.payment_method_id), form.password);
      toast.success('Withdrawal request submitted!');
      updateBalance(res.data.data.newBalance);
      setBalance(prev => ({ ...prev, balance: res.data.data.newBalance }));
      setForm((f) => ({ ...f, amount: '', password: '' }));
      onRefresh?.();
      onDone?.();
    } catch (error) {
      const msg = error.response?.data?.message || 'Withdrawal failed. Please try again.';
      if (error.response?.status === 401 || /password/i.test(msg)) {
        setPasswordError(msg);
      }
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const withdrawableBalance = parseFloat(balance.balance) || 0;
  const amountNum = parseFloat(form.amount);
  const selectedMethod = paymentMethods.find((m) => String(m.id) === String(form.payment_method_id));

  // First-actionable reason the submit button is disabled (shown inline).
  // Note: the deposit gate is intentionally NOT surfaced here — it is only
  // revealed via the popup when the user actually tries to withdraw.
  const disabledReason = (() => {
    if (withdrawableBalance <= 0) return 'Your withdrawable balance is ₹0.';
    if (!form.amount) return 'Enter an amount to withdraw.';
    if (isNaN(amountNum) || amountNum < MIN_WITHDRAWAL) return `Minimum withdrawal is ${formatCurrency(MIN_WITHDRAWAL)}.`;
    if (amountNum > withdrawableBalance) return `Amount exceeds your withdrawable balance (${formatCurrency(withdrawableBalance)}).`;
    if (!form.payment_method_id) return 'Select a payment method.';
    if (!form.password) return 'Enter your account password to confirm.';
    return '';
  })();

  const quickAmounts = [
    { label: 'Min', value: MIN_WITHDRAWAL },
    { label: '25%', value: Math.floor(withdrawableBalance * 0.25) },
    { label: '50%', value: Math.floor(withdrawableBalance * 0.5) },
    { label: 'Max', value: Math.floor(withdrawableBalance) },
  ];

  const validAmount = !isNaN(amountNum) && amountNum > 0 ? amountNum : 0;
  const remaining = Math.max(0, withdrawableBalance - validAmount);
  const rules = RULES(formatCurrency);

  return (
    <>
        <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_320px] xl:gap-5">
          {/* Form */}
          <Panel>
            {paymentMethods.length === 0 ? (
              <div className="p-4">
                <EmptyState
                  icon={FiCreditCard}
                  title="Add a payout method first"
                  text="Withdrawals are paid to your own UPI, bank account or crypto wallet."
                  action={{ label: 'Add payment method', onClick: () => navigate('/wallet?tab=methods') }}
                />
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="divide-y divide-white/[0.06]">
                {/* Step 1: amount */}
                <div className="p-4 sm:p-5">
                  <StepLabel n={1} title="Amount" hint={`Min ${formatCurrency(MIN_WITHDRAWAL)}`} />
                  <div className="relative mt-3">
                    <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-2xl font-semibold text-gray-500">₹</span>
                    <input
                      type="number"
                      inputMode="decimal"
                      value={form.amount}
                      onChange={(e) => setForm({ ...form, amount: e.target.value })}
                      placeholder={String(MIN_WITHDRAWAL)}
                      min={MIN_WITHDRAWAL}
                      max={withdrawableBalance}
                      className="h-16 w-full rounded-2xl border border-white/10 bg-dark-800 pl-8 pr-4 text-2xl font-semibold text-white tabular-nums outline-none transition focus:border-accent/60 focus:ring-2 focus:ring-accent/20"
                    />
                  </div>
                  <div className="mt-3 grid grid-cols-4 gap-2">
                    {quickAmounts.map((q) => {
                      const on = String(q.value) === String(form.amount);
                      return (
                        <button
                          key={q.label}
                          type="button"
                          disabled={q.value <= 0}
                          onClick={() => setForm({ ...form, amount: String(q.value) })}
                          className={`h-10 rounded-2xl text-sm font-semibold transition-colors disabled:opacity-40 ${
                            on ? 'bg-accent text-dark-900' : 'bg-white/5 text-gray-300 hover:bg-white/10 hover:text-white'
                          }`}
                        >
                          {q.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Step 2: payout method */}
                <div className="p-4 sm:p-5">
                  <StepLabel
                    n={2}
                    title="Pay out to"
                    hint={
                      <Link to="/wallet?tab=methods" className="inline-flex items-center gap-1 font-semibold text-accent hover:underline">
                        <FiPlus className="h-3.5 w-3.5" /> Add method
                      </Link>
                    }
                  />
                  <div className="mt-3 grid gap-2 sm:grid-cols-2">
                    {paymentMethods.map((m) => {
                      const Icon = methodIcon(m.type);
                      const on = String(m.id) === String(form.payment_method_id);
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => setForm({ ...form, payment_method_id: String(m.id) })}
                          aria-pressed={on}
                          className={`flex items-center gap-3 rounded-2xl border p-3 text-left transition-colors ${
                            on ? 'border-accent/60 bg-accent/10' : 'border-white/10 bg-dark-800 hover:border-white/20'
                          }`}
                        >
                          <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${methodTint(m.type)}`}>
                            <Icon className="h-5 w-5" />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="flex items-center gap-1.5">
                              <span className="truncate text-sm font-semibold text-white">{m.label}</span>
                              {m.is_primary && <span className="rounded-full bg-white/10 px-1.5 py-px text-[10px] text-gray-300">Primary</span>}
                            </span>
                            <span className="block truncate font-mono text-xs text-gray-500">{methodDetail(m)}</span>
                          </span>
                          <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${on ? 'border-accent bg-accent text-dark-900' : 'border-white/20'}`}>
                            {on && <FiCheck className="h-3 w-3" />}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Step 3: confirm */}
                <div className="p-4 sm:p-5">
                  <StepLabel n={3} title="Confirm with your password" />
                  <div className="relative mt-3">
                    <FiLock className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-500" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={form.password}
                      onChange={(e) => {
                        setForm({ ...form, password: e.target.value });
                        if (passwordError) setPasswordError('');
                      }}
                      placeholder="Enter your account password"
                      autoComplete="current-password"
                      className={`h-12 w-full rounded-2xl border bg-dark-800 pl-11 pr-12 text-white outline-none transition focus:ring-2 ${
                        passwordError ? 'border-red-500/60 focus:ring-red-500/20' : 'border-white/10 focus:border-accent/60 focus:ring-accent/20'
                      }`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(v => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2 top-1/2 -translate-y-1/2 rounded-xl p-2 text-gray-400 hover:text-white"
                    >
                      {showPassword ? <FiEyeOff className="h-4 w-4" /> : <FiEye className="h-4 w-4" />}
                    </button>
                  </div>
                  {passwordError ? (
                    <p className="mt-1.5 flex items-center gap-1 text-xs text-red-400">
                      <FiLock className="h-3 w-3" /> {passwordError}
                    </p>
                  ) : (
                    <p className="mt-1.5 text-xs text-gray-500">For your security, we verify your password before processing a withdrawal.</p>
                  )}

                  {disabledReason && (
                    <div className="mt-4 rounded-2xl border border-amber-500/25 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200">
                      {disabledReason}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={submitting}
                    className="mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-accent text-base font-semibold text-dark-900 transition hover:brightness-110 disabled:opacity-60"
                  >
                    <FiArrowUpRight className="h-5 w-5" />
                    {submitting ? 'Submitting…' : validAmount ? `Withdraw ${formatCurrency(validAmount)}` : 'Request withdrawal'}
                  </button>
                </div>
              </form>
            )}
          </Panel>

          {/* Summary + rules */}
          <div className="space-y-4 xl:sticky xl:top-24 xl:self-start">
            <Panel title="Summary">
              <dl className="space-y-3 px-4 py-4 text-sm">
                <SummaryRow label="You withdraw" value={formatCurrency(validAmount)} strong />
                <SummaryRow label="Pay out to" value={selectedMethod ? selectedMethod.label : '—'} />
                <SummaryRow label="Processing time" value="24–48 hours" />
                <div className="border-t border-white/[0.06] pt-3">
                  <SummaryRow label="Balance after" value={formatCurrency(remaining)} />
                </div>
              </dl>
            </Panel>

            <details className="group rounded-3xl border border-yellow-500/20 bg-yellow-500/[0.04] open:pb-1" open>
              <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-4 text-sm font-semibold text-yellow-300">
                <FiClock className="h-4 w-4" /> Withdrawal rules
                <FiChevronDown className="ml-auto h-4 w-4 transition-transform group-open:rotate-180" />
              </summary>
              <ul className="space-y-2 px-4 pb-4 text-xs leading-relaxed text-yellow-100/80">
                {rules.map((rule, i) => (
                  <li key={i} className="flex gap-2">
                    <span className="shrink-0 text-yellow-400">•</span>
                    <span>{rule}</span>
                  </li>
                ))}
              </ul>
            </details>
          </div>
        </div>

        {/* Recent withdrawals */}
        {showRecent && (
        <div className="mt-6">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-lg font-semibold text-white">Recent withdrawals</h2>
            {withdrawals.length > 0 && (
              <Link to="/wallet?tab=withdrawals" className="text-sm font-semibold text-accent hover:underline">
                View all
              </Link>
            )}
          </div>
          {withdrawals.length === 0 ? (
            <EmptyState icon={FiArrowUpCircle} title="No withdrawals yet" text="Your withdrawal requests will appear here." />
          ) : (
            <HistoryTable
              columns={['Date', 'Amount', 'Reference', 'Paid to', 'Status']}
              rows={withdrawals.slice(0, 5).map((w) => ({
                key: w.id,
                icon: <FiArrowUpCircle className="h-4 w-4 text-amber-400" />,
                date: w.created_at,
                primary: `−${formatCurrency(parseFloat(w.amount))}`,
                secondary: `#${w.id}`,
                detail: withdrawalDestination(w),
                status: <StatusPill status={w.status} />,
                note: w.admin_note,
              }))}
            />
          )}
        </div>
        )}

      {/* Deposit-gate popup — only shown when the user tries to withdraw without
          having deposited the minimum total. This is the ONLY place the
          requirement is revealed. */}
      {createPortal(
      <AnimatePresence>
        {showDepositGate && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/85 backdrop-blur-md"
            onClick={() => setShowDepositGate(false)}
          >
            <motion.div
              initial={{ scale: 0.92, opacity: 0, y: 20 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.92, opacity: 0, y: 20 }}
              transition={{ type: 'spring', damping: 24, stiffness: 240 }}
              className="relative w-full max-w-md rounded-3xl border border-yellow-500/30 bg-dark-800 p-5 shadow-2xl shadow-black/60"
              role="dialog"
              aria-modal="true"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex flex-col items-center text-center">
                <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-yellow-500/15 border border-yellow-500/30">
                  <FiAlertTriangle className="h-8 w-8 text-yellow-400" />
                </div>

                <h3 className="text-xl font-semibold text-white">
                  Withdrawal not available yet
                </h3>

                <p className="mt-4 text-sm leading-relaxed text-gray-300">
                  Deposit{' '}
                  <span className="font-semibold text-white">
                    {formatCurrency(
                      balance.depositGapForWithdrawal != null
                        ? balance.depositGapForWithdrawal
                        : Math.max(
                            0,
                            (balance.minDepositForWithdrawal || MIN_DEPOSIT_FOR_WITHDRAWAL) -
                              (parseFloat(balance.totalDeposited) || 0)
                          )
                    )}
                  </span>{' '}
                  more to complete and unlock withdrawals.
                </p>

                <p className="mt-3 text-sm leading-relaxed text-gray-300">
                  By completing{' '}
                  <span className="font-semibold text-white">
                    {formatCurrency(balance.minDepositForWithdrawal || MIN_DEPOSIT_FOR_WITHDRAWAL)}
                  </span>{' '}
                  you will be in <span className="font-semibold text-yellow-400">VPI rank</span>, after
                  which your withdrawals will settle instantly.
                </p>

                <button
                  onClick={() => navigate('/wallet?tab=buy')}
                  className="btn-premium mt-5 flex w-full items-center justify-center gap-2 py-3.5 text-base font-semibold"
                >
                  <FiArrowUpRight className="h-5 w-5" />
                  Deposit now
                </button>

                <button
                  onClick={() => setShowDepositGate(false)}
                  className="mt-3 text-xs text-gray-500 hover:text-gray-300 transition-colors"
                >
                  Close
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>,
      document.body
      )}
    </>
  );
}

export default WithdrawSection;
