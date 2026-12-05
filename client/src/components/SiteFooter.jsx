import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import {
  FiArrowUp,
  FiSmartphone,
  FiMonitor,
  FiGift,
  FiMessageCircle,
  FiExternalLink,
  FiCopy,
  FiShield,
} from '../icons/fi';
import { ICON_OPTIONS } from './FloatingSocialIcons';
import { copyToClipboard } from '../utils/clipboard';
import useAppInstall from '../hooks/useAppInstall';
import BrandLogo, { BRAND_LOGO_SRC } from './BrandLogo';

const SOCIAL_META = ICON_OPTIONS.reduce((acc, o) => { acc[o.value] = o; return acc; }, {});
const OFFICIAL_SITE = 'lootmarket.store';

const COLUMNS = [
  {
    title: 'Information',
    links: [
      { label: 'Rules', to: '/rules' },
      { label: 'FAQ', to: '/faq' },
      { label: 'About Us', to: '/about' },
      { label: 'Contact Us', to: '/contact' },
    ],
  },
  {
    title: 'Categories',
    split: true,
    links: [
      { label: 'Lobby', to: '/games' },
      { label: 'Lottery', to: '/games?tab=lottery' },
      { label: 'Crash', to: '/games?tab=crash' },
      { label: 'Instant', to: '/games?tab=instant' },
      { label: 'Third Party', to: '/games?tab=third-party' },
      { label: 'Options Trade', to: '/options-trade' },
      { label: 'Bonuses', to: '/bonus' },
      { label: 'VIP Club', to: '/vip' },
      { label: 'Refer & Earn', to: '/promote' },
    ],
  },
  {
    title: 'Legal',
    links: [
      { label: 'Responsible Gaming', to: '/responsible-gaming' },
      { label: 'Security', to: '/security' },
      { label: 'Privacy', to: '/privacy' },
      { label: 'Terms of Service', to: '/terms' },
    ],
  },
];

function ActionCard({ title, badge, text, icon: Icon, action }) {
  return (
    <div className="flex items-center gap-3 rounded-2xl border border-white/[0.05] bg-dark-600/50 px-3.5 py-3">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/[0.05]">
        <Icon className="h-4 w-4 text-gray-400" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-1.5 text-[13px] font-semibold leading-snug text-gray-200">
          {title}
          {badge && <span className="rounded-full bg-white/10 px-1.5 text-[10px] font-semibold text-gray-300">{badge}</span>}
        </p>
        <p className="truncate text-[11px] text-gray-500">{text}</p>
      </div>
      {action}
    </div>
  );
}

const actionBtn =
  'flex h-8 shrink-0 items-center justify-center rounded-xl bg-white/[0.05] px-3 text-xs font-semibold text-gray-300 transition-colors hover:bg-white/[0.1] hover:text-white';

