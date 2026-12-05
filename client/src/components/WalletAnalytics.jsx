import { useEffect, useMemo, useState } from 'react';
import {
  Bar, BarChart, CartesianGrid, Cell, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import {
  FiActivity, FiArrowDownLeft, FiArrowUpRight, FiBarChart2, FiGrid, FiList, FiTarget, FiTrendingDown, FiTrendingUp,
} from '../icons/fi';
import { getWalletAnalytics } from '../services/api';
import { useCurrency } from '../contexts/CurrencyContext';
import { ALL_GAMES } from '../config/gamesCatalog';

import { BrandWatermark } from './BrandLogo';
/**
 * Wallet > Analytics. Everything comes from GET /wallet/analytics, which
 * aggregates every row in SQL for the chosen period.
 *
 *  - KPI row: play result, win rate, wagered, net deposits.
 *  - Play result: daily (or weekly / monthly) net, bars above / below zero.
 *  - Cash flow: deposits vs withdrawals per bucket.
 *  - By game: bets, win rate, wagered and result per game.
 * Each chart can switch to a table view. Colours are validated for the dark
 * surface (dataviz validator): deposits sky / withdrawals amber, and the
 * semantic win (emerald) / loss (red) pair, which also differ by position.
 */

const RANGES = [
  { id: '7', label: '7D', long: 'Last 7 days' },
  { id: '30', label: '30D', long: 'Last 30 days' },
  { id: '90', label: '90D', long: 'Last 90 days' },
  { id: 'all', label: 'All', long: 'All time' },
];

const C = {
  deposits: '#0ea5e9',
  withdrawals: '#d97a2b',
  win: '#10b981',
  loss: '#ef4444',
  grid: 'rgba(255,255,255,0.06)',
  tick: '#94a3b8',
};

// ── dates ──
const pad = (n) => String(n).padStart(2, '0');
const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseDay = (k) => {
  const [y, m, d] = k.split('-').map(Number);
  return new Date(y, m - 1, d);
};
const fmtDay = (d) => d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
const fmtMonth = (d) => d.toLocaleDateString(undefined, { month: 'short', year: '2-digit' });

// Continuous buckets from `start` to today: days (<= 45), weeks (<= 200 days), else months.
function bucketize(daily, start) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const span = Math.round((today - start) / 86400000) + 1;
  const unit = span <= 45 ? 'day' : span <= 200 ? 'week' : 'month';

  const startOf = (d) => {
    const x = new Date(d);
    if (unit === 'week') x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); // Monday
    if (unit === 'month') x.setDate(1);
    return x;
  };
  const step = (d) => {
    const x = new Date(d);
    if (unit === 'day') x.setDate(x.getDate() + 1);
    else if (unit === 'week') x.setDate(x.getDate() + 7);
    else x.setMonth(x.getMonth() + 1);
    return x;
  };

  const buckets = new Map();
  for (let d = startOf(start); d <= today; d = step(d)) {
    const label = unit === 'month' ? fmtMonth(d) : fmtDay(d);
    const end = unit === 'day' ? d : new Date(Math.min(step(d) - 86400000, today));
    buckets.set(dayKey(d), {
      key: dayKey(d),
      label,
      range: unit === 'day' ? fmtDay(d) : unit === 'week' ? `${fmtDay(d)} – ${fmtDay(end)}` : d.toLocaleDateString(undefined, { month: 'long', year: 'numeric' }),
      deposits: 0, withdrawals: 0, wagered: 0, returned: 0, plays: 0,
    });
  }
  for (const r of daily) {
    const b = buckets.get(dayKey(startOf(parseDay(r.day))));
    if (!b) continue;
    b.deposits += r.deposits;
    b.withdrawals += r.withdrawals;
    b.wagered += r.wagered;
    b.returned += r.returned;
    b.plays += r.plays;
  }
  const rows = [...buckets.values()].map((b) => ({ ...b, net: b.returned - b.wagered }));
  return { rows, unit, start };
}

// ── games ──
const GAME_BY_SLUG = Object.fromEntries(ALL_GAMES.map((g) => [g.slug, g]));
const GAME_ALIAS = { options: { name: 'Options Trade', icon: FiTrendingUp } };
const gameInfo = (type) => {
  const g = GAME_ALIAS[type] || GAME_BY_SLUG[type] || GAME_BY_SLUG[String(type).replace(/_/g, '-')];
  return g || { name: String(type).replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()), icon: FiTarget };
};

