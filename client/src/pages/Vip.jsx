import { useState, useEffect, useMemo, useRef } from 'react';
import { motion } from 'framer-motion';
import {
  FiAward,
  FiCheck,
  FiLock,
  FiZap,
  FiGift,
  FiTarget,
  FiTrendingUp,
  FiArrowDownCircle,
  FiChevronLeft,
  FiChevronRight,
} from '../icons/fi';
import { GiCrown } from 'react-icons/gi';
import { BsTrophy, BsStars, BsLightning } from 'react-icons/bs';
import { useCurrency } from '../contexts/CurrencyContext';
import { getWalletBalance } from '../services/api';
import usePageTitle from '../hooks/usePageTitle';
import PageHeader from '../components/PageHeader';
import { TIER_THRESHOLDS, getCurrentTier, getNextTier } from '../config/tiers';

// Cards: like the Deposit page, a thin border on the page colour (no fill).
const SURFACE = 'relative overflow-hidden rounded-3xl border border-white/[0.08]';

// The top card only: green gradient wash with a faint grid, fading out downward.
const HERO =
  'relative overflow-hidden rounded-3xl border border-white/[0.08] bg-gradient-to-br from-accent/[0.14] via-accent/[0.03] to-transparent';
const GRID_STYLE = {
  backgroundImage:
    'linear-gradient(to right, rgba(255,255,255,0.05) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.05) 1px, transparent 1px)',
  backgroundSize: '32px 32px',
  maskImage: 'linear-gradient(to bottom, black, transparent 85%)',
  WebkitMaskImage: 'linear-gradient(to bottom, black, transparent 85%)',
};

const LABEL = 'text-[11px] font-semibold uppercase tracking-[0.12em] text-gray-400';

const fadeUp = (delay = 0) => ({
  initial: { opacity: 0, y: 12 },
  animate: { opacity: 1, y: 0 },
  transition: { duration: 0.35, delay, ease: 'easeOut' },
});

// Shift a #rrggbb hex by `amt` per channel (positive = lighter), returned as
// an rgb() string: used to build the medallion gradient.
const shade = (hex, amt) => {
  const n = parseInt(hex.slice(1), 16);
  const clamp = (v) => Math.max(0, Math.min(255, v));
  const r = clamp((n >> 16) + amt);
  const g = clamp(((n >> 8) & 0xff) + amt);
  const b = clamp((n & 0xff) + amt);
  return `rgb(${r}, ${g}, ${b})`;
};

// Glossy tier medallion: radial body, inner rim shading and a crisp specular
// highlight (no blur / glow), the tier emoji embossed in the middle.
function TierMedal({ tier, size = 56, active = false, dim = false }) {
  return (
    <div
      className={`relative grid place-items-center rounded-full transition-opacity ${dim ? 'opacity-35 grayscale' : ''}`}
      style={{
        width: size,
        height: size,
        background: `radial-gradient(circle at 32% 26%, ${shade(tier.color, 70)}, ${tier.color} 52%, ${shade(tier.color, -70)} 100%)`,
        boxShadow: `inset 0 ${size * 0.04}px ${size * 0.08}px rgba(255,255,255,0.45), inset 0 -${size * 0.06}px ${size * 0.1}px rgba(0,0,0,0.4), 0 ${size * 0.06}px ${size * 0.12}px rgba(0,0,0,0.45)${active ? `, 0 0 0 ${Math.max(2, size * 0.035)}px #041b29, 0 0 0 ${Math.max(3, size * 0.055)}px ${tier.color}` : ''}`,
      }}
    >
      <span
        className="pointer-events-none absolute rounded-full"
        style={{
          top: size * 0.09, left: size * 0.24, width: size * 0.52, height: size * 0.28,
          background: 'linear-gradient(to bottom, rgba(255,255,255,0.55), rgba(255,255,255,0))',
        }}
      />
      <span className="relative" style={{ fontSize: size * 0.44, lineHeight: 1 }}>
        {tier.icon}
      </span>
    </div>
  );
}

const buildAchievements = (formatCurrency) => [
  { id: 'first_deposit', name: 'First Steps', description: 'Make your first deposit', icon: FiArrowDownCircle, category: 'wallet' },
  { id: 'first_win', name: 'Lucky Start', description: 'Win your first lottery prize', icon: BsTrophy, category: 'lottery' },
  { id: 'high_roller', name: 'High Roller', description: `Spend ${formatCurrency(10000)} total`, icon: FiZap, category: 'spending', threshold: 10000 },
  { id: 'big_spender', name: 'Big Spender', description: `Spend ${formatCurrency(50000)} total`, icon: BsStars, category: 'spending', threshold: 50000 },
  { id: 'lucky_streak', name: 'Lucky Streak', description: 'Win 3 times in a row', icon: BsLightning, category: 'lottery' },
  { id: 'collector', name: 'Number Collector', description: 'Own 10 numbers at once', icon: FiTarget, category: 'lottery', threshold: 10 },
];