export default function SiteFooter({ socialLinks = [], onOpenSupport }) {
  const year = new Date().getFullYear();
  const appInstall = useAppInstall();

  return (
    <footer className="relative isolate overflow-hidden mt-10 border-t border-white/[0.05] pt-6 text-gray-500 lg:mt-12 lg:pt-7">
      {/* Watermark: the brand logo, large, grey and faint behind the footer. The
          "NGO CLUB" lettering sits at 46% / 66% of the artwork, so that point
          is pinned to the footer's centre on both axes. */}
      <img
        src={BRAND_LOGO_SRC}
        alt=""
        aria-hidden
        draggable={false}
        decoding="async"
        loading="lazy"
        className="pointer-events-none select-none absolute -z-10 left-1/2 top-1/2 -translate-x-[46%] -translate-y-[40%] sm:-translate-y-[66%] w-[26rem] sm:w-[32rem] lg:w-[38rem] max-w-none grayscale opacity-[0.07] mix-blend-screen"
      />
      {/* Logo row */}
      <div className="flex items-center gap-3">
        <Link to="/" className="flex shrink-0 items-center gap-1.5 opacity-80 transition-opacity hover:opacity-100">
          <BrandLogo size={24} />
          <span className="text-base font-black tracking-tight text-gray-200">
            NGO<span className="ml-0.5 font-light text-gray-500">Club</span>
          </span>
        </Link>
        <span className="h-px flex-1 bg-white/[0.05]" />
        <button
          type="button"
          onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
          aria-label="Back to top"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/[0.05] text-gray-400 transition-colors hover:bg-white/10 hover:text-white"
        >
          <FiArrowUp className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Action cards */}
      <div className={`mt-4 grid gap-2 sm:grid-cols-2 ${appInstall ? 'lg:grid-cols-3' : ''}`}>
        {/* Device-aware: APK on Android, install prompt on desktop, steps on iPhone; hidden otherwise */}
        {appInstall && (
          <ActionCard
            title={appInstall.title}
            text={appInstall.subtitle}
            icon={appInstall.platform === 'android' || appInstall.platform === 'ios' ? FiSmartphone : FiMonitor}
            action={
              appInstall.href ? (
                <a href={appInstall.href} download={appInstall.download} className={actionBtn}>{appInstall.actionLabel}</a>
              ) : (
                <button type="button" onClick={appInstall.onClick} className={actionBtn}>{appInstall.actionLabel}</button>
              )
            }
          />
        )}
        <ActionCard
          title="Bonuses"
          text="Check-in, cashback and milestones"
          icon={FiGift}
          action={<Link to="/bonus" className={actionBtn}>Claim</Link>}
        />
        <ActionCard
          title="Support"
          badge="24/7"
          text="Questions? We're here to help"
          icon={FiMessageCircle}
          action={<button type="button" onClick={onOpenSupport} className={actionBtn}>Contact</button>}
        />
      </div>

      {/* Links + info card */}
      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,340px)] lg:gap-8">
        <div className="grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-[auto_auto_auto] sm:justify-start sm:gap-x-10">
          {COLUMNS.map((col) => (
            <div key={col.title} className={col.split ? 'col-span-2 sm:col-span-1' : ''}>
              <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-gray-400">{col.title}</p>
              <ul className={col.split ? 'grid grid-cols-2 gap-x-6 gap-y-1.5' : 'space-y-1.5'}>
                {col.links.map((l) => (
                  <li key={l.to}>
                    <Link to={l.to} className="whitespace-nowrap text-[13px] text-gray-500 transition-colors hover:text-gray-200">
                      {l.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <div className="self-start rounded-2xl border border-white/[0.05] bg-dark-600/50 px-3.5">
          <Link to="/promote" className="group flex items-center justify-between gap-3 py-2.5">
            <span>
              <span className="block text-[11px] text-gray-500">Partner program</span>
              <span className="block text-[13px] font-semibold text-gray-300">Refer &amp; Earn</span>
            </span>
            <FiExternalLink className="h-3.5 w-3.5 text-gray-500 group-hover:text-gray-200" />
          </Link>
          <div className="h-px bg-white/[0.05]" />
          <button
            type="button"
            onClick={() => copyToClipboard(OFFICIAL_SITE).then(() => toast.success('Address copied'))}
            className="group flex w-full items-center justify-between gap-3 py-2.5 text-left"
          >
            <span>
              <span className="block text-[11px] text-gray-500">Official website — only trust this address</span>
              <span className="block text-[13px] font-semibold text-gray-300">{OFFICIAL_SITE}</span>
            </span>
            <FiCopy className="h-3.5 w-3.5 text-gray-500 group-hover:text-gray-200" />
          </button>
        </div>
      </div>

      {/* Social links */}
      {socialLinks.length > 0 && (
        <div className="mt-6 flex flex-wrap items-center gap-1.5 border-t border-white/[0.05] pt-4">
          {socialLinks.map((link) => {
            const meta = SOCIAL_META[link.icon] || SOCIAL_META.website;
            const Icon = meta.Icon;
            return (
              <a
                key={link.id}
                href={link.url}
                target="_blank"
                rel="noopener noreferrer"
                title={link.name}
                aria-label={link.name}
                className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/[0.05] text-gray-400 transition-colors hover:bg-white/10 hover:text-white"
              >
                <Icon className="h-4 w-4" />
              </a>
            );
          })}
        </div>
      )}

      <div className="mt-4 flex items-center justify-between gap-4 pb-2">
        <p className="text-[11px] text-gray-600">© {year} NGO Club. All rights reserved.</p>
        <div className="flex shrink-0 items-center gap-2">
          <span className="inline-flex h-7 items-center rounded-[15px] border border-white/10 px-2.5 text-[11px] font-bold leading-none text-gray-400">18+</span>
          <Link
            to="/responsible-gaming"
            className="inline-flex h-7 items-center gap-1.5 rounded-[15px] border border-emerald-500/20 bg-emerald-500/[0.06] px-2.5 text-[11px] font-bold leading-none text-emerald-300/80 hover:text-emerald-300"
          >
            <FiShield className="h-3.5 w-3.5" /> Play responsibly
          </Link>
        </div>
      </div>
    </footer>
  );
}
