import { useState, useEffect } from 'react';
import { copyToClipboard } from '../utils/clipboard';
import { motion } from 'framer-motion';
import {
  FiShare2,
  FiCopy,
  FiCheck,
  FiUsers,
  FiDollarSign,
  FiClock,
  FiLink,
  FiUserPlus,
  FiGift,
  FiArrowRight,
} from '../icons/fi';
import toast from 'react-hot-toast';
import { generateReferralCode, getReferralStats, getReferralList } from '../services/api';
import PageHeader from '../components/PageHeader';
import { useCurrency } from '../contexts/CurrencyContext';

import { BrandWatermark } from '../components/BrandLogo';
// Cards: like the Deposit page, a thin border on the page colour (no fill).
const SURFACE = 'relative overflow-hidden rounded-3xl border border-white/[0.08]';

const LABEL = 'text-[11px] font-semibold uppercase tracking-[0.12em] text-gray-400';

const STEPS = [
  { icon: FiLink, title: 'Share your link', text: 'Send your personal invite link to friends or post it anywhere.' },
  { icon: FiUserPlus, title: 'Friends join', text: 'They sign up with your link and are linked to you for good.' },
  { icon: FiGift, title: 'Earn commission', text: 'Get a share of their activity, paid straight into your wallet.' },
];

const fadeUp = (delay = 0) => ({
  initial: { opacity: 0, y: 12 },
  animate: { opacity: 1, y: 0 },
  transition: { duration: 0.35, delay, ease: 'easeOut' },
});

const formatDate = (dateStr) => {
  if (!dateStr) return '-';
  return new Date(dateStr).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
};