const CATEGORY_LABELS = {
  wallet: 'Wallet',
  lottery: 'Lottery',
  spending: 'Spending',
};

function StatTile({ icon: Icon, label, value }) {
  return (
    <div className="flex items-center gap-3 rounded-2xl border border-white/[0.08] px-3.5 py-3">
      <div className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-white/[0.08]">
        <Icon className="h-4 w-4 text-accent" />
      </div>
      <div className="min-w-0">
        <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-gray-400 truncate">{label}</p>
        <p className="mt-0.5 truncate text-base font-bold tabular-nums text-white">{value}</p>
      </div>
    </div>
  );
}

function Vip() {
  usePageTitle('VIP & Rewards');

  const { formatCurrency } = useCurrency();
  const ACHIEVEMENTS = buildAchievements(formatCurrency);

  const [balance, setBalance] = useState({ balance: 0, totalSpent: 0, totalEarned: 0 });
  const [unlockedAchievements, setUnlockedAchievements] = useState([]);
  const ladderRef = useRef(null);
  const currentCardRef = useRef(null);

  useEffect(() => {
    getWalletBalance()
      .then((res) => { if (res?.data?.data) setBalance(res.data.data); })
      .catch(() => {});

    const saved = localStorage.getItem('achievements');
    if (saved) {
      try { setUnlockedAchievements(JSON.parse(saved)); } catch (_) { /* ignore */ }
    }
  }, []);

  const spent = balance.totalSpent || 0;
  const currentTier = useMemo(() => getCurrentTier(spent), [spent]);
  const nextTier = useMemo(() => getNextTier(currentTier), [currentTier]);
  const tierIndex = TIER_THRESHOLDS.findIndex((t) => t.name === currentTier.name);

  const tierProgress = useMemo(() => {
    if (!nextTier) return 100;
    const range = nextTier.min - currentTier.min;
    return Math.min(100, Math.max(0, ((spent - currentTier.min) / range) * 100));
  }, [spent, currentTier, nextTier]);

  // Keep the player's current tier in view on the ladder (scroll the row only,
  // never the page).
  useEffect(() => {
    const row = ladderRef.current;
    const card = currentCardRef.current;
    if (!row || !card) return;
    row.scrollTo({ left: card.offsetLeft - row.clientWidth / 2 + card.clientWidth / 2, behavior: 'smooth' });
  }, [tierIndex]);

  const scrollLadder = (dir) => {
    const row = ladderRef.current;
    if (row) row.scrollBy({ left: dir * row.clientWidth * 0.8, behavior: 'smooth' });
  };

  const unlockedCount = ACHIEVEMENTS.filter((a) => unlockedAchievements.includes(a.id)).length;
  const tierColor = currentTier.color;

  const stats = [
    { label: 'Total spent', value: formatCurrency(balance.totalSpent), icon: FiTrendingUp },
    { label: 'Total earned', value: formatCurrency(balance.totalEarned), icon: FiGift },
    { label: 'Active bonus', value: `+${currentTier.bonus}%`, icon: FiZap },
    { label: 'Achievements', value: `${unlockedCount}/${ACHIEVEMENTS.length}`, icon: FiAward },
  ];

  return (
    <div className="mx-auto space-y-4 pb-4">
      <PageHeader icon={GiCrown} title="VIP & Rewards" description="Climb the tiers and unlock bigger bonuses" />

      {/* ── Hero: current tier + progress ── */}
      <motion.section {...fadeUp(0)} className={HERO}>
        <div aria-hidden className="pointer-events-none absolute inset-0" style={GRID_STYLE} />
        {/* Thin tier-coloured accent line on top */}
        <div
          className="absolute inset-x-0 top-0 h-[2px]"
          style={{ background: `linear-gradient(90deg, transparent, ${tierColor}, transparent)` }}
        />
        <div className="relative grid gap-6 p-5 sm:p-6 lg:grid-cols-[1fr_minmax(0,22rem)] lg:gap-8">
          <div className="flex min-w-0 flex-col gap-5 sm:flex-row sm:items-center">
            <motion.div
              initial={{ scale: 0.85, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ type: 'spring', stiffness: 260, damping: 20 }}
              className="shrink-0"
            >
              <TierMedal tier={currentTier} size={104} active />
            </motion.div>

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className={LABEL}>Current tier</span>
                <span className="rounded-md border border-white/10 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-gray-300">
                  Level {tierIndex + 1} of {TIER_THRESHOLDS.length}
                </span>
              </div>
              <h2 className="mt-1.5 text-3xl font-bold leading-tight tracking-tight text-white sm:text-4xl">
                {currentTier.name}
              </h2>
              <p className="mt-1.5 text-sm text-gray-300">
                {currentTier.bonus > 0
                  ? <>You get a <span className="font-semibold text-accent">+{currentTier.bonus}%</span> bonus on all earnings.</>
                  : 'Start playing to unlock earning bonuses.'}
              </p>

              {nextTier ? (
                <div className="mt-4">
                  <div className="mb-2 flex items-end justify-between gap-3 text-xs">
                    <span className="tabular-nums text-gray-300">
                      <span className="font-semibold text-white">{formatCurrency(spent)}</span>
                      <span className="text-gray-500"> / {formatCurrency(nextTier.min)}</span>
                    </span>
                    <span className="font-bold tabular-nums text-white">{tierProgress.toFixed(0)}%</span>
                  </div>
                  <div className="h-2.5 overflow-hidden rounded-full bg-white/[0.08]">
                    <motion.div
                      initial={{ width: 0 }}
                      animate={{ width: `${tierProgress}%` }}
                      transition={{ duration: 1, ease: 'easeOut' }}
                      className="relative h-full rounded-full bg-accent"
                    >
                      <span className="absolute inset-x-0 top-0 h-1/2 rounded-full bg-white/25" />
                    </motion.div>
                  </div>
                </div>
              ) : (
                <div className="mt-4 inline-flex items-center gap-2 rounded-md border border-accent/50 bg-accent/15 px-3 py-1.5 text-xs font-semibold text-accent-100">
                  <GiCrown className="h-4 w-4" /> Top tier reached. You're VIP elite!
                </div>
              )}
            </div>
          </div>

          {/* Next tier card */}
          <div className="flex flex-col gap-3">
            {nextTier ? (
              <div className="flex items-center gap-4 rounded-2xl border border-white/[0.08] p-4">
                <TierMedal tier={nextTier} size={56} />
                <div className="min-w-0">
                  <p className={LABEL}>Next tier</p>
                  <p className="mt-0.5 truncate text-lg font-bold text-white">
                    {nextTier.name} <span className="text-sm font-semibold text-accent">+{nextTier.bonus}%</span>
                  </p>
                  <p className="text-xs text-gray-400">
                    <span className="font-semibold tabular-nums text-white">{formatCurrency(Math.max(0, nextTier.min - spent))}</span> more to unlock
                  </p>
                </div>
              </div>
            ) : null}
            <div className="grid grid-cols-2 gap-2.5">
              {stats.map((s) => <StatTile key={s.label} {...s} />)}
            </div>
          </div>
        </div>
      </motion.section>

      {/* ── Tier ladder ── */}
      <motion.section {...fadeUp(0.06)} className={SURFACE}>
        <div className="relative flex items-center justify-between gap-3 border-b border-white/[0.06] px-5 py-4">
          <h3 className="flex items-center gap-2 font-semibold text-white">
            <GiCrown className="h-[18px] w-[18px] text-accent" />
            Tier ladder
          </h3>
          <div className="flex items-center gap-2">
            <span className="hidden rounded-md border border-white/10 px-2 py-0.5 text-xs font-semibold tabular-nums text-gray-300 sm:inline">
              {TIER_THRESHOLDS.length} tiers
            </span>
            <button
              type="button"
              onClick={() => scrollLadder(-1)}
              aria-label="Scroll tiers left"
              className="grid h-8 w-8 place-items-center border border-white/10 text-gray-200 transition hover:border-white/25 hover:text-white active:translate-y-px"
            >
              <FiChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => scrollLadder(1)}
              aria-label="Scroll tiers right"
              className="grid h-8 w-8 place-items-center border border-white/10 text-gray-200 transition hover:border-white/25 hover:text-white active:translate-y-px"
            >
              <FiChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div
          ref={ladderRef}
          className="relative flex snap-x gap-3 overflow-x-auto overflow-y-hidden px-5 pb-5 pt-6 scrollbar-hide"
        >
          {TIER_THRESHOLDS.map((tier, i) => {
            const achieved = spent >= tier.min;
            const isCurrent = i === tierIndex;
            return (
              <div
                key={tier.name}
                ref={isCurrent ? currentCardRef : undefined}
                className={`relative w-[112px] shrink-0 snap-center rounded-xl border p-3 pt-4 text-center transition-colors ${
                  isCurrent
                    ? 'border-accent/60'
                    : achieved
                      ? 'border-white/[0.12]'
                      : 'border-white/[0.05]'
                }`}
              >
                {isCurrent && (
                  <span className="absolute -top-2.5 left-1/2 z-10 -translate-x-1/2 rounded-md bg-accent px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-dark-900">
                    Current
                  </span>
                )}
                {achieved && !isCurrent && (
                  <span className="absolute right-2 top-2 grid h-4 w-4 place-items-center rounded-full bg-emerald-500/20 text-emerald-400">
                    <FiCheck className="h-2.5 w-2.5" />
                  </span>
                )}
                {!achieved && (
                  <span className="absolute right-2 top-2 text-gray-500">
                    <FiLock className="h-3 w-3" />
                  </span>
                )}
                <div className="mb-2.5 flex justify-center">
                  <TierMedal tier={tier} size={50} dim={!achieved} />
                </div>
                <p className={`truncate text-[13px] font-semibold ${achieved ? 'text-white' : 'text-gray-400'}`}>{tier.name}</p>
                <p className={`mt-0.5 text-[11px] font-semibold ${tier.bonus > 0 ? (achieved ? 'text-accent' : 'text-gray-400') : 'text-gray-500'}`}>
                  {tier.bonus > 0 ? `+${tier.bonus}% bonus` : 'No bonus'}
                </p>
                <p className="mt-0.5 text-[11px] tabular-nums text-gray-500">{formatCurrency(tier.min)}+</p>
              </div>
            );
          })}
        </div>
      </motion.section>

      {/* ── Achievements ── */}
      <motion.section {...fadeUp(0.12)} className={SURFACE}>
        <div className="relative flex items-center justify-between gap-3 border-b border-white/[0.06] px-5 py-4">
          <h3 className="flex items-center gap-2 font-semibold text-white">
            <FiAward className="h-[18px] w-[18px] text-accent" />
            Achievements
          </h3>
          <span className="rounded-md border border-accent/40 px-2 py-0.5 text-xs font-semibold tabular-nums text-accent-100">
            {unlockedCount} / {ACHIEVEMENTS.length} unlocked
          </span>
        </div>

        <div className="relative grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 lg:grid-cols-3">
          {ACHIEVEMENTS.map((achievement) => {
            const isUnlocked = unlockedAchievements.includes(achievement.id);
            const Icon = achievement.icon;

            let progress = 0;
            if (achievement.threshold && achievement.category === 'spending') {
              progress = Math.min(100, (spent / achievement.threshold) * 100);
            }

            return (
              <div
                key={achievement.id}
                className={`relative flex gap-3.5 rounded-xl border p-4 transition-colors ${
                  isUnlocked
                    ? 'border-accent/40'
                    : 'border-white/[0.06] hover:border-white/[0.14]'
                }`}
              >
                <div className={`relative grid h-11 w-11 shrink-0 place-items-center rounded-xl border ${
                  isUnlocked
                    ? 'border-accent/50 text-accent-100'
                    : 'border-white/[0.08] text-gray-400'
                }`}>
                  <Icon className="h-5 w-5" />
                  {!isUnlocked && (
                    <span className="absolute -bottom-1 -right-1 grid h-5 w-5 place-items-center rounded-full border border-white/10 bg-dark-600">
                      <FiLock className="h-2.5 w-2.5 text-gray-400" />
                    </span>
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <h4 className={`text-sm font-semibold leading-tight ${isUnlocked ? 'text-white' : 'text-gray-200'}`}>
                      {achievement.name}
                    </h4>
                    {isUnlocked ? (
                      <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-accent text-dark-900">
                        <FiCheck className="h-3 w-3" />
                      </span>
                    ) : (
                      <span className="shrink-0 rounded-md border border-white/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-gray-400">
                        {CATEGORY_LABELS[achievement.category] || achievement.category}
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-xs text-gray-400">{achievement.description}</p>

                  {!isUnlocked && achievement.threshold && progress > 0 && (
                    <div className="mt-2.5">
                      <div className="h-1.5 overflow-hidden rounded-full bg-white/[0.08]">
                        <div className="h-full rounded-full bg-accent" style={{ width: `${progress}%` }} />
                      </div>
                      <p className="mt-1 text-[11px] tabular-nums text-gray-400">{progress.toFixed(0)}% complete</p>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </motion.section>
    </div>
  );
}

export default Vip;
