import { useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'react-hot-toast';
import {
  FiArrowDownCircle,
  FiArrowDownLeft,
  FiCheck,
  FiChevronDown,
  FiClock,
  FiCopy,
  FiCreditCard,
  FiGift,
  FiSmartphone,
  FiAlertTriangle,
  FiShield,
} from '../icons/fi';
import { SiBitcoin, SiEthereum, SiTether, SiGooglepay, SiPhonepe, SiPaytm } from 'react-icons/si';
import { useCurrency } from '../contexts/CurrencyContext';
import { submitDeposit } from '../services/api';
import { copyToClipboard } from '../utils/clipboard';
import { EmptyState, HistoryTable, Panel, SummaryRow } from '../components/WalletUI';

/**
 * Deposit section of the Wallet page (/wallet?tab=buy).
 *
 * Three step cards (amount → pay → confirm) that open one after another, so a
 * phone only ever shows what the user needs next. Desktop (xl) adds a sticky
 * summary + rules column; on smaller screens the rules sit in a closed drawer.
 *
 * Deposits are manual: the user pays to the account shown in step 2 and
 * submits the payment reference; an admin verifies it and the balance is
 * credited. The amount options (presets, min, max) come from the admin.
 * The Wallet page owns the data; onRefresh reloads it quietly after a submit.
 */

const METHODS = [
  { id: 'upi', label: 'UPI', sub: 'GPay · PhonePe · Paytm · CRED', icon: FiSmartphone, tint: 'text-purple-300' },
  { id: 'bank', label: 'Bank', sub: 'IMPS · NEFT', icon: FiCreditCard, tint: 'text-sky-300' },
  { id: 'crypto_usdt', label: 'USDT', sub: 'Tether', icon: SiTether, tint: 'text-emerald-300' },
  { id: 'crypto_btc', label: 'Bitcoin', sub: 'BTC', icon: SiBitcoin, tint: 'text-orange-300' },
  { id: 'crypto_eth', label: 'Ethereum', sub: 'ETH', icon: SiEthereum, tint: 'text-indigo-300' },
];
const METHOD_LABEL = Object.fromEntries(METHODS.map((m) => [m.id, m.label]));
const DEFAULT_NETWORK = { crypto_btc: 'BTC', crypto_eth: 'ERC20', crypto_usdt: 'TRC20' };

const STATUS_STYLES = {
  awaiting_approval: 'bg-yellow-500/15 text-yellow-300',
  pending: 'bg-yellow-500/15 text-yellow-300',
  completed: 'bg-green-500/15 text-green-300',
  rejected: 'bg-red-500/15 text-red-300',
  failed: 'bg-gray-500/15 text-gray-300',
};
const STATUS_TEXT = {
  awaiting_approval: 'Verifying',
  pending: 'Pending',
  completed: 'Credited',
  rejected: 'Rejected',
  failed: 'Cancelled',
};
export const DepositStatusPill = ({ status }) => (
  <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${STATUS_STYLES[status] || STATUS_STYLES.pending}`}>
    {STATUS_TEXT[status] || status}
  </span>
);

// Whole rupees, Indian grouping, no decimals: ₹1,00,000
const rupees = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;
// Short chip label: ₹500, ₹1K, ₹2.5K, ₹1L
const shortRupees = (n) => {
  if (n >= 100000 && n % 1000 === 0) return `₹${+(n / 100000).toFixed(2)}L`;
  if (n >= 1000 && n % 100 === 0) return `₹${+(n / 1000).toFixed(1)}K`;
  return rupees(n);
};

const RULES = (min, max) => [
  <>Deposit between <b>{rupees(min)}</b> and <b>{rupees(max)}</b> per transaction.</>,
  <>Pay the <b>exact amount</b> shown, then submit your UTR / transaction ID.</>,
  <>Deposits are credited <b>after verification</b>, usually within 5–30 minutes.</>,
  <>Always pay from your <b>own UPI / bank account</b>. Third-party payments will be reversed.</>,
  <>Each payment reference can be used <b>only once</b>.</>,
  <>Deposits are <b>non-refundable</b> once credited to your wallet.</>,
];

const newKey = () =>
  (globalThis.crypto?.randomUUID?.() || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`)
    .replace(/[^A-Za-z0-9_-]/g, '');

const methodAvailable = (id, m) => !!m && (id === 'upi' ? !!m.id : id === 'bank' ? !!m.account : !!m.address);

// CRED has no icon in the icon set: its name as a bold wordmark.
const CredMark = ({ className = '' }) => (
  <span className={`text-[11px] font-black leading-none tracking-[0.14em] sm:text-xs ${className}`}>CRED</span>
);

// One step of the form: numbered (✓ when done), title + hint stacked, and a
// body that only shows once the step is reachable.
// Phones only (below sm): a finished step folds itself once the player moves
// on (`collapsed`): just the header with `summary`, tap to open it again.
function StepCard({ n, title, hint, done, active, lockedText, collapsed = false, summary, onToggle, children }) {
  const folded = done && collapsed;
  const toggle = done && onToggle ? onToggle : null;
  return (
    <section
      className={`transition-colors sm:rounded-3xl sm:border ${
        active ? 'sm:border-white/[0.08] sm:bg-dark-500' : 'opacity-70 sm:border-white/[0.05] sm:bg-dark-500/50 sm:opacity-100'
      }`}
    >
      <header
        onClick={toggle || undefined}
        role={toggle ? 'button' : undefined}
        tabIndex={toggle ? 0 : undefined}
        aria-expanded={toggle ? !folded : undefined}
        onKeyDown={toggle ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } } : undefined}
        className={`flex items-center gap-2.5 px-3 pt-3 sm:items-start sm:gap-3 sm:px-5 sm:pt-4 ${folded ? 'max-sm:pb-3' : ''} ${toggle ? 'max-sm:cursor-pointer sm:pointer-events-none' : ''}`}
      >
        <span
          className={`flex h-6 w-6 shrink-0 sm:mt-0.5 sm:h-7 sm:w-7 items-center justify-center rounded-full text-xs font-semibold ${
            done ? 'bg-accent text-dark-900' : active ? 'bg-white/15 text-white' : 'bg-white/5 text-gray-500'
          }`}
        >
          {done ? <FiCheck className="h-4 w-4" /> : n}
        </span>
        <div className="min-w-0 flex-1">
          <h3 className={`text-sm font-semibold leading-5 sm:text-[15px] sm:leading-7 ${active ? 'text-white' : 'text-gray-400'}`}>{title}</h3>
          {folded && summary ? (
            <>
              <p className="truncate text-[11px] leading-snug text-accent-100 sm:hidden">{summary}</p>
              {hint && <p className="hidden text-xs leading-snug text-gray-400 sm:block">{hint}</p>}
            </>
          ) : (
            hint && <p className="truncate text-[11px] leading-snug text-gray-400 sm:whitespace-normal sm:text-xs">{hint}</p>
          )}
        </div>
        {toggle && (
          <FiChevronDown
            aria-hidden
            className={`h-4 w-4 shrink-0 text-gray-400 transition-transform sm:hidden ${folded ? '' : 'rotate-180'}`}
          />
        )}
      </header>
      <div className={`px-3 pb-3 pt-2.5 sm:px-5 sm:pb-5 sm:pt-3 ${folded ? 'max-sm:hidden' : ''}`}>
        {active ? children : <p className="text-xs text-gray-500">{lockedText}</p>}
      </div>
    </section>
  );
}