const formatTimeAgo = (dateStr) => {
  if (!dateStr) return '-';
  const diffMs = Date.now() - new Date(dateStr).getTime();
  const mins = Math.floor(diffMs / 60000);
  const hours = Math.floor(diffMs / 3600000);
  const days = Math.floor(diffMs / 86400000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  if (hours < 24) return `${hours}h ago`;
  if (days < 7) return `${days}d ago`;
  return formatDate(dateStr);
};

function StatTile({ icon: Icon, label, value, tone = 'text-white' }) {
  return (
    <div className="flex items-center gap-3 rounded-2xl border border-white/[0.08] px-4 py-3.5">
      <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-white/[0.08]">
        <Icon className="h-[18px] w-[18px] text-accent" />
      </div>
      <div className="min-w-0">
        <p className={LABEL}>{label}</p>
        <p className={`mt-0.5 truncate text-xl font-bold tabular-nums ${tone}`}>{value}</p>
      </div>
    </div>
  );
}

function Skeleton() {
  return (
    <div className="space-y-4 animate-pulse">
      <div className="h-14 w-56 rounded-xl border border-white/[0.06]" />
      <div className="h-64 rounded-3xl border border-white/[0.06]" />
      <div className="grid gap-3 sm:grid-cols-3">
        {[0, 1, 2].map((i) => <div key={i} className="h-28 rounded-3xl border border-white/[0.06]" />)}
      </div>
      <div className="h-56 rounded-3xl border border-white/[0.06]" />
    </div>
  );
}

function Promote() {
  const { formatCurrency } = useCurrency();
  const [stats, setStats] = useState(null);
  const [referrals, setReferrals] = useState([]);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [copied, setCopied] = useState(null); // 'link' | 'code' | null

  useEffect(() => {
    (async () => {
      try {
        const [statsRes, listRes] = await Promise.all([getReferralStats(), getReferralList()]);
        setStats(statsRes.data.data);
        setReferrals(listRes.data.data || []);
      } catch (error) {
        console.error('Failed to fetch referral data:', error);
        toast.error('Failed to load referral data');
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const handleGenerateCode = async () => {
    setGenerating(true);
    try {
      const response = await generateReferralCode();
      if (response.data.success) {
        setStats((prev) => ({ ...prev, referralCode: response.data.data.referralCode }));
        toast.success('Referral link created!');
      }
    } catch {
      toast.error('Failed to generate referral code');
    } finally {
      setGenerating(false);
    }
  };

  const referralLink = stats?.referralCode
    ? `${window.location.origin}/register?ref=${stats.referralCode}`
    : null;

  const copy = (what) => {
    const text = what === 'code' ? stats?.referralCode : referralLink;
    if (!text) return;
    copyToClipboard(text);
    setCopied(what);
    toast.success(what === 'code' ? 'Code copied!' : 'Referral link copied!');
    setTimeout(() => setCopied((c) => (c === what ? null : c)), 2000);
  };

  const share = async () => {
    if (!referralLink) return;
    if (navigator.share) {
      try {
        await navigator.share({ title: 'Join me', text: 'Sign up with my invite link:', url: referralLink });
      } catch { /* share sheet dismissed */ }
    } else {
      copy('link');
    }
  };

  if (loading) return <Skeleton />;

  const totalReferrals = stats?.totalReferrals || 0;
  const totalCommission = stats?.totalCommission || 0;

  return (
    <div className="mx-auto space-y-4">
      <PageHeader icon={FiShare2} title="Promote" description="Invite friends and earn commission" />

      {/* Hero: invite link + stats */}
      <motion.section {...fadeUp(0)} className={SURFACE}>
        <div className="relative grid gap-6 p-5 sm:p-6 lg:grid-cols-[1fr_minmax(0,20rem)] lg:gap-8">
          <div className="min-w-0">
            <span className="inline-flex items-center gap-1.5 rounded-md border border-accent/40 px-2 py-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-accent-100">
              <FiGift className="h-3.5 w-3.5" />
              Referral program
            </span>
            <h2 className="mt-3 text-2xl font-bold leading-tight tracking-tight text-white sm:text-[28px]">
              Invite friends. <span className="text-accent">Earn on every move.</span>
            </h2>
            <p className="mt-2 max-w-xl text-sm leading-relaxed text-gray-300">
              Share your personal link. Every friend who joins with it earns you commission on their activity,
              credited to your wallet automatically.
            </p>

            {stats?.referralCode ? (
              <div className="mt-5 space-y-3">
                <p className={LABEL}>Your invite link</p>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <div className="flex min-w-0 flex-1 items-center gap-2.5 rounded-xl border border-white/10 px-3.5 py-3">
                    <FiLink className="h-4 w-4 shrink-0 text-gray-400" />
                    <span className="truncate font-mono text-sm text-gray-200" title={referralLink}>
                      {referralLink}
                    </span>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => copy('link')}
                      className="flex h-12 flex-1 items-center justify-center gap-2 bg-accent px-5 font-semibold text-dark-900 shadow-[0_3px_0_0_theme(colors.accent.700)] transition hover:brightness-110 active:translate-y-[2px] active:shadow-[0_1px_0_0_theme(colors.accent.700)] sm:flex-none"
                    >
                      {copied === 'link' ? <FiCheck className="h-5 w-5" /> : <FiCopy className="h-5 w-5" />}
                      {copied === 'link' ? 'Copied' : 'Copy link'}
                    </button>
                    <button
                      type="button"
                      onClick={share}
                      aria-label="Share invite link"
                      className="grid h-12 w-12 shrink-0 place-items-center border border-white/10 text-white transition hover:border-white/25 active:translate-y-px"
                    >
                      <FiShare2 className="h-5 w-5" />
                    </button>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-sm text-gray-400">
                  <span>Invite code</span>
                  <button
                    type="button"
                    onClick={() => copy('code')}
                    className="inline-flex items-center gap-1.5 rounded-md border border-dashed border-accent/50 px-2.5 py-1 font-mono font-semibold tracking-wider text-accent-100 transition hover:border-accent"
                    aria-label="Copy invite code"
                  >
                    {stats.referralCode.toUpperCase()}
                    {copied === 'code' ? <FiCheck className="h-3.5 w-3.5" /> : <FiCopy className="h-3.5 w-3.5 opacity-70" />}
                  </button>
                </div>
              </div>
            ) : (
              <div className="mt-5">
                <button
                  type="button"
                  onClick={handleGenerateCode}
                  disabled={generating}
                  className="inline-flex h-12 items-center gap-2 bg-accent px-6 font-semibold text-dark-900 shadow-[0_3px_0_0_theme(colors.accent.700)] transition hover:brightness-110 active:translate-y-[2px] active:shadow-[0_1px_0_0_theme(colors.accent.700)] disabled:pointer-events-none disabled:opacity-50"
                >
                  {generating ? (
                    <>
                      <span className="h-5 w-5 animate-spin rounded-full border-2 border-dark-900 border-t-transparent" />
                      Creating link…
                    </>
                  ) : (
                    <>
                      <FiLink className="h-5 w-5" />
                      Get my invite link
                    </>
                  )}
                </button>
              </div>
            )}
          </div>

          <div className="grid content-start gap-3 sm:grid-cols-2 lg:grid-cols-1">
            <StatTile icon={FiUsers} label="Friends joined" value={totalReferrals} />
            <StatTile
              icon={FiDollarSign}
              label="Commission earned"
              value={formatCurrency(totalCommission)}
              tone={totalCommission > 0 ? 'text-emerald-400' : 'text-white'}
            />
          </div>
        </div>
      </motion.section>

      {/* How it works */}
      <motion.section {...fadeUp(0.08)} aria-label="How it works">
        <div className="grid gap-3 sm:grid-cols-3">
          {STEPS.map(({ icon: Icon, title, text }, i) => (
            <div key={title} className={`${SURFACE} p-5`}>
              <div className="relative flex items-start gap-3.5">
                <div className="relative grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-white/[0.08]">
                  <Icon className="h-5 w-5 text-accent" />
                  <span className="absolute -right-1.5 -top-1.5 grid h-5 w-5 place-items-center rounded-full bg-accent text-[11px] font-bold text-dark-900">
                    {i + 1}
                  </span>
                </div>
                <div className="min-w-0">
                  <h3 className="font-semibold text-white">{title}</h3>
                  <p className="mt-1 text-[13px] leading-relaxed text-gray-400">{text}</p>
                </div>
                {i < STEPS.length - 1 && (
                  <FiArrowRight className="absolute -right-1 top-3 hidden h-4 w-4 text-gray-600 lg:block" aria-hidden />
                )}
              </div>
            </div>
          ))}
        </div>
      </motion.section>

      {/* Referred users */}
      <motion.section {...fadeUp(0.16)} className={SURFACE}>
        <div className="relative flex items-center justify-between gap-3 border-b border-white/[0.06] px-5 py-4">
          <h3 className="flex items-center gap-2 font-semibold text-white">
            <FiUsers className="h-[18px] w-[18px] text-accent" />
            Your friends
          </h3>
          <span className="rounded-md border border-white/10 px-2 py-0.5 text-xs font-semibold tabular-nums text-gray-300">
            {referrals.length}
          </span>
        </div>

        {referrals.length > 0 ? (
          <>
            <div className="relative hidden grid-cols-[1fr_auto_6rem] gap-4 px-5 pt-3 pb-1 sm:grid">
              <span className={LABEL}>Player</span>
              <span className={LABEL}>Joined</span>
              <span className={`${LABEL} text-right`}>When</span>
            </div>
            <ul className="relative space-y-1.5 p-3 sm:pt-2">
              {referrals.map((r, i) => (
                <motion.li
                  key={r.username}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: Math.min(i, 12) * 0.03 }}
                  className="grid grid-cols-[1fr_auto] items-center gap-4 rounded-xl border border-white/[0.06] px-3 py-2.5 transition-colors hover:border-white/[0.14] sm:grid-cols-[1fr_auto_6rem]"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-accent/40 text-sm font-bold text-accent-100">
                      {(r.username?.[0] || '?').toUpperCase()}
                    </div>
                    <p className="truncate text-[13px] font-medium text-white">{r.username}</p>
                  </div>
                  <span className="hidden text-[13px] tabular-nums text-gray-300 sm:block">{formatDate(r.joinedAt)}</span>
                  <span className="flex items-center justify-end gap-1.5 text-xs text-gray-400">
                    <FiClock className="h-3.5 w-3.5" />
                    {formatTimeAgo(r.joinedAt)}
                  </span>
                </motion.li>
              ))}
            </ul>
          </>
        ) : (
          <div className="relative isolate px-6 py-12 text-center">
            <BrandWatermark />
            <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl border border-dashed border-white/15">
              <FiUserPlus className="h-6 w-6 text-gray-400" />
            </div>
            <p className="mt-4 font-semibold text-white">No friends yet</p>
            <p className="mx-auto mt-1 max-w-xs text-sm text-gray-400">
              Share your invite link. Friends who join will show up here.
            </p>
            {referralLink && (
              <button
                type="button"
                onClick={share}
                className="mt-5 inline-flex h-10 items-center gap-2 border border-accent/50 px-4 text-sm font-semibold text-accent-100 transition hover:border-accent"
              >
                <FiShare2 className="h-4 w-4" />
                Share invite link
              </button>
            )}
          </div>
        )}
      </motion.section>
    </div>
  );
}

export default Promote;
