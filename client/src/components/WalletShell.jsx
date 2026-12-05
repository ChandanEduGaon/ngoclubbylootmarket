import { Link } from 'react-router-dom';
import {
  FiPlus,
  FiArrowUpRight,
  FiCreditCard,
  FiDownload,
  FiArrowUpCircle,
  FiTrendingUp,
  FiChevronRight,
} from '../icons/fi';
import { useCurrency } from '../contexts/CurrencyContext';
import { getCurrentTier } from '../config/tiers';

// Every wallet section has its own URL, so the browser back button, deep links
// (e.g. "Add payment method" from the withdraw page) and the sidebar all agree.
export const WALLET_NAV = [
  {
    group: 'Payments',
    items: [
      { id: 'buy', label: 'Deposit', icon: FiPlus, to: '/wallet?tab=buy' },
      { id: 'withdraw', label: 'Withdraw', icon: FiArrowUpRight, to: '/wallet?tab=withdraw' },
      { id: 'methods', label: 'Payment methods', icon: FiCreditCard, to: '/wallet?tab=methods' },
    ],
  },
  {
    group: 'History',
    items: [
      { id: 'deposits', label: 'Deposits', icon: FiDownload, to: '/wallet?tab=deposits' },
      { id: 'withdrawals', label: 'Withdrawals', icon: FiArrowUpCircle, to: '/wallet?tab=withdrawals' },
      { id: 'analytics', label: 'Analytics', icon: FiTrendingUp, to: '/wallet?tab=analytics' },
    ],
  },
];
const ALL_ITEMS = WALLET_NAV.flatMap((g) => g.items);
// Below lg, Deposit and Withdraw open from the balance card in a bottom sheet
// (see Wallet.jsx), so the pill row only lists the other sections.
export const SHEET_TABS = ['buy', 'withdraw'];
// Analytics is desktop only.
export const DESKTOP_ONLY_TABS = ['analytics'];
const MOBILE_ITEMS = ALL_ITEMS.filter((i) => !SHEET_TABS.includes(i.id) && !DESKTOP_ONLY_TABS.includes(i.id));

function BalanceCard({ balance }) {
  const { selectedCurrency, formatCurrency } = useCurrency();
  const tier = getCurrentTier(balance.totalSpent || 0);

  return (
    <div className="relative overflow-hidden rounded-3xl border border-white/[0.06] bg-gradient-to-br from-dark-400 via-dark-600 to-dark-800 p-4">
      <div className="pointer-events-none absolute -top-16 -right-16 h-48 w-48 rounded-full bg-accent/15 blur-3xl" />
      <div className="pointer-events-none absolute inset-0 opacity-[0.04] [background-image:radial-gradient(circle_at_1px_1px,#fff_1px,transparent_0)] [background-size:14px_14px]" />

      <div className="relative">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-medium uppercase tracking-[0.14em] text-gray-400">Total balance</p>
          {tier && (
            <span
              className="rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
              style={{ backgroundColor: `${tier.color}26`, color: tier.color }}
            >
              {tier.icon} {tier.name}
            </span>
          )}
        </div>

        <div className="mt-2 flex items-baseline gap-2">
          <span className="text-3xl font-semibold tracking-tight text-white tabular-nums lg:text-[34px]">
            {formatCurrency(balance.balance || 0)}
          </span>
          <span className="text-sm font-semibold text-accent">{selectedCurrency?.code}</span>
        </div>

        <div className="mt-4 grid grid-cols-2 divide-x divide-white/[0.08] rounded-2xl bg-black/20 py-2.5">
          <div className="px-3">
            <p className="text-[11px] text-gray-500">Total spent</p>
            <p className="text-sm font-semibold text-white tabular-nums">{formatCurrency(balance.totalSpent || 0)}</p>
          </div>
          <div className="px-3">
            <p className="text-[11px] text-gray-500">Total earned</p>
            <p className="text-sm font-semibold text-emerald-400 tabular-nums">{formatCurrency(balance.totalEarned || 0)}</p>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2">
          <Link
            to="/wallet?tab=buy"
            className="flex h-11 items-center justify-center gap-2 rounded-2xl bg-accent text-sm font-semibold text-dark-900 transition hover:brightness-110"
          >
            <FiPlus className="h-4 w-4" /> Deposit
          </Link>
          <Link
            to="/wallet?tab=withdraw"
            className="flex h-11 items-center justify-center gap-2 rounded-2xl border border-white/10 bg-white/5 text-sm font-semibold text-white transition hover:bg-white/10"
          >
            <FiArrowUpRight className="h-4 w-4" /> Withdraw
          </Link>
        </div>
      </div>
    </div>
  );
}