function RulesList({ min, max }) {
  return (
    <ul className="space-y-2 text-xs leading-relaxed text-gray-300">
      {RULES(min, max).map((rule, i) => (
        <li key={i} className="flex gap-2">
          <span className="shrink-0 text-accent">•</span>
          <span>{rule}</span>
        </li>
      ))}
    </ul>
  );
}

export function DepositSection({ config, deposits, onRefresh, onCancel, cancellingId, showRecent = true, onDone }) {
  const { formatCurrency } = useCurrency();
  const [amountInput, setAmountInput] = useState('');
  const [method, setMethod] = useState('');
  const [reference, setReference] = useState('');
  // Phones: whether the finished amount step (step 1) is folded away.
  const [folded, setFolded] = useState({ 1: false });
  const fold = (n, on = true) => setFolded((f) => (f[n] === on ? f : { ...f, [n]: on }));
  const [submitting, setSubmitting] = useState(false);
  const [copied, setCopied] = useState('');
  const idemKey = useRef(newKey());

  const min = config?.minAmount ?? 0;
  const max = config?.maxAmount ?? 0;
  const presets = config?.presets || [];
  const accounts = config?.methods || {};
  const available = METHODS.filter((m) => methodAvailable(m.id, accounts[m.id]));
  const account = method ? accounts[method] : null;

  const amount = Number(amountInput);
  const amountError = !amountInput
    ? null
    : !Number.isInteger(amount)
      ? 'Enter a whole amount'
      : amount < min
        ? `Minimum deposit is ${rupees(min)}`
        : amount > max
          ? `Maximum deposit is ${rupees(max)}`
          : null;
  const amountOk = !!config && !!amountInput && !amountError;
  const methodOk = amountOk && !!account;
  const refOk = reference.trim().length >= 4;
  const ready = methodOk && refOk;

  // The UPI QR takes off a small random amount (₹1–10) so each QR carries a
  // slightly different final amount. Stable per amount.
  const upiDiscount = useMemo(() => Math.floor(Math.random() * 10) + 1, [amount]);

  // The button always says what is needed next.
  const buttonLabel = submitting
    ? 'Submitting…'
    : !config
      ? 'Loading…'
      : available.length === 0
        ? 'Deposits unavailable'
        : !amountOk
          ? 'Enter an amount'
          : !methodOk
            ? 'Choose how to pay'
            : !refOk
              ? 'Enter your payment reference'
              : `Submit deposit · ${rupees(amount)}`;

  const copy = (text, key) => {
    copyToClipboard(text);
    setCopied(key);
    toast.success('Copied');
    setTimeout(() => setCopied(''), 1500);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!ready || submitting) return;
    setSubmitting(true);
    try {
      await submitDeposit(
        { amount, paymentMethod: method, paymentAccountId: account?.accountId, paymentReference: reference.trim() },
        idemKey.current
      );
      toast.success('Deposit submitted! It will be credited after verification.');
      idemKey.current = newKey();
      setAmountInput('');
      setReference('');
      setMethod('');
      setFolded({ 1: false });
      onRefresh?.();
      onDone?.();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to submit deposit');
    } finally {
      setSubmitting(false);
    }
  };

  const CopyBtn = ({ text, k }) => (
    <button
      type="button"
      onClick={() => copy(text, k)}
      aria-label="Copy"
      className={`flex h-8 shrink-0 items-center gap-1.5 rounded-xl px-2.5 text-xs font-semibold transition-colors ${
        copied === k ? 'bg-accent/15 text-accent' : 'bg-white/[0.06] text-gray-300 hover:bg-white/10 hover:text-white'
      }`}
    >
      {copied === k ? <FiCheck className="h-3.5 w-3.5" /> : <FiCopy className="h-3.5 w-3.5" />}
      {copied === k ? 'Copied' : 'Copy'}
    </button>
  );

  const DetailRow = ({ label, value, k }) => (
    <div className="flex items-center gap-2 rounded-xl border border-white/[0.08] py-1.5 pl-3 pr-1.5 sm:gap-3 sm:pl-4">
      <div className="min-w-0 flex-1">
        <p className="text-[11px] font-medium uppercase tracking-wider text-gray-400">{label}</p>
        <p className="break-all font-mono text-[13px] text-white">{value}</p>
      </div>
      <CopyBtn text={value} k={k} />
    </div>
  );

  // "Pay exactly" strip: one compact row, label and note on the left, the
  // amount (and any discount) on the right.
  const AmountRow = ({ label, value, note }) => (
    <div className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.08] px-3 py-1.5 sm:px-4 sm:py-2">
      <div className="min-w-0">
        <p className="text-[11px] font-medium uppercase tracking-wider text-gray-400">{label}</p>
        {note && <p className="mt-0.5 truncate text-[11px] text-gray-500 sm:text-xs">{note}</p>}
      </div>
      <div className="shrink-0 text-right">
        <p className="text-xl font-bold leading-tight tracking-tight text-white tabular-nums sm:text-2xl">{value}</p>
      </div>
    </div>
  );

  const renderPayDetails = () => {
    if (!account) return null;

    if (method === 'upi') {
      const payAmount = Math.max(1, amount - upiDiscount);
      const params = `pa=${encodeURIComponent(account.id)}&pn=${encodeURIComponent(account.name || 'Merchant')}&am=${payAmount.toFixed(2)}&cu=INR&tn=${encodeURIComponent('Deposit')}`;
      const upiUri = `upi://pay?${params}`;
      const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=320x320&margin=8&data=${encodeURIComponent(upiUri)}`;
      const apps = [
        { name: 'GPay', uri: `tez://upi/pay?${params}`, Icon: SiGooglepay, cls: 'text-[#4285F4] h-auto w-[78%]' },
        { name: 'PhonePe', uri: `phonepe://pay?${params}`, Icon: SiPhonepe, cls: 'text-[#9b6bf0] h-auto w-[46%]' },
        { name: 'Paytm', uri: `paytmmp://pay?${params}`, Icon: SiPaytm, cls: 'text-[#00BAF2] h-auto w-[78%]' },
        { name: 'CRED', uri: `credpay://upi/pay?${params}`, Icon: CredMark, cls: 'text-white' },
      ];
      return (
        <div className="mt-2.5 space-y-2 sm:mt-3 sm:max-w-sm">
          {/* Amount to pay */}
          <AmountRow
            label="Pay exactly"
            value={rupees(payAmount)}
            note={
              <span className="inline-flex items-center gap-1.5">
                <span className="line-through tabular-nums">{rupees(amount)}</span>
                <span className="inline-flex items-center gap-1 rounded-full bg-accent/15 px-1.5 py-px text-[10px] font-semibold text-accent">
                  <FiGift className="h-2.5 w-2.5" /> ₹{upiDiscount} off
                </span>
              </span>
            }
          />

          {/* Pay with an app (20%, stacked) | scan the QR (80%) */}
          <div className="grid grid-cols-[1fr_4fr] gap-4 py-1">
            <div className="grid grid-rows-4 gap-3">
              {apps.map(({ name, uri, Icon, cls }) => (
                <a
                  key={name}
                  href={uri}
                  aria-label={`Pay with ${name}`}
                  title={`Pay with ${name}`}
                  className="flex min-h-0 items-center justify-center rounded-xl transition hover:opacity-80 active:scale-95"
                >
                  <Icon className={cls} />
                </a>
              ))}
            </div>
            <a href={upiUri} className="mx-auto block w-[82%] self-center rounded-xl bg-white p-1.5" aria-label="UPI QR code">
              <img src={qrUrl} alt="UPI QR code" width={320} height={320} className="block aspect-square h-auto w-full" />
            </a>
          </div>
          <DetailRow label={account.name ? `UPI ID · ${account.name}` : 'UPI ID'} value={account.id} k="upi" />
        </div>
      );
    }

    if (method === 'bank') {
      const rows = [
        ['Account holder', account.holder, 'holder'],
        ['Account number', account.account, 'account'],
        ['IFSC', account.ifsc, 'ifsc'],
        ['Bank', account.name, 'bank'],
      ].filter(([, v]) => v);
      return (
        <div className="mt-3 space-y-2 sm:mt-4">
          <AmountRow label="Transfer exactly" value={rupees(amount)} note="IMPS / NEFT · keep the UTR number" />
          <div className="grid gap-2 sm:grid-cols-2">
            {rows.map(([label, value, k]) => <DetailRow key={k} label={label} value={value} k={k} />)}
          </div>
        </div>
      );
    }

    const network = account.network || DEFAULT_NETWORK[method];
    return (
      <div className="mt-3 space-y-2 sm:mt-4">
        <AmountRow label="Send the equivalent of" value={rupees(amount)} note={`in ${METHOD_LABEL[method]} · ${network} network`} />
        <DetailRow label={`${METHOD_LABEL[method]} address`} value={account.address} k="crypto" />
        <div className="flex items-start gap-2 rounded-xl border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-xs text-amber-200 sm:rounded-2xl sm:px-4 sm:py-2.5">
          <FiAlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>Use the <b>{network}</b> network only. Other networks or tokens are lost permanently.</span>
        </div>
      </div>
    );
  };

  const refLabel = method === 'upi'
    ? 'UTR / UPI transaction ID'
    : method === 'bank'
      ? 'UTR / bank reference'
      : 'Transaction hash (TxID)';

  return (
    <>
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_320px] xl:gap-5">
        <form onSubmit={handleSubmit} className="space-y-2.5 sm:space-y-3">
          <div className="divide-y divide-white/[0.06] overflow-hidden rounded-2xl border border-white/[0.06] bg-dark-500 sm:space-y-3 sm:divide-y-0 sm:overflow-visible sm:rounded-none sm:border-0 sm:bg-transparent">
          {/* Step 1: amount */}
          <StepCard
            n={1}
            title="Choose amount"
            hint={config ? `${rupees(min)} – ${rupees(max)} per deposit` : 'Loading options…'}
            done={amountOk}
            active
            collapsed={folded[1]}
            summary={amountOk ? `${rupees(amount)} · tap to change` : null}
            onToggle={() => fold(1, !folded[1])}
          >
            <div
              className={`flex items-center rounded-xl border bg-dark-400 px-3 transition focus-within:ring-2 sm:rounded-2xl sm:px-4 ${
                amountError ? 'border-red-500/60 focus-within:ring-red-500/20' : 'border-white/10 focus-within:border-accent/60 focus-within:ring-accent/20'
              }`}
            >
              <span className="text-2xl font-semibold text-gray-400">₹</span>
              <input
                type="number"
                inputMode="numeric"
                min="0"
                step="1"
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value.replace(/[^0-9]/g, ''))}
                // Fold after the tap that caused the blur has landed, so the
                // layout does not move under the finger mid-tap.
                onBlur={() => { if (amountOk) setTimeout(() => fold(1), 250); }}
                placeholder="0"
                aria-label="Deposit amount"
                className="h-12 w-full min-w-0 bg-transparent pl-2 text-2xl font-semibold text-white tabular-nums outline-none placeholder:text-gray-600 sm:h-16"
              />
              {amountInput && (
                <button
                  type="button"
                  onClick={() => setAmountInput('')}
                  className="shrink-0 rounded-lg px-2 py-1 text-xs font-medium text-gray-400 hover:text-white"
                >
                  Clear
                </button>
              )}
            </div>
            {amountError && <p className="mt-2 text-xs text-red-400">{amountError}</p>}

            {presets.length > 0 && (
              <div className="mt-2 grid grid-cols-3 gap-1.5 sm:mt-3 sm:grid-cols-6 sm:gap-2">
                {presets.map((p) => {
                  const on = String(p) === amountInput;
                  return (
                    <button
                      key={p}
                      type="button"
                      onClick={() => { setAmountInput(String(p)); fold(1); }}
                      aria-pressed={on}
                      aria-label={rupees(p)}
                      className={`h-9 rounded-xl border text-sm font-semibold tabular-nums transition-colors sm:h-11 sm:rounded-2xl ${
                        on
                          ? 'border-accent/60 bg-accent/20 text-accent-100'
                          : 'border-white/[0.06] bg-dark-400 text-white hover:border-accent/30'
                      }`}
                    >
                      {shortRupees(p)}
                    </button>
                  );
                })}
              </div>
            )}
          </StepCard>

          {/* Step 2: pay */}
          <StepCard
            n={2}
            title="Pay"
            hint={methodOk ? `Pay with ${METHOD_LABEL[method]}, then continue to step 3` : 'Choose how you want to pay'}
            done={methodOk}
            active={amountOk}
            lockedText="Choose an amount first."
          >
            {available.length === 0 ? (
              <p className="text-sm text-gray-400">No payment method is available right now. Please contact support.</p>
            ) : (
              <div className="-mx-0.5 flex gap-1.5 overflow-x-auto px-0.5 py-0.5 scrollbar-hide sm:flex-wrap sm:gap-2">
                {available.map((m) => {
                  const Icon = m.icon;
                  const on = method === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => { setMethod(m.id); fold(1); }}
                      aria-pressed={on}
                      title={m.sub}
                      className={`flex h-9 shrink-0 items-center gap-1.5 border px-3 transition-colors sm:h-10 sm:px-3.5 ${
                        on
                          ? 'border-accent/60 bg-accent/10'
                          : 'border-white/10 hover:border-white/25'
                      }`}
                    >
                      <Icon className={`h-4 w-4 ${on ? 'text-accent' : m.tint}`} />
                      <span className={`whitespace-nowrap text-[13px] font-semibold ${on ? 'text-accent-100' : 'text-gray-200'}`}>{m.label}</span>
                    </button>
                  );
                })}
              </div>
            )}
            {renderPayDetails()}
          </StepCard>

          {/* Step 3: confirm */}
          <StepCard
            n={3}
            title="Confirm payment"
            hint={methodOk ? `Enter the ${refLabel.toLowerCase()} after paying` : null}
            done={false}
            active={methodOk}
            lockedText="Pay first, then enter your payment reference here."
          >
            <input
              type="text"
              value={reference}
              onChange={(e) => setReference(e.target.value)}
              onFocus={() => fold(1)}
              maxLength={100}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              placeholder={method.startsWith('crypto_') ? 'e.g. 0x1234…abcd' : 'e.g. 412345678901'}
              aria-label={refLabel}
              // Pulses green (1 s loop) until the player starts typing, to point them here.
              className={`h-11 w-full rounded-xl border border-white/10 bg-dark-400 px-3 font-mono sm:h-12 sm:rounded-2xl sm:px-4 text-white outline-none transition placeholder:text-gray-600 focus:border-accent/60 focus:ring-2 focus:ring-accent/20 ${reference ? '' : 'utr-glow'}`}
            />
            <p className="mt-1.5 flex items-start gap-1.5 text-[11px] text-gray-400 sm:mt-2 sm:text-xs">
              <FiShield className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent" />
              We match this reference with the payment we receive, then credit your wallet.
            </p>
          </StepCard>
          </div>

          <button
            type="submit"
            disabled={!ready || submitting}
            className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-accent text-[15px] font-semibold sm:h-14 sm:rounded-2xl sm:text-base text-dark-900 transition hover:brightness-110 disabled:bg-dark-400 disabled:text-gray-400"
          >
            {ready && !submitting && <FiArrowDownLeft className="h-5 w-5" />}
            {buttonLabel}
          </button>

          {/* Rules: a closed drawer below xl (the sidebar shows them on xl). */}
          <details className="group rounded-xl border border-white/[0.06] bg-dark-500/50 sm:rounded-3xl xl:hidden">
            <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2.5 text-sm font-semibold text-gray-200 sm:px-4 sm:py-3.5">
              <FiClock className="h-4 w-4 text-accent" /> Deposit rules
              <FiChevronDown className="ml-auto h-4 w-4 text-gray-400 transition-transform group-open:rotate-180" />
            </summary>
            <div className="px-3 pb-3 sm:px-4 sm:pb-4">
              <RulesList min={min} max={max} />
            </div>
          </details>
        </form>

        {/* Summary + rules (desktop only) */}
        <div className="hidden space-y-4 xl:sticky xl:top-24 xl:block xl:self-start">
          <Panel title="Summary">
            <dl className="space-y-3 px-4 py-4 text-sm">
              <SummaryRow label="You deposit" value={amountOk ? rupees(amount) : '—'} strong />
              <SummaryRow label="Pay with" value={method ? METHOD_LABEL[method] : '—'} />
              <SummaryRow label="Verification" value="5–30 minutes" />
              <div className="border-t border-white/[0.06] pt-3">
                <SummaryRow label="You'll receive" value={amountOk ? rupees(amount) : '—'} />
              </div>
            </dl>
          </Panel>

          <div className="rounded-3xl border border-accent/20 bg-accent/[0.04] px-4 py-4">
            <p className="mb-3 flex items-center gap-2 text-sm font-semibold text-accent">
              <FiClock className="h-4 w-4" /> Deposit rules
            </p>
            <RulesList min={min} max={max} />
          </div>
        </div>
      </div>

      {/* Recent deposits */}
      {showRecent && (
      <div className="mt-4 sm:mt-6">
        <div className="mb-2 flex items-center justify-between sm:mb-3">
          <h2 className="text-base font-semibold text-white sm:text-lg">Recent deposits</h2>
          {deposits.length > 0 && (
            <Link to="/wallet?tab=deposits" className="text-sm font-semibold text-accent hover:underline">
              View all
            </Link>
          )}
        </div>
        {deposits.length === 0 ? (
          <EmptyState icon={FiArrowDownCircle} title="No deposits yet" text="Your deposits will appear here." />
        ) : (
          <HistoryTable
            columns={['Date', 'Amount', 'Method', 'Reference', 'Status']}
            rows={deposits.slice(0, 5).map((d) => depositRow(d, { formatCurrency, onCancel, cancellingId }))}
          />
        )}
      </div>
      )}
    </>
  );
}

// One deposit as a HistoryTable row (shared with the Wallet's Deposits tab).
export function depositRow(d, { formatCurrency, onCancel, cancellingId }) {
  const waiting = d.status === 'awaiting_approval' || d.status === 'pending';
  return {
    key: d.id,
    icon: <FiArrowDownCircle className="h-4 w-4 text-accent" />,
    date: d.created_at,
    primary: `+${formatCurrency(Number(d.zynk_amount) + Number(d.bonus_amount || 0))}`,
    secondary: METHOD_LABEL[d.payment_method] || d.payment_method || '—',
    detail: d.payment_reference || '—',
    note: d.failure_reason || d.admin_note || null,
    status: (
      <span className="inline-flex flex-wrap items-center justify-end gap-2">
        <DepositStatusPill status={d.status} />
        {waiting && onCancel && (
          <button
            type="button"
            onClick={() => onCancel(d.id)}
            disabled={cancellingId === d.id}
            className="text-xs text-gray-400 hover:text-red-400 hover:underline disabled:opacity-40"
          >
            {cancellingId === d.id ? 'Cancelling…' : 'Cancel'}
          </button>
        )}
      </span>
    ),
  };
}

export default DepositSection;
