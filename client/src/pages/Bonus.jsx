import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import toast from 'react-hot-toast';
import {
  FiAward, FiCalendar, FiCheck, FiChevronDown, FiClock, FiGift, FiInfo, FiLock, FiRefreshCw, FiRotateCcw,
  FiTrendingUp, FiZap,
} from '../icons/fi';
import useStore from '../store/useStore';
import { useCurrency } from '../contexts/CurrencyContext';
import { getBonusStatus, claimBonus } from '../services/api';
import usePageTitle from '../hooks/usePageTitle';

/**
 * Bonuses page. Everything shown comes from GET /bonuses/status; the server
 * decides every amount and re-checks it when a bonus is claimed.
 *
 *  - Hero: lifetime rewards + what is ready to claim now (Claim all).
 *  - First deposit offer (until it is used).
 *  - Check-in: daily / weekly / monthly, with a cooldown ring.
 *  - Activity: weekly cashback on net losses, reload on deposits played through.
 *  - Wager milestones: a ladder of one-time rewards.
 *  - Recent rewards and how it works.
 */

const CHECKIN = [
  { type: 'daily', label: 'Daily', blurb: 'Every 24 hours', Icon: FiZap },
  { type: 'weekly', label: 'Weekly', blurb: 'Every 7 days', Icon: FiCalendar },
  { type: 'monthly', label: 'Monthly', blurb: 'Every 30 days', Icon: FiAward },
];

const TYPE_LABEL = {
  daily: 'Daily bonus',
  weekly: 'Weekly bonus',
  monthly: 'Monthly bonus',
  cashback: 'Cashback',
  reload: 'Reload bonus',
  milestone: 'Wager milestone',
  first_deposit: 'First deposit bonus',
};
const TYPE_ICON = {
  daily: FiZap, weekly: FiCalendar, monthly: FiAward, cashback: FiRotateCcw,
  reload: FiRefreshCw, milestone: FiTrendingUp, first_deposit: FiGift,
};

// ── time ──
function useNow(active = true) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!active) return undefined;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [active]);
  return now;
}
function formatRemaining(ms) {
  if (ms <= 0) return 'now';
  const s = Math.floor(ms / 1000);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s % 60}s`;
  return `${s}s`;
}
const timeAgo = (iso) => {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 86400 * 30) return `${Math.floor(s / 86400)}d ago`;
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
};
const short = (n) => {
  const a = Math.abs(n);
  if (a >= 1e7) return `${+(a / 1e7).toFixed(1)}Cr`;
  if (a >= 1e5) return `${+(a / 1e5).toFixed(1)}L`;
  if (a >= 1e3) return `${+(a / 1e3).toFixed(1)}K`;
  return `${Math.round(a)}`;
};

// ── pieces ──
const surface = 'relative overflow-hidden rounded-2xl border border-white/[0.06] bg-dark-600/60';
const Sheen = () => (
  <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/10 to-transparent" />
);

function SectionTitle({ title, hint }) {
  return (
    <div className="mb-2.5 mt-1 flex items-end justify-between gap-3 px-0.5">
      <h2 className="text-[15px] font-semibold text-white sm:text-base">{title}</h2>
      {hint && <p className="hidden text-right text-xs text-gray-500 sm:block">{hint}</p>}
    </div>
  );
}

function IconTile({ Icon, on }) {
  return (
    <span
      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl ${
        on ? 'bg-accent/15 text-accent' : 'bg-white/[0.05] text-gray-300'
      }`}
    >
      <Icon className="h-5 w-5" />
    </span>
  );
}

function ClaimButton({ ready, busy, onClick, label, lockedLabel, className = '', size = 'md' }) {
  return (
    <button
      type="button"
      disabled={!ready || busy}
      onClick={onClick}
      className={`flex items-center justify-center gap-1.5 font-semibold transition ${size === 'sm' ? 'h-8 rounded-xl px-3 text-xs' : 'h-10 rounded-2xl px-4 text-sm'} ${
        ready
          ? 'bg-accent text-dark-900 hover:brightness-110 active:translate-y-px'
          : 'cursor-not-allowed bg-dark-400 text-gray-400'
      } disabled:opacity-100 ${className}`}
    >
      {busy && ready ? 'Claiming…' : ready ? label : lockedLabel}
    </button>
  );
}