/**
 * Wallet page frame.
 * lg+: sticky left column (balance card + section menu) and content on the right.
 * Below lg: balance card on top, then a horizontally scrolling section menu
 * (without Deposit / Withdraw, which open from the card in a bottom sheet).
 */
export default function WalletShell({ active, balance, title, subtitle, action, children }) {
  const current = ALL_ITEMS.find((i) => i.id === active);

  return (
    <div className="lg:grid lg:grid-cols-[320px_minmax(0,1fr)] lg:gap-5 xl:grid-cols-[340px_minmax(0,1fr)] xl:gap-6">
      {/* Left column */}
      <aside className="lg:sticky lg:top-24 lg:self-start space-y-4">
        <BalanceCard balance={balance} />

        {/* Desktop section menu */}
        <nav className="hidden lg:block rounded-3xl border border-white/[0.06] bg-dark-600/60 p-2">
          {WALLET_NAV.map((group, gi) => (
            <div key={group.group} className={gi > 0 ? 'mt-2 border-t border-white/[0.06] pt-2' : ''}>
              <p className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-gray-500">
                {group.group}
              </p>
              {group.items.map((item) => {
                const isActive = item.id === active;
                return (
                  <Link
                    key={item.id}
                    to={item.to}
                    className={`group relative flex h-10 items-center gap-2.5 rounded-2xl px-2.5 text-[13px] font-medium transition-colors ${
                      isActive ? 'bg-accent/10 text-white' : 'text-gray-300 hover:bg-white/5 hover:text-white'
                    }`}
                  >
                    {isActive && <span className="absolute left-0 top-2.5 bottom-2.5 w-1 rounded-full bg-accent" />}
                    <span
                      className={`flex h-7 w-7 items-center justify-center rounded-xl ${
                        isActive ? 'bg-accent text-dark-900' : 'bg-white/5 text-gray-400 group-hover:text-white'
                      }`}
                    >
                      <item.icon className="h-4 w-4" />
                    </span>
                    {item.label}
                    <FiChevronRight className={`ml-auto h-4 w-4 ${isActive ? 'text-accent' : 'text-gray-600'}`} />
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>

        {/* Mobile / tablet section menu */}
        <nav className="lg:hidden -mx-1 flex gap-2 overflow-x-auto scrollbar-hide px-1 pb-1">
          {MOBILE_ITEMS.map((item) => {
            const isActive = item.id === active;
            return (
              <Link
                key={item.id}
                to={item.to}
                className={`flex h-9 shrink-0 items-center gap-1.5 rounded-2xl px-3.5 text-[13px] font-semibold whitespace-nowrap transition-colors ${
                  isActive ? 'bg-accent text-dark-900' : 'bg-dark-400 text-gray-300 hover:text-white'
                }`}
              >
                <item.icon className="h-4 w-4" />
                {item.label}
              </Link>
            );
          })}
        </nav>
      </aside>

      {/* Content */}
      <section className="mt-4 min-w-0 lg:mt-0">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="hidden text-xs font-medium uppercase tracking-[0.14em] text-gray-500 lg:block">Wallet</p>
            <h1 className="text-xl font-semibold text-white lg:text-2xl">{title || current?.label}</h1>
            {subtitle && <p className="mt-0.5 text-sm text-gray-400">{subtitle}</p>}
          </div>
          {action}
        </div>
        {children}
      </section>
    </div>
  );
}