const pct = (a, b) => (b > 0 ? (a / b) * 100 : 0);

// ── pieces ──
function Card({ title, subtitle, legend, view, onView, children }) {
  return (
    <section className="relative overflow-hidden rounded-3xl border border-white/[0.06] bg-dark-600/60">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/10 to-transparent" />
      <header className="flex flex-wrap items-start justify-between gap-3 px-4 pt-4">
        <div className="min-w-0">
          <h3 className="text-[15px] font-semibold text-white">{title}</h3>
          {subtitle && <p className="mt-0.5 text-xs text-gray-400">{subtitle}</p>}
        </div>
        <div className="flex items-center gap-4">
          {legend}
          {onView && (
            <div className="flex rounded-xl bg-dark-700 p-0.5" role="group" aria-label="View">
              {[['chart', FiBarChart2, 'Chart'], ['table', FiList, 'Table']].map(([id, Icon, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => onView(id)}
                  aria-pressed={view === id}
                  aria-label={`${label} view`}
                  className={`flex h-7 w-8 items-center justify-center rounded-[10px] transition-colors ${
                    view === id ? 'bg-dark-400 text-white' : 'text-gray-500 hover:text-white'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                </button>
              ))}
            </div>
          )}
        </div>
      </header>
      <div className="px-4 pb-4 pt-4">{children}</div>
    </section>
  );
}

function LegendItem({ color, label }) {
  return (
    <span className="flex items-center gap-1.5 text-xs font-medium text-gray-300">
      <span className="h-2.5 w-2.5 rounded-[3px]" style={{ backgroundColor: color }} />
      {label}
    </span>
  );
}

function Kpi({ icon: Icon, label, value, tone = 'text-white', sub, children }) {
  return (
    <div className="relative overflow-hidden rounded-3xl border border-white/[0.06] bg-dark-600/60 p-4">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/10 to-transparent" />
      <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-gray-400">
        <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-white/[0.05]">
          <Icon className="h-3.5 w-3.5 text-gray-300" />
        </span>
        {label}
      </div>
      <p className={`mt-3 text-[26px] font-semibold leading-none tracking-tight tabular-nums ${tone}`}>{value}</p>
      {sub && <p className="mt-2 truncate text-xs text-gray-400">{sub}</p>}
      {children}
    </div>
  );
}

function ChartTooltip({ active, payload, rows, money, kind }) {
  if (!active || !payload?.length) return null;
  const r = rows.find((x) => x.key === payload[0].payload.key);
  if (!r) return null;
  const line = (color, label, value, strong) => (
    <div className="flex items-center gap-3">
      {color && <span className="h-2 w-2 rounded-[2px]" style={{ backgroundColor: color }} />}
      <span className="text-gray-400">{label}</span>
      <span className={`ml-auto tabular-nums ${strong ? 'font-semibold text-white' : 'font-semibold text-gray-100'}`}>{value}</span>
    </div>
  );
  return (
    <div className="min-w-[180px] space-y-1.5 rounded-2xl border border-white/10 bg-dark-700/95 px-3.5 py-3 text-xs shadow-xl shadow-black/40">
      <p className="mb-1 font-semibold text-white">{r.range}</p>
      {kind === 'play' ? (
        <>
          {line(null, 'Wagered', money(r.wagered))}
          {line(null, 'Returned', money(r.returned))}
          <div className="my-1 h-px bg-white/10" />
          {line(r.net >= 0 ? C.win : C.loss, 'Result', `${r.net >= 0 ? '+' : '−'}${money(Math.abs(r.net))}`, true)}
          {line(null, 'Plays', r.plays.toLocaleString())}
        </>
      ) : (
        <>
          {line(C.deposits, 'Deposited', money(r.deposits))}
          {line(C.withdrawals, 'Withdrawn', money(r.withdrawals))}
          <div className="my-1 h-px bg-white/10" />
          {line(null, 'Net', `${r.deposits - r.withdrawals >= 0 ? '+' : '−'}${money(Math.abs(r.deposits - r.withdrawals))}`, true)}
        </>
      )}
    </div>
  );
}

function DataTable({ head, rows }) {
  return (
    <div className="max-h-72 overflow-auto rounded-2xl border border-white/[0.06]">
      <table className="w-full text-sm">
        <thead className="sticky top-0 bg-dark-700">
          <tr className="text-left text-[11px] font-semibold uppercase tracking-[0.1em] text-gray-400">
            {head.map((h, i) => (
              <th key={h} className={`px-4 py-2.5 ${i ? 'text-right' : ''}`}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-white/[0.05]">
          {rows.map((cells, ri) => (
            <tr key={ri}>
              {cells.map((c, i) => (
                <td key={i} className={`px-4 py-2 tabular-nums ${i ? 'text-right text-gray-200' : 'text-white'}`}>{c}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const Skeleton = () => (
  <div className="space-y-4" aria-busy="true">
    <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
      {[0, 1, 2, 3].map((i) => <div key={i} className="h-[118px] animate-pulse rounded-3xl bg-dark-600/60" />)}
    </div>
    <div className="h-80 animate-pulse rounded-3xl bg-dark-600/60" />
    <div className="h-80 animate-pulse rounded-3xl bg-dark-600/60" />
  </div>
);

export default function WalletAnalytics() {
  const { formatCurrency } = useCurrency();
  const [range, setRange] = useState('30');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [playView, setPlayView] = useState('chart');
  const [flowView, setFlowView] = useState('chart');
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(false);
    getWalletAnalytics(range)
      .then((res) => alive && setData(res.data.data))
      .catch(() => alive && setError(true))
      .finally(() => alive && setLoading(false));
    return () => { alive = false; };
  }, [range, reload]);

  const money = (v) => formatCurrency(v || 0);
  const compact = (v) => {
    const a = Math.abs(v);
    const s = a >= 1e7 ? `${+(a / 1e7).toFixed(1)}Cr` : a >= 1e5 ? `${+(a / 1e5).toFixed(1)}L` : a >= 1e3 ? `${+(a / 1e3).toFixed(1)}K` : `${Math.round(a)}`;
    return `${v < 0 ? '−' : ''}₹${s}`;
  };

  const series = useMemo(() => {
    if (!data) return null;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    let start;
    if (data.days) {
      start = new Date(today);
      start.setDate(start.getDate() - (data.days - 1));
    } else {
      const first = data.daily[0]?.day;
      start = first ? parseDay(first) : new Date(today);
      if (!first) start.setDate(start.getDate() - 29);
    }
    return bucketize(data.daily, start);
  }, [data]);

  const t = data?.totals;
  const rangeInfo = RANGES.find((r) => r.id === range);
  const unitWord = series?.unit === 'day' ? 'Daily' : series?.unit === 'week' ? 'Weekly' : 'Monthly';
  const games = data?.games || [];
  const maxWagered = Math.max(1, ...games.map((g) => g.wagered));
  const hasPlay = t && (t.wagered > 0 || t.returned > 0);
  const hasFlow = t && (t.deposits > 0 || t.withdrawals !== 0);

  const axis = { stroke: 'none', tick: { fill: C.tick, fontSize: 11 }, tickLine: false };

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-gray-400">
          <span className="font-semibold text-white">{rangeInfo.long}</span>
          {series?.rows.length > 0 && (
            <span> · {series.start.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: range === 'all' ? 'numeric' : undefined })} – {fmtDay(new Date())}</span>
          )}
        </p>
        <div className="flex rounded-2xl border border-white/[0.06] bg-dark-700 p-1" role="tablist" aria-label="Period">
          {RANGES.map((r) => (
            <button
              key={r.id}
              type="button"
              role="tab"
              aria-selected={range === r.id}
              onClick={() => setRange(r.id)}
              className={`h-8 min-w-[52px] rounded-xl px-3 text-xs font-semibold transition-colors ${
                range === r.id ? 'bg-accent text-dark-900' : 'text-gray-400 hover:text-white'
              }`}
            >
              {r.label}
            </button>
          ))}
        </div>
      </div>

      {loading && !data ? (
        <Skeleton />
      ) : error && !data ? (
        <div className="rounded-3xl border border-dashed border-white/10 px-5 py-14 text-center text-sm text-gray-400">
          Couldn't load analytics.{' '}
          <button type="button" onClick={() => setReload((n) => n + 1)} className="font-semibold text-accent hover:underline">
            Try again
          </button>
        </div>
      ) : (
        <div className={`space-y-4 transition-opacity ${loading ? 'opacity-60' : ''}`}>
          {/* KPIs */}
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            <Kpi
              icon={t.netPlay >= 0 ? FiTrendingUp : FiTrendingDown}
              label="Play result"
              value={`${t.netPlay > 0 ? '+' : t.netPlay < 0 ? '−' : ''}${money(Math.abs(t.netPlay))}`}
              tone={t.netPlay > 0 ? 'text-emerald-400' : t.netPlay < 0 ? 'text-red-400' : 'text-white'}
              sub={`${money(t.returned)} back from ${money(t.wagered)}`}
            />
            <Kpi
              icon={FiTarget}
              label="Win rate"
              value={`${pct(t.wins, t.bets).toFixed(1)}%`}
              sub={`${t.wins.toLocaleString()} wins of ${t.bets.toLocaleString()} bets`}
            >
              <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-white/[0.06]">
                <div className="h-full rounded-full bg-accent-500" style={{ width: `${Math.min(100, pct(t.wins, t.bets))}%` }} />
              </div>
            </Kpi>
            <Kpi
              icon={FiActivity}
              label="Wagered"
              value={money(t.wagered)}
              sub={`${t.plays.toLocaleString()} plays${t.rewards > 0 ? ` · ${money(t.rewards)} rewards` : ''}`}
            />
            <Kpi
              icon={t.deposits - t.withdrawals >= 0 ? FiArrowDownLeft : FiArrowUpRight}
              label="Net deposits"
              value={`${t.deposits - t.withdrawals < 0 ? '−' : ''}${money(Math.abs(t.deposits - t.withdrawals))}`}
              sub={`${money(t.deposits)} in · ${money(t.withdrawals)} out`}
            />
          </div>

          {/* Play result */}
          <Card
            title="Play result"
            subtitle={`${unitWord} winnings minus stakes, across all games`}
            legend={hasPlay && playView === 'chart' && (
              <div className="hidden items-center gap-3 sm:flex">
                <LegendItem color={C.win} label="Profit" />
                <LegendItem color={C.loss} label="Loss" />
              </div>
            )}
            view={playView}
            onView={hasPlay ? setPlayView : null}
          >
            {!hasPlay ? (
              <EmptyChart text="No bets in this period." />
            ) : playView === 'table' ? (
              <DataTable
                head={['Period', 'Wagered', 'Returned', 'Result']}
                rows={series.rows.filter((r) => r.plays || r.returned).reverse().map((r) => [
                  r.range, money(r.wagered), money(r.returned),
                  <span className={r.net >= 0 ? 'text-emerald-400' : 'text-red-400'}>{r.net >= 0 ? '+' : '−'}{money(Math.abs(r.net))}</span>,
                ])}
              />
            ) : (
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={series.rows} margin={{ top: 4, right: 4, bottom: 0, left: 0 }} barCategoryGap="22%">
                    <CartesianGrid vertical={false} stroke={C.grid} />
                    <XAxis dataKey="label" {...axis} minTickGap={18} dy={6} />
                    <YAxis {...axis} width={56} tickFormatter={compact} />
                    <ReferenceLine y={0} stroke="rgba(255,255,255,0.22)" />
                    <Tooltip
                      cursor={{ fill: 'rgba(255,255,255,0.04)' }}
                      content={<ChartTooltip rows={series.rows} money={money} kind="play" />}
                    />
                    <Bar dataKey="net" maxBarSize={28} radius={[4, 4, 4, 4]} isAnimationActive={false}>
                      {series.rows.map((r) => <Cell key={r.key} fill={r.net >= 0 ? C.win : C.loss} />)}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </Card>

          {/* Cash flow */}
          <Card
            title="Cash flow"
            subtitle={`${unitWord} deposits and withdrawals`}
            legend={hasFlow && flowView === 'chart' && (
              <div className="hidden items-center gap-3 sm:flex">
                <LegendItem color={C.deposits} label="Deposited" />
                <LegendItem color={C.withdrawals} label="Withdrawn" />
              </div>
            )}
            view={flowView}
            onView={hasFlow ? setFlowView : null}
          >
            {!hasFlow ? (
              <EmptyChart text="No deposits or withdrawals in this period." />
            ) : flowView === 'table' ? (
              <DataTable
                head={['Period', 'Deposited', 'Withdrawn', 'Net']}
                rows={series.rows.filter((r) => r.deposits || r.withdrawals).reverse().map((r) => [
                  r.range, money(r.deposits), money(r.withdrawals),
                  `${r.deposits - r.withdrawals < 0 ? '−' : '+'}${money(Math.abs(r.deposits - r.withdrawals))}`,
                ])}
              />
            ) : (
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={series.rows} margin={{ top: 4, right: 4, bottom: 0, left: 0 }} barGap={2} barCategoryGap="24%">
                    <CartesianGrid vertical={false} stroke={C.grid} />
                    <XAxis dataKey="label" {...axis} minTickGap={18} dy={6} />
                    <YAxis {...axis} width={56} tickFormatter={compact} />
                    <Tooltip
                      cursor={{ fill: 'rgba(255,255,255,0.04)' }}
                      content={<ChartTooltip rows={series.rows} money={money} kind="flow" />}
                    />
                    <Bar dataKey="deposits" name="Deposited" fill={C.deposits} maxBarSize={18} radius={[4, 4, 0, 0]} isAnimationActive={false} />
                    <Bar dataKey="withdrawals" name="Withdrawn" fill={C.withdrawals} maxBarSize={18} radius={[4, 4, 0, 0]} isAnimationActive={false} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </Card>

          {/* By game */}
          <Card title="By game" subtitle="Where you played, sorted by amount wagered">
            {games.length === 0 ? (
              <EmptyChart text="No game bets in this period." icon={FiGrid} />
            ) : (
              <div className="-mx-4 overflow-x-auto">
                <table className="w-full min-w-[560px] text-sm">
                  <thead>
                    <tr className="border-b border-white/[0.06] text-left text-[11px] font-semibold uppercase tracking-[0.1em] text-gray-400">
                      <th className="px-4 pb-2.5">Game</th>
                      <th className="px-3 pb-2.5 text-right">Bets</th>
                      <th className="px-3 pb-2.5 text-right">Win rate</th>
                      <th className="px-3 pb-2.5 text-right">Wagered</th>
                      <th className="px-4 pb-2.5 text-right">Result</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.05]">
                    {games.map((g) => {
                      const info = gameInfo(g.game);
                      const Icon = info.icon || FiTarget;
                      const net = g.won - g.wagered;
                      return (
                        <tr key={g.game} className="transition-colors hover:bg-white/[0.02]">
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-3">
                              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-dark-400">
                                <Icon className="h-4 w-4 text-gray-200" />
                              </span>
                              <div className="min-w-0 flex-1">
                                <p className="truncate font-medium text-white">{info.name}</p>
                                <div className="mt-1.5 h-1 w-full max-w-[160px] overflow-hidden rounded-full bg-white/[0.06]">
                                  <div className="h-full rounded-full bg-accent-500/80" style={{ width: `${(g.wagered / maxWagered) * 100}%` }} />
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="px-3 py-3 text-right tabular-nums text-gray-200">{g.bets.toLocaleString()}</td>
                          <td className="px-3 py-3 text-right tabular-nums text-gray-200">{pct(g.wins, g.bets).toFixed(1)}%</td>
                          <td className="px-3 py-3 text-right tabular-nums text-gray-200">{money(g.wagered)}</td>
                          <td className={`px-4 py-3 text-right font-semibold tabular-nums ${net > 0 ? 'text-emerald-400' : net < 0 ? 'text-red-400' : 'text-gray-200'}`}>
                            {net > 0 ? '+' : net < 0 ? '−' : ''}{money(Math.abs(net))}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      )}
    </div>
  );
}

function EmptyChart({ text, icon: Icon = FiBarChart2 }) {
  return (
    <div className="relative isolate flex h-40 flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-white/10 text-sm text-gray-400">
      <BrandWatermark />
      <Icon className="h-5 w-5 text-gray-500" />
      {text}
    </div>
  );
}