// Thin ring showing how much of a cooldown has passed.
function CooldownRing({ progress, children }) {
  const r = 15;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative h-9 w-9 shrink-0">
      <svg viewBox="0 0 36 36" className="h-9 w-9 -rotate-90">
        <circle cx="18" cy="18" r={r} fill="none" stroke="rgba(255,255,255,0.07)" strokeWidth="2.5" />
        <circle
          cx="18" cy="18" r={r} fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"
          strokeDasharray={c} strokeDashoffset={c * (1 - Math.min(1, Math.max(0, progress)))}
          className="text-accent transition-[stroke-dashoffset] duration-1000"
        />
      </svg>
      <div className="absolute inset-0 flex items-center justify-center">{children}</div>
    </div>
  );
}

function Bar({ value, tone = 'bg-accent' }) {
  return (
    <div className="h-1.5 overflow-hidden rounded-full bg-white/[0.06]">
      <div className={`h-full rounded-full ${tone} transition-[width] duration-700`} style={{ width: `${Math.min(100, Math.max(0, value * 100))}%` }} />
    </div>
  );
}

function CheckinCard({ meta, status, now, busy, onClaim, money }) {
  if (!status?.enabled) return null;
  const { Icon } = meta;
  const ready = status.claimable;
  const next = status.nextClaimAt ? new Date(status.nextClaimAt).getTime() : 0;
  const total = (status.cooldownHours || 24) * 3600 * 1000;
  const progress = ready ? 1 : next ? 1 - (next - now) / total : 0;

  return (
    <div className="flex items-center gap-2.5 px-3 py-2.5 sm:gap-3 sm:px-3.5">
      <CooldownRing progress={status.requiresDeposit ? 0 : progress}>
        <Icon className={`h-4 w-4 ${ready ? 'text-accent' : 'text-gray-400'}`} />
      </CooldownRing>
      <div className="min-w-0 flex-1">
        <p className="text-[13px] font-semibold text-white">
          {meta.label} <span className="font-medium tabular-nums text-gray-400">· {money(status.amount)}</span>
        </p>
        <p className="truncate text-[11px]">
          {ready ? (
            <span className="text-accent">Ready now</span>
          ) : status.requiresDeposit ? (
            <span className="text-gray-500">{meta.blurb}</span>
          ) : (
            <span className="inline-flex items-center gap-1 text-gray-500"><FiClock className="h-3 w-3" /> Next in <span className="tabular-nums text-gray-300">{formatRemaining(next - now)}</span></span>
          )}
        </p>
      </div>
      <ClaimButton size="sm" ready={ready} busy={busy} onClick={() => onClaim(meta.type)} label="Claim" lockedLabel={status.requiresDeposit ? 'Locked' : 'Claimed'} className="min-w-[64px] sm:min-w-[72px]" />
    </div>
  );
}

