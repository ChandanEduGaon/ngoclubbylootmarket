import { BrandWatermark } from './BrandLogo';
// Small presentational pieces shared by the Wallet and Withdraw pages.

export function withdrawalDestination(w) {
  if (w.payment_type === 'upi') return w.upi_id;
  if (w.payment_type === 'crypto') return `${w.wallet_type}: ${w.wallet_address?.slice(0, 8)}…${w.wallet_address?.slice(-6)}`;
  if (w.payment_type === 'bank') return `${w.bank_name} ••••${w.account_number?.slice(-4)}`;
  return w.payment_label || '—';
}

const fmtDate = (d) => new Date(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
const fmtTime = (d) => new Date(d).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

export function Panel({ title, action, children, className = '' }) {
  return (
    <div className={`rounded-3xl border border-white/[0.06] bg-dark-600/60 ${className}`}>
      {(title || action) && (
        <div className="flex items-center justify-between gap-3 border-b border-white/[0.06] px-4 py-4">
          {title && <h3 className="text-base font-semibold text-white">{title}</h3>}
          {action}
        </div>
      )}
      {children}
    </div>
  );
}

export function EmptyState({ icon: Icon, title, text, action }) {
  return (
    <div className="relative isolate rounded-3xl border border-dashed border-white/10 bg-dark-600/40 px-5 py-14 text-center">
      <BrandWatermark />
      <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-white/5">
        <Icon className="h-7 w-7 text-gray-500" />
      </div>
      <p className="font-semibold text-white">{title}</p>
      {text && <p className="mt-1 text-sm text-gray-400">{text}</p>}
      {action && (
        <button
          onClick={action.onClick}
          className="mt-4 inline-flex h-10 items-center rounded-2xl bg-accent px-4 text-sm font-semibold text-dark-900 hover:brightness-110"
        >
          {action.label}
        </button>
      )}
    </div>
  );
}

/**
 * History list: a real table on lg+, stacked cards below.
 * columns: 5 header labels -> [date, primary, secondary, detail, status]
 * rows: { key, icon, date, primary, secondary, detail, status, note? }
 */
export function HistoryTable({ columns, rows }) {
  return (
    <>
      {/* Desktop table */}
      <div className="hidden overflow-hidden rounded-3xl border border-white/[0.06] bg-dark-600/60 lg:block">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-white/[0.06] text-left text-[11px] font-semibold uppercase tracking-[0.12em] text-gray-500">
              {columns.map((c, i) => (
                <th key={c} className={`px-4 py-3.5 ${i === columns.length - 1 ? 'text-right' : ''}`}>{c}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-white/[0.05]">
            {rows.map((r) => (
              <tr key={r.key} className="transition-colors hover:bg-white/[0.03]">
                <td className="px-4 py-4">
                  <div className="flex items-center gap-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/5">{r.icon}</span>
                    <div>
                      <p className="text-white">{fmtDate(r.date)}</p>
                      <p className="text-xs text-gray-500">{fmtTime(r.date)}</p>
                    </div>
                  </div>
                </td>
                <td className="px-4 py-4 font-semibold text-white tabular-nums">{r.primary}</td>
                <td className="px-4 py-4 text-gray-400 tabular-nums">{r.secondary}</td>
                <td className="max-w-[220px] px-4 py-4">
                  <p className="truncate font-mono text-xs text-gray-300">{r.detail}</p>
                  {r.note && <p className="mt-0.5 truncate text-xs text-gray-500" title={r.note}>Note: {r.note}</p>}
                </td>
                <td className="px-4 py-4 text-right">{r.status}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Mobile / tablet cards */}
      <div className="space-y-2 lg:hidden">
        {rows.map((r) => (
          <div key={r.key} className="rounded-2xl border border-white/[0.06] bg-dark-600/60 p-4">
            <div className="flex items-center gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/5">{r.icon}</span>
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-white tabular-nums">{r.primary}</p>
                <p className="truncate text-xs text-gray-500">{r.detail}</p>
              </div>
              <div className="shrink-0 text-right">
                {r.status}
                <p className="mt-1 text-[11px] text-gray-500">{fmtDate(r.date)}</p>
              </div>
            </div>
            {r.note && <p className="mt-3 border-t border-white/5 pt-2 text-xs text-gray-400">Note: {r.note}</p>}
          </div>
        ))}
      </div>
    </>
  );
}

// Numbered step heading used by the withdraw and deposit forms.
export function StepLabel({ n, title, hint }) {
  return (
    <div className="flex items-center gap-2.5">
      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-white/10 text-xs font-semibold text-white">{n}</span>
      <span className="text-sm font-semibold text-white">{title}</span>
      {hint && <span className="ml-auto text-xs text-gray-500">{hint}</span>}
    </div>
  );
}

export function SummaryRow({ label, value, strong = false }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <dt className="text-gray-400">{label}</dt>
      <dd className={`truncate tabular-nums ${strong ? 'text-lg font-semibold text-white' : 'font-medium text-gray-200'}`}>{value}</dd>
    </div>
  );
}