function ActivityCard({ kind, status, now, busy, onClaim, money }) {
  if (!status?.enabled) return null;
  const cashback = kind === 'cashback';
  const ready = status.claimable;
  const next = status.nextClaimAt ? new Date(status.nextClaimAt).getTime() : 0;
  const days = Math.round((status.cooldownHours || 168) / 24);
  const period = days === 7 ? 'week' : `${days} days`;

  // Progress: cashback towards the cap; reload towards the play-through.
  const playThrough = cashback ? null : status.base > 0 ? Math.min(1, status.wagered / status.base) : 0;
  const estimate = Math.min((status.base * status.percent) / 100, status.cap || Infinity);
  const firm = status.amount > 0;

  let note;
  if (!ready && next > now) note = <>Next claim in <b className="font-semibold tabular-nums text-gray-200">{formatRemaining(next - now)}</b></>;
  else if (cashback && status.base < status.min) note = <>Applies once net losses reach {money(status.min)}</>;
  else if (!cashback && status.base < status.min) note = <>Deposit {money(status.min)}+ this {period} to qualify</>;
  else if (!cashback && playThrough < 1) note = <>Play {money(status.base - status.wagered)} more in games to unlock</>;
  else if (ready) note = <span className="font-semibold text-accent">Ready to claim</span>;

  const progress = cashback
    ? (status.cap > 0 && status.base > 0 ? estimate / status.cap : null)
    : (status.base > 0 ? playThrough : null);

  return (
    <div className="px-3 py-2.5 sm:px-3.5">
      <div className="flex items-center gap-2.5 sm:gap-3">
        <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${ready ? 'bg-accent/15 text-accent' : 'bg-white/[0.05] text-gray-400'}`}>
          {cashback ? <FiRotateCcw className="h-4 w-4" /> : <FiRefreshCw className="h-4 w-4" />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] font-semibold text-white">
            {cashback ? 'Cashback' : 'Reload'}{' '}
            <span className="font-medium text-gray-400">
              · {status.percent}%<span className="hidden sm:inline"> {cashback ? 'of losses' : 'of deposits'}, max {money(status.cap)}</span>
            </span>
          </p>
          <p className="line-clamp-2 text-[11px] leading-snug text-gray-500 sm:truncate">{note || `Counts this ${period}`}</p>
        </div>
        <div className="hidden shrink-0 text-right sm:block">
          <p className="text-[10px] uppercase tracking-wider text-gray-500">{firm ? 'You get' : 'Est.'}</p>
          <p className={`text-[13px] font-semibold tabular-nums ${ready ? 'text-accent' : 'text-gray-200'}`}>{money(firm ? status.amount : estimate)}</p>
        </div>
        <ClaimButton
          size="sm"
          ready={ready}
          busy={busy}
          onClick={() => onClaim(kind)}
          label={<><span className="sm:hidden">Claim</span><span className="hidden sm:inline">Claim {money(status.amount)}</span></>}
          lockedLabel={next > now ? 'Claimed' : 'Not yet'}
          className="min-w-[64px] sm:min-w-[72px]"
        />
      </div>
      {progress != null && (
        <div className="ml-[46px] mt-2 sm:ml-12"><Bar value={progress} /></div>
      )}
    </div>
  );
}

function Milestones({ status, busyRef, onClaim, money }) {
  if (!status?.enabled || !status.tiers.length) return null;
  const { tiers, wagered } = status;
  const nextTier = tiers.find((t) => !t.reached);
  const prevWager = [...tiers].reverse().find((t) => t.reached)?.wager || 0;
  const toNext = nextTier ? (wagered - prevWager) / (nextTier.wager - prevWager) : 1;
  const totalRewards = tiers.reduce((a, t) => a + t.reward, 0);
  const earned = tiers.filter((t) => t.claimed).reduce((a, t) => a + t.reward, 0);

  return (
    <div className={surface}>
      <Sheen />
      <div className="p-3 sm:p-4">
        <div className="flex items-start gap-3">
          <IconTile Icon={FiTrendingUp} on={tiers.some((t) => t.claimable)} />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-white">Wager milestones</p>
            <p className="text-xs text-gray-400">
              <span className="hidden sm:inline">One-time rewards as your total game stakes grow</span>
              <span className="sm:hidden">Earned <b className="font-semibold tabular-nums text-gray-200">{money(earned)}</b> of {money(totalRewards)}</span>
            </p>
          </div>
          <div className="hidden shrink-0 text-right sm:block">
            <p className="text-[11px] font-medium uppercase tracking-wider text-gray-400">Earned</p>
            <p className="text-sm font-semibold tabular-nums text-white">{money(earned)} <span className="font-medium text-gray-500">/ {money(totalRewards)}</span></p>
          </div>
        </div>

        <div className="mt-3 sm:mt-4">
          <div className="flex items-baseline justify-between gap-2">
            <p className="text-[11px] font-medium uppercase tracking-wider text-gray-400">Total wagered</p>
            <p className="text-lg font-semibold tabular-nums text-white">{money(wagered)}</p>
          </div>
          <div className="mt-2"><Bar value={toNext} /></div>
          <p className="mt-2 text-xs text-gray-400">
            {nextTier
              ? <>Wager <b className="font-semibold text-gray-200">{money(nextTier.wager - wagered)}</b> more to reach ₹{short(nextTier.wager)} and earn <b className="font-semibold text-accent">{money(nextTier.reward)}</b></>
              : 'Every milestone reached. Nice work!'}
          </p>
        </div>
      </div>

      <ol className="divide-y divide-white/[0.05] border-t border-white/[0.06]">
        {tiers.map((t, i) => (
          <li key={t.wager} className="flex items-center gap-2.5 px-3 py-2.5 sm:gap-3 sm:px-4 sm:py-3">
            <span
              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
                t.claimed ? 'bg-accent text-dark-900' : t.reached ? 'bg-accent/15 text-accent' : 'bg-white/[0.05] text-gray-500'
              }`}
            >
              {t.claimed ? <FiCheck className="h-4 w-4" /> : t.reached ? i + 1 : <FiLock className="h-3.5 w-3.5" />}
            </span>
            <div className="min-w-0 flex-1">
              <p className={`text-sm font-semibold tabular-nums ${t.reached ? 'text-white' : 'text-gray-300'}`}>Wager ₹{short(t.wager)}</p>
              <p className="text-xs text-gray-500">
                {t.claimed ? 'Claimed' : t.reached ? 'Reached' : `${Math.floor(Math.min(1, wagered / t.wager) * 100)}% there`}
              </p>
            </div>
            <p className={`text-sm font-semibold tabular-nums ${t.claimed ? 'text-gray-500' : 'text-white'}`}>{money(t.reward)}</p>
            {t.claimable ? (
              <ClaimButton ready busy={busyRef === t.wager} onClick={() => onClaim('milestone', t.wager)} label="Claim" size="sm" className="min-w-[64px] sm:min-w-[76px]" />
            ) : (
              <span className="min-w-[64px] sm:min-w-[76px]" aria-hidden />
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}

function FirstDepositOffer({ status, money }) {
  if (!status?.enabled || status.claimed) return null;
  return (
    <div className="relative overflow-hidden rounded-2xl border border-accent/25 bg-gradient-to-br from-accent/[0.12] via-dark-600/70 to-dark-600/60 p-3.5 sm:p-4">
      <Sheen />
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-4">
        <div className="flex flex-1 items-center gap-3">
          <IconTile Icon={FiGift} on />
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-accent">Welcome offer</p>
            <p className="mt-0.5 text-[15px] font-semibold leading-snug text-white sm:text-lg">
              {status.multiplier}× your first deposit, up to {money(status.cap)}
            </p>
            <p className="text-xs text-gray-400">Added automatically when your first deposit is approved.</p>
          </div>
        </div>
        <Link
          to="/wallet?tab=buy"
          className="flex h-10 items-center justify-center rounded-2xl bg-accent px-5 text-sm font-semibold text-dark-900 transition hover:brightness-110 sm:h-11"
        >
          Deposit now
        </Link>
      </div>
    </div>
  );
}

function RecentRewards({ summary, money }) {
  if (!summary?.recent?.length) return null;
  return (
    <div className={surface}>
      <Sheen />
      <ul className="divide-y divide-white/[0.05]">
        {summary.recent.map((r) => {
          const Icon = TYPE_ICON[r.type] || FiGift;
          return (
            <li key={r.id} className="flex items-center gap-2.5 px-3 py-2.5 sm:gap-3 sm:px-4 sm:py-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/[0.05]">
                <Icon className="h-4 w-4 text-gray-300" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-white">
                  {TYPE_LABEL[r.type] || r.type}
                  {r.type === 'milestone' && r.ref ? ` · ₹${short(Number(r.ref))}` : ''}
                </p>
                <p className="text-xs text-gray-500">{timeAgo(r.claimedAt)}</p>
              </div>
              <p className="text-sm font-semibold tabular-nums text-emerald-400">+{money(r.amount)}</p>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

const HOW = [
  'Bonuses need at least one approved deposit.',
  'Check-in cooldowns are rolling: the next claim opens a full cooldown after your last one.',
  'Cashback pays a share of your net game losses since your last cashback claim (at most the last 7 days).',
  'Reload pays a share of your deposits in the same window, once you have played them through in games.',
  'Milestones count settled game stakes; refunded bets and ties do not count. Each milestone pays once.',
  'Bonus money is added to your balance straight away.',
];

export default function Bonus() {
  usePageTitle('Bonus');
  const { user, checkAuth } = useStore();
  const { formatCurrency } = useCurrency();
  const [status, setStatus] = useState(null);
  const [loading, setLoading] = useState(true);
  const [claiming, setClaiming] = useState(null); // type, or `milestone:<wager>`
  const [claimingAll, setClaimingAll] = useState(false);
  const now = useNow(!!status);
  const money = (v) => formatCurrency(Number(v || 0));

  const load = useCallback(async ({ quiet = false } = {}) => {
    try {
      const res = await getBonusStatus();
      setStatus(res.data.data);
    } catch (e) {
      if (!quiet) toast.error(e.response?.data?.message || 'Failed to load bonuses');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!user) {
      setLoading(false);
      return;
    }
    load();
  }, [user, load]);

  // Refresh when a countdown reaches zero so the card turns claimable.
  useEffect(() => {
    if (!status) return undefined;
    const times = ['daily', 'weekly', 'monthly', 'cashback', 'reload']
      .map((k) => status[k]?.nextClaimAt && new Date(status[k].nextClaimAt).getTime())
      .filter((t) => t && t > Date.now());
    if (!times.length) return undefined;
    const wait = Math.min(...times) - Date.now() + 1000;
    if (wait > 2 ** 31 - 1) return undefined;
    const id = setTimeout(() => load({ quiet: true }), wait);
    return () => clearTimeout(id);
  }, [status, load]);

  const readyList = useMemo(() => {
    if (!status) return [];
    const list = [];
    for (const k of ['daily', 'weekly', 'monthly', 'cashback', 'reload']) {
      if (status[k]?.claimable) list.push({ type: k, amount: Number(status[k].amount) });
    }
    for (const t of status.milestones?.tiers || []) {
      if (t.claimable) list.push({ type: 'milestone', ref: t.wager, amount: t.reward });
    }
    return list;
  }, [status]);
  const readyTotal = readyList.reduce((a, r) => a + r.amount, 0);

  const doClaim = async (type, ref) => {
    const res = await claimBonus(type, ref);
    return Number(res.data?.data?.amount ?? 0);
  };

  const handleClaim = useCallback(async (type, ref) => {
    if (claiming || claimingAll) return;
    setClaiming(type === 'milestone' ? `milestone:${ref}` : type);
    try {
      const amount = await doClaim(type, ref);
      toast.success(`${formatCurrency(amount)} added to your balance`);
      await Promise.all([load({ quiet: true }), checkAuth?.()]);
    } catch (e) {
      toast.error(e.response?.data?.message || 'Failed to claim');
      load({ quiet: true });
    } finally {
      setClaiming(null);
    }
  }, [claiming, claimingAll, load, checkAuth, formatCurrency]);

  const handleClaimAll = async () => {
    if (claiming || claimingAll || !readyList.length) return;
    setClaimingAll(true);
    let total = 0;
    let failed = 0;
    for (const r of readyList) {
      try {
        total += await doClaim(r.type, r.ref);
      } catch {
        failed += 1;
      }
    }
    if (total > 0) toast.success(`${formatCurrency(total)} added to your balance`);
    if (failed) toast.error(`${failed} bonus${failed > 1 ? 'es' : ''} could not be claimed`);
    await Promise.all([load({ quiet: true }), checkAuth?.()]);
    setClaimingAll(false);
  };

  if (!user) {
    return (
      <div className="mx-auto space-y-4">
        <div className={`${surface} p-6 text-center text-sm text-gray-400`}>Please log in to view and claim bonuses.</div>
      </div>
    );
  }

  const s = status;
  const activityOn = s?.cashback?.enabled || s?.reload?.enabled;
  const checkinOn = CHECKIN.some((c) => s?.[c.type]?.enabled);
  const busyMilestone = claiming?.startsWith('milestone:') ? Number(claiming.split(':')[1]) : null;

  return (
    <div className="mx-auto space-y-4">
      {loading && !s ? (
        <div className="space-y-4" aria-busy="true">
          <div className="h-24 animate-pulse rounded-2xl bg-dark-600/60" />
          <div className="grid gap-4 lg:grid-cols-2">
            {[0, 1].map((i) => <div key={i} className="h-44 animate-pulse rounded-2xl bg-dark-600/60" />)}
          </div>
          <div className="h-72 animate-pulse rounded-2xl bg-dark-600/60" />
        </div>
      ) : !s ? (
        <div className={`${surface} p-6 text-center text-sm text-gray-400`}>
          Couldn't load bonuses.{' '}
          <button type="button" onClick={() => load()} className="font-semibold text-accent hover:underline">Try again</button>
        </div>
      ) : (
        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="space-y-4">
          {/* Claim all: only while something is waiting */}
          {readyList.length > 1 && (
            <div className="flex items-center gap-2.5 rounded-2xl border border-accent/20 bg-accent/[0.06] px-3 py-2 sm:gap-3 sm:px-4 sm:py-2.5">
              <FiGift className="h-4 w-4 shrink-0 text-accent" />
              <p className="min-w-0 flex-1 text-sm text-gray-300">
                <span className="font-semibold text-white">{readyList.length} bonuses</span> ready · {money(readyTotal)}
              </p>
              <button
                type="button"
                onClick={handleClaimAll}
                disabled={claimingAll || !!claiming}
                className="flex h-8 shrink-0 items-center rounded-xl bg-accent px-3.5 text-xs font-semibold text-dark-900 transition hover:brightness-110 disabled:opacity-60"
              >
                {claimingAll ? 'Claiming…' : 'Claim all'}
              </button>
            </div>
          )}

          <FirstDepositOffer status={s.firstDeposit} money={money} />

          {/* Check-in | Activity: one row, two columns on desktop */}
          {(checkinOn || activityOn) && (
          <div className="grid items-start gap-4 lg:grid-cols-2">
          {checkinOn && (
            <section>
              <SectionTitle title="Check-in rewards" hint="Free, on a rolling cooldown" />
              <div className={`${surface} divide-y divide-white/[0.05]`}>
                {CHECKIN.map((meta) => (
                  <CheckinCard
                    key={meta.type}
                    meta={meta}
                    status={s[meta.type]}
                    now={now}
                    busy={claiming === meta.type || claimingAll}
                    onClaim={handleClaim}
                    money={money}
                  />
                ))}
              </div>
            </section>
          )}

          {activityOn && (
            <section>
              <SectionTitle title="Activity rewards" hint="Based on how you play" />
              <div className={`${surface} divide-y divide-white/[0.05]`}>
                <ActivityCard kind="cashback" status={s.cashback} now={now} busy={claiming === 'cashback' || claimingAll} onClaim={handleClaim} money={money} />
                <ActivityCard kind="reload" status={s.reload} now={now} busy={claiming === 'reload' || claimingAll} onClaim={handleClaim} money={money} />
              </div>
            </section>
          )}
          </div>
          )}

          {s.milestones?.enabled && (
            <section>
              <SectionTitle title="Milestones" hint="Each pays once" />
              <Milestones status={s.milestones} busyRef={claimingAll ? -1 : busyMilestone} onClaim={handleClaim} money={money} />
            </section>
          )}

          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            {s.summary?.recent?.length > 0 && (
              <section>
                <SectionTitle title="Recent rewards" />
                <RecentRewards summary={s.summary} money={money} />
              </section>
            )}
            <section className={s.summary?.recent?.length ? '' : 'lg:col-span-2'}>
              <SectionTitle title="How it works" />
              <details className={`${surface} group`}>
                <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-3 text-sm font-semibold text-gray-200 sm:px-4 sm:py-3.5">
                  <FiInfo className="h-4 w-4 text-accent" /> Bonus rules
                  <FiChevronDown className="ml-auto h-4 w-4 text-gray-400 transition-transform group-open:rotate-180" />
                </summary>
                <ul className="space-y-2 px-3 pb-3 text-xs sm:px-4 sm:pb-4 leading-relaxed text-gray-300">
                  {HOW.map((h) => (
                    <li key={h} className="flex gap-2"><span className="text-accent">•</span><span>{h}</span></li>
                  ))}
                </ul>
              </details>
            </section>
          </div>
        </motion.div>
      )}
    </div>
  );
}
