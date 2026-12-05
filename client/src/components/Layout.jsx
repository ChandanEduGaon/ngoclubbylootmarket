import { useState, useEffect, useRef } from 'react';
import { Outlet, Link, useLocation, useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  FiArrowLeft,
  FiHome,
  FiLogOut,
  FiMenu,
  FiX,
  FiClock,
  FiHelpCircle,
  FiFileText,
  FiShield,
  FiChevronRight,
  FiChevronDown,
  FiChevronsLeft,
  FiChevronsRight,
  FiCreditCard,
  FiUser,
  FiShare2,
  FiTrendingUp,
  FiPlay,
  FiBell,
  FiMail,
  FiInfo,
  FiHeart,
  FiLock,
  FiGift,
  FiDollarSign,
  FiSmartphone,
  FiMonitor,
  FiMessageCircle,
  FiArrowDownCircle,
  FiArrowUpRight,
  FiArrowUpCircle,
  FiDownload,
  FiBarChart2,
} from '../icons/fi';
import { GiCrown, GiSpades } from 'react-icons/gi';
import useStore from '../store/useStore';
import { useCurrency } from '../contexts/CurrencyContext';
import { rewriteAmounts } from '../utils/formatAmount';
import { getUnreadCount, getSocialLinks } from '../services/api';
import socketService from '../services/socket';
import { rememberGameVisit, GAME_CATEGORIES } from '../config/gamesCatalog';
import { ICON_OPTIONS } from './FloatingSocialIcons';
import SupportChat from './SupportChat';
import AppLoader from './AppLoader';
import SiteFooter from './SiteFooter';
import useAppInstall from '../hooks/useAppInstall';
import NotificationsDrawer from './NotificationsDrawer';
import { useRouteLoading } from '../contexts/RouteLoadingContext';
import BrandLogo from './BrandLogo';
import { isGameRoute } from '../utils/gameRoute';

// Mobile bottom navigation (unchanged set of destinations).
const navItems = [
  { path: '/', label: 'Home', icon: FiHome },
  { path: '/games', label: 'Games', icon: FiPlay, special: true },
  { path: '/bonus', label: 'Bonus', icon: FiGift, authRequired: true },
  { path: '/vip', label: 'VIP', icon: GiCrown, authRequired: true, iconClass: 'w-[22px] h-[22px]', vip: true },
  { path: '/promote', label: 'Promote', icon: FiShare2, authRequired: true },
  { path: '/history', label: 'History', icon: FiClock },
];

// Pill tabs in the top bar.
const headerTabs = [
  { path: '/', label: 'Home', icon: FiHome },
  { path: '/games', label: 'Games', icon: GiSpades },
  { path: '/bonus', label: 'Free money', icon: FiDollarSign },
  { path: '/options-trade', label: 'Options Trade', icon: FiTrendingUp },
];

// Sidebar menu. Entries with `children` are expandable groups (like Games);
// a child's ?tab= is matched against the URL to highlight the open section.
const sidebarMain = [
  {
    label: 'Games', icon: GiSpades, path: '/games',
    children: GAME_CATEGORIES.map((c) => ({
      label: c.label, icon: c.icon, path: c.id === 'lobby' ? '/games' : `/games?tab=${c.id}`,
    })),
  },
  { label: 'Options Trade', icon: FiTrendingUp, path: '/options-trade' },
  {
    label: 'Wallet', icon: FiCreditCard, path: '/wallet', authRequired: true,
    children: [
      { label: 'Deposit', icon: FiArrowDownCircle, path: '/wallet?tab=buy' },
      { label: 'Withdraw', icon: FiArrowUpRight, path: '/wallet?tab=withdraw' },
      { label: 'Payment methods', icon: FiCreditCard, path: '/wallet?tab=methods' },
      { label: 'Deposit history', icon: FiDownload, path: '/wallet?tab=deposits' },
      { label: 'Withdrawal history', icon: FiArrowUpCircle, path: '/wallet?tab=withdrawals' },
      { label: 'Analytics', icon: FiBarChart2, path: '/wallet?tab=analytics', desktopOnly: true },
    ],
  },
  { label: 'Bonuses', icon: FiGift, path: '/bonus', authRequired: true },
  { label: 'VIP Club', icon: GiCrown, path: '/vip', authRequired: true },
  { label: 'Refer & Earn', icon: FiShare2, path: '/promote', authRequired: true },
];

const sidebarMore = [
  {
    label: 'Help', icon: FiHelpCircle, path: '/faq',
    children: [
      { label: 'FAQ', icon: FiHelpCircle, path: '/faq' },
      { label: 'Rules', icon: FiFileText, path: '/rules' },
      { label: 'About Us', icon: FiInfo, path: '/about' },
      { label: 'Contact Us', icon: FiMail, path: '/contact' },
    ],
  },
  {
    label: 'Legal', icon: FiShield, path: '/terms',
    children: [
      { label: 'Responsible Gaming', icon: FiHeart, path: '/responsible-gaming' },
      { label: 'Security', icon: FiLock, path: '/security' },
      { label: 'Privacy', icon: FiShield, path: '/privacy' },
      { label: 'Terms of Service', icon: FiFileText, path: '/terms' },
    ],
  },
];

// Split a menu path like /wallet?tab=withdraw into its pathname and tab.
const splitPath = (path) => {
  const [pathname, query = ''] = path.split('?');
  return { pathname, tab: new URLSearchParams(query).get('tab') };
};
const isChildActive = (location, path) => {
  const { pathname, tab } = splitPath(path);
  const currentTab = new URLSearchParams(location.search).get('tab');
  if (location.pathname !== pathname) return false;
  // /wallet with no tab shows the deposit section on desktop.
  if (pathname === '/wallet' && tab === 'buy' && !currentTab) return true;
  return (tab || null) === (currentTab || null);
};
const isGroupActive = (location, group) =>
  group.children.some((c) => location.pathname === splitPath(c.path).pathname || location.pathname.startsWith(splitPath(c.path).pathname + '/'));

const SOCIAL_META = ICON_OPTIONS.reduce((acc, o) => { acc[o.value] = o; return acc; }, {});

const isPathActive = (pathname, path) =>
  path === '/' ? pathname === '/' : pathname === path || pathname.startsWith(`${path}/`);

function Logo() {
  return (
    <Link to="/" className="flex items-center gap-2 shrink-0">
      <BrandLogo size={36} />
      <span className="hidden sm:block text-[22px] font-black tracking-tight text-white leading-none">
        NGO<span className="font-light text-gray-400 ml-0.5">Club</span>
      </span>
    </Link>
  );
}

// Expandable sidebar group (expanded sidebar only). Opens by itself when one
// of its pages is showing.
function NavGroup({ group, badges, onNavigate }) {
  const location = useLocation();
  const groupActive = isGroupActive(location, group);
  const [open, setOpen] = useState(groupActive);
  useEffect(() => { if (groupActive) setOpen(true); }, [groupActive]);
  const Icon = group.icon;
  const groupBadge = group.badge ? badges[group.badge] : 0;

  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className={`w-full flex items-center gap-3 h-10 px-2.5 rounded-[16px] transition-colors ${
          groupActive ? 'bg-white/[0.07] text-white' : 'text-gray-200 hover:bg-white/5 hover:text-white'
        }`}
      >
        <Icon className={`w-5 h-5 shrink-0 ${groupActive ? 'text-white' : 'text-gray-400'}`} />
        <span className="text-[15px] font-medium truncate">{group.label}</span>
        {!open && groupBadge > 0 && (
          <span className="ml-auto min-w-[22px] h-5 px-1.5 rounded-full bg-red-500 text-white text-[11px] font-bold flex items-center justify-center leading-none">
            {groupBadge > 99 ? '99+' : groupBadge}
          </span>
        )}
        <FiChevronDown className={`${!open && groupBadge > 0 ? '' : 'ml-auto'} w-5 h-5 text-gray-400 transition-transform duration-200 ${open ? 'rotate-180' : ''}`} />
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="overflow-hidden"
          >
            <div className="ml-[21px] pl-3 border-l border-white/10 my-1 flex flex-col gap-0.5">
              {group.children.map((child) => {
                const active = isChildActive(location, child.path);
                const badge = child.badge ? badges[child.badge] : 0;
                return (
                  <Link
                    key={child.path}
                    to={child.path}
                    onClick={() => { onNavigate?.(); }}
                    className={`${child.desktopOnly ? 'hidden lg:flex' : 'flex'} items-center gap-2 h-8 px-2 rounded-[14px] text-[13px] transition-colors ${
                      active ? 'bg-accent/15 text-accent font-semibold' : 'text-gray-400 hover:text-white hover:bg-white/5'
                    }`}
                  >
                    <child.icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{child.label}</span>
                    {badge > 0 && (
                      <span className="ml-auto min-w-[20px] h-[18px] px-1.5 rounded-full bg-red-500 text-white text-[10px] font-bold flex items-center justify-center leading-none">
                        {badge > 99 ? '99+' : badge}
                      </span>
                    )}
                  </Link>
                );
              })}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function SidebarLink({ item, collapsed, active, badge, onNavigate }) {
  const Icon = item.icon;
  return (
    <Link
      to={item.path}
      title={collapsed ? item.label : undefined}
      onClick={() => { onNavigate?.(); }}
      className={`relative flex items-center rounded-[16px] transition-colors ${
        collapsed ? 'justify-center w-12 h-10 mx-auto' : 'gap-3 h-10 px-2.5'
      } ${active ? 'bg-white/[0.07] text-white' : 'text-gray-200 hover:bg-white/5 hover:text-white'}`}
    >
      <Icon className={`w-5 h-5 shrink-0 ${active ? 'text-white' : 'text-gray-400'}`} />
      {!collapsed && <span className="text-[15px] font-medium truncate">{item.label}</span>}
      {badge > 0 && (
        collapsed ? (
          <span className="absolute top-0.5 right-2 min-w-[16px] h-4 px-1 rounded-full bg-red-500 text-white text-[10px] font-bold flex items-center justify-center leading-none">
            {badge > 9 ? '9+' : badge}
          </span>
        ) : (
          <span className="ml-auto min-w-[28px] h-5 px-1.5 rounded-full bg-red-500 text-white text-xs font-bold flex items-center justify-center leading-none">
            {badge > 99 ? '99+' : badge}
          </span>
        )
      )}
    </Link>
  );
}

function SidebarContent({ collapsed, onNavigate, unreadNotifs, onOpenSupport, onLogout, socialLinks: links = [] }) {
  const appInstall = useAppInstall(); // device-aware app card (null = hide)
  const { user, isAuthenticated, isLoading, openAuth } = useStore();
  const { selectedCurrency, formatCurrency } = useCurrency();
  const location = useLocation();

  const showAuthItems = isAuthenticated || (isLoading && localStorage.getItem('token'));
  const visible = (list) => list.filter((i) => !i.authRequired || showAuthItems);
  const divider = <div className={`my-3 h-px bg-white/[0.06] ${collapsed ? 'mx-2' : 'mx-1'}`} />;
  const badges = { notifs: unreadNotifs };
  // Groups expand in place; in the collapsed icon rail each group is one icon.
  const renderEntry = (item) =>
    item.children && !collapsed ? (
      <NavGroup key={item.label} group={item} badges={badges} onNavigate={onNavigate} />
    ) : (
      <SidebarLink
        key={item.label}
        item={item}
        collapsed={collapsed}
        active={item.children ? isGroupActive(location, item) : isPathActive(location.pathname, item.path)}
        badge={item.badge ? badges[item.badge] : 0}
        onNavigate={onNavigate}
      />
    );

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* Scrollable part */}
      <div className={`flex-1 min-h-0 overflow-y-auto scrollbar-hide ${collapsed ? 'px-2 pt-4' : 'px-4 pt-4'}`}>
        {/* Profile */}
        {isLoading ? (
          <div className={`${collapsed ? 'w-10 h-10 mx-auto rounded-full' : 'h-11 rounded-[16px]'} bg-white/5 animate-pulse`} />
        ) : isAuthenticated ? (
          <Link
            to="/profile"
            onClick={onNavigate}
            title={collapsed ? user?.username : undefined}
            className={`flex items-center ${collapsed ? 'justify-center' : 'gap-3'} group`}
          >
            <div className={`relative shrink-0 rounded-full bg-dark-400 flex items-center justify-center ${collapsed ? 'w-10 h-10' : 'w-[45px] h-[45px]'}`}>
              <FiUser className={`text-gray-300 ${collapsed ? 'w-5 h-5' : 'w-[22px] h-[22px]'}`} />
              {unreadNotifs > 0 && <span className="absolute top-0 right-0 w-2.5 h-2.5 rounded-full bg-red-500 ring-2 ring-dark-600" />}
            </div>
            {!collapsed && (
              <>
                <div className="flex-1 min-w-0">
                  <p className="text-white font-semibold text-[17px] leading-tight truncate">{user?.username}</p>
                  <p className="text-[13px] text-gray-500 truncate mt-0.5">ID {user?.accountId || user?.id}</p>
                </div>
                <FiChevronRight strokeWidth={2.75} className="w-6 h-6 shrink-0 text-gray-400 group-hover:text-white group-hover:translate-x-0.5 transition" />
              </>
            )}
          </Link>
        ) : collapsed ? (
          <button type="button" onClick={() => { onNavigate?.(); openAuth('login'); }} title="Login" className="w-10 h-10 mx-auto rounded-full bg-dark-400 flex items-center justify-center">
            <FiUser className="w-5 h-5 text-gray-300" />
          </button>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => { onNavigate?.(); openAuth('login'); }} className="h-10 rounded-[16px] bg-dark-400 hover:bg-white/10 text-white text-sm font-semibold flex items-center justify-center transition-colors">
              Login
            </button>
            <button type="button" onClick={() => { onNavigate?.(); openAuth('register'); }} className="h-10 rounded-[16px] bg-accent hover:brightness-110 text-dark-900 text-sm font-semibold flex items-center justify-center transition">
              Register
            </button>
          </div>
        )}

        {/* Free money tile */}
        <Link
          to="/bonus"
          onClick={onNavigate}
          title={collapsed ? 'Free money' : undefined}
          className={`group relative block mt-3 overflow-hidden rounded-[22px] bg-gradient-to-r from-[#00819e] via-[#319da2] to-[#a7b09d] hover:brightness-110 transition ${
            collapsed ? 'w-12 h-[76px] mx-auto' : 'h-14'
          }`}
        >
          {/* Transparent cash cut-out (96×128 AVIF), placed like an object rather than a cover photo */}
          <img
            src="/stock/free-money.avif"
            alt=""
            draggable={false}
            className={collapsed
              ? 'absolute left-1/2 top-1 h-12 w-auto -translate-x-1/2 object-contain drop-shadow-[0_4px_6px_rgba(0,0,0,0.45)]'
              : 'absolute -right-1 -bottom-0.5 h-[60px] w-auto object-contain transition-transform duration-300 group-hover:scale-105'}
          />
          {collapsed ? (
            <span className="absolute inset-x-0 bottom-0 px-1 pb-1 pt-3 bg-gradient-to-t from-black/80 to-transparent text-[9px] font-bold leading-tight text-white">
              Free money
            </span>
          ) : (
            <span className="relative flex flex-col justify-center h-full pl-3 text-xs font-bold leading-tight text-white">
              <span>Free</span><span>money</span>
            </span>
          )}
        </Link>

        {divider}

        {/* Balance row */}
        {isAuthenticated && (
          <>
            <Link
              to="/wallet"
              onClick={onNavigate}
              title={collapsed ? 'Balance' : undefined}
              className={`flex items-center ${collapsed ? 'justify-center' : 'gap-3 px-1'} py-1`}
            >
              <div className="w-9 h-9 shrink-0 rounded-full bg-gradient-to-br from-amber-300 to-amber-600 flex items-center justify-center text-[#3b2400] text-sm font-black">
                {selectedCurrency?.symbol || '₹'}
              </div>
              {!collapsed && (
                <div className="min-w-0">
                  <p className="text-[15px] text-white leading-tight">Balance</p>
                  <p className="text-xs text-gray-400 truncate">{formatCurrency(user?.balance || 0, false)}</p>
                </div>
              )}
            </Link>
            {divider}
          </>
        )}

        <nav className="flex flex-col gap-0.5">
          {visible(sidebarMain).map((item) => renderEntry(item))}
        </nav>

        {divider}

        <nav className="flex flex-col gap-0.5 pb-3">
          {visible(sidebarMore).map((item) => renderEntry(item))}
          {isAuthenticated && (
            <button
              onClick={onLogout}
              title={collapsed ? 'Logout' : undefined}
              className={`flex items-center rounded-[16px] text-red-400 hover:bg-red-500/10 transition-colors ${
                collapsed ? 'justify-center w-12 h-10 mx-auto' : 'gap-3 h-10 px-2.5'
              }`}
            >
              <FiLogOut className="w-5 h-5 shrink-0" />
              {!collapsed && <span className="text-[15px] font-medium">Logout</span>}
            </button>
          )}
        </nav>
      </div>

      {/* Pinned bottom part */}
      <div className={`shrink-0 ${collapsed ? 'px-2' : 'px-4'} pb-3 pt-2 space-y-2`}>
        {appInstall && (() => {
          const AppIcon = appInstall.platform === 'android' || appInstall.platform === 'ios' ? FiSmartphone : FiMonitor;
          const cls = `flex w-full items-center rounded-[22px] text-left transition-colors ${
            collapsed
              ? 'justify-center w-12 h-12 mx-auto bg-accent text-dark-900'
              : 'gap-3 p-3 bg-dark-400 hover:bg-white/10'
          }`;
          const body = (
            <>
              <span className={`flex items-center justify-center shrink-0 ${collapsed ? '' : 'w-10 h-10 rounded-[16px] bg-accent text-dark-900'}`}>
                <AppIcon className="w-5 h-5" />
              </span>
              {!collapsed && (
                <>
                  <span className="flex-1 min-w-0">
                    <span className="block text-[11px] font-semibold text-white leading-tight truncate">{appInstall.title}</span>
                    <span className="block text-[10px] text-gray-400 leading-tight truncate">{appInstall.subtitle}</span>
                  </span>
                  <FiChevronRight className="w-4 h-4 text-gray-400" />
                </>
              )}
            </>
          );
          // Android downloads the APK; desktop/iOS run an action (install prompt / instructions).
          return appInstall.href ? (
            <a href={appInstall.href} download={appInstall.download} title={collapsed ? appInstall.title : undefined} className={cls}>
              {body}
            </a>
          ) : (
            <button type="button" onClick={appInstall.onClick} title={collapsed ? appInstall.title : undefined} className={cls}>
              {body}
            </button>
          );
        })()}

        {links.length > 0 && (
          <div className={collapsed ? 'grid grid-cols-2 gap-1 w-12 mx-auto p-1 rounded-[22px] bg-dark-400' : 'flex items-center gap-2'}>
            {links.slice(0, collapsed ? 4 : 5).map((link) => {
              const meta = SOCIAL_META[link.icon] || SOCIAL_META.website;
              const Icon = meta.Icon;
              return (
                <a
                  key={link.id}
                  href={link.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  title={link.name}
                  className={collapsed
                    ? 'w-5 h-5 flex items-center justify-center text-gray-300 hover:text-white'
                    : 'w-10 h-10 rounded-[16px] bg-dark-400 hover:bg-white/10 flex items-center justify-center text-gray-200 hover:text-white transition-colors'}
                >
                  <Icon className={collapsed ? 'w-3 h-3' : 'w-[18px] h-[18px]'} />
                </a>
              );
            })}
          </div>
        )}

        <div className={`h-px bg-white/[0.06] ${collapsed ? 'mx-1' : ''}`} />

        <button
          onClick={onOpenSupport}
          title={collapsed ? 'Support 24/7' : undefined}
          className={`flex items-center w-full rounded-[16px] hover:bg-white/5 transition-colors ${collapsed ? 'justify-center h-10' : 'gap-3 h-10 px-1'}`}
        >
          <span className="w-8 h-8 rounded-full bg-dark-400 flex items-center justify-center shrink-0">
            <FiMessageCircle className="w-4 h-4 text-white" />
          </span>
          {!collapsed && (
            <>
              <span className="text-[15px] font-medium text-white">Support</span>
              <span className="ml-auto px-2 py-0.5 rounded-full bg-accent text-dark-900 text-xs font-bold">24/7</span>
            </>
          )}
        </button>
      </div>
    </div>
  );
}

// Screens at least this wide dock the open sidebar beside the content;
// narrower laptops keep an icon rail and open the sidebar over the page.
const WIDE_QUERY = '(min-width: 1536px)';

function useMediaQuery(query) {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const mql = window.matchMedia(query);
    const onChange = () => setMatches(mql.matches);
    onChange();
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, [query]);
  return matches;
}

function Layout() {
  const [sidebarOpen, setSidebarOpen] = useState(false); // mobile drawer
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('sidebarCollapsed') === '1'); // wide-screen docked rail
  const [overlayOpen, setOverlayOpen] = useState(false); // laptop: sidebar opened over the page
  const isWide = useMediaQuery(WIDE_QUERY);
  const [supportOpen, setSupportOpen] = useState(false);
  const [notifsOpen, setNotifsOpen] = useState(false); // right-side notifications panel
  const [unreadNotifs, setUnreadNotifs] = useState(0);
  const { user, isAuthenticated, isLoading, logout, openAuth } = useStore();
  const { selectedCurrency, formatCurrency } = useCurrency();
  const location = useLocation();
  const navigate = useNavigate();
  const routeLoading = useRouteLoading();
  // Phones on a game page: only the game container is shown (no site header,
  // bottom nav, footer or game top row), plus a floating back button.
  const gamePage = isGameRoute(location.pathname);
  const goBack = () => {
    if ((window.history.state?.idx ?? 0) > 0) navigate(-1);
    else navigate('/games');
  };

  // Wide screens: expanded unless the user collapsed it. Laptops: rail unless opened as an overlay.
  const expanded = isWide ? !collapsed : overlayOpen;
  const showOverlay = !isWide && overlayOpen;

  const toggleSidebar = () => {
    if (!isWide) { setOverlayOpen((o) => !o); return; }
    setCollapsed((c) => {
      localStorage.setItem('sidebarCollapsed', c ? '0' : '1');
      return !c;
    });
  };

  // Close the laptop overlay with Escape, and when the screen becomes wide.
  useEffect(() => {
    if (!showOverlay) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setOverlayOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showOverlay]);
  useEffect(() => { if (isWide) setOverlayOpen(false); }, [isWide]);

  // Remember opened games for "Continue playing"; close the drawer/overlay on navigation.
  useEffect(() => {
    rememberGameVisit(location.pathname);
    setSidebarOpen(false);
    setOverlayOpen(false);
  }, [location.pathname]);

  // Connect socket globally so notifications work on every page
  useEffect(() => {
    const token = localStorage.getItem('token');
    socketService.connect(token);
  }, [isAuthenticated]);

  // Fetch unread count on auth change
  useEffect(() => {
    if (isAuthenticated) {
      getUnreadCount().then(res => setUnreadNotifs(res.data.data?.unread || 0)).catch(() => {});
    } else {
      setUnreadNotifs(0);
    }
  }, [isAuthenticated]);

  // Listen for real-time notifications — show toast + update count
  const [notifToast, setNotifToast] = useState(null);
  const notifTimerRef = useRef(null);

  useEffect(() => {
    const unsub = socketService.onNotification?.((notification) => {
      setUnreadNotifs(prev => prev + 1);
      setNotifToast(notification);
      if (notifTimerRef.current) clearTimeout(notifTimerRef.current);
      notifTimerRef.current = setTimeout(() => setNotifToast(null), 4000);
    });
    return () => {
      unsub?.();
      if (notifTimerRef.current) clearTimeout(notifTimerRef.current);
    };
  }, []);

  const handleLogout = () => {
    logout();
    navigate('/');
    setSidebarOpen(false);
  };

  // Social links: loaded once, shared by the sidebar and the footer.
  const [socialLinks, setSocialLinks] = useState([]);
  useEffect(() => {
    let cancelled = false;
    getSocialLinks()
      .then((res) => { if (!cancelled) setSocialLinks(res.data?.data || []); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

  const sidebarProps = {
    unreadNotifs,
    socialLinks,
    onOpenSupport: () => { setSidebarOpen(false); setOverlayOpen(false); setSupportOpen(true); },
    onLogout: handleLogout,
  };

  return (
    <div className="min-h-screen w-full bg-dark-600">
      {/* Laptop: dim the page while the sidebar is open over it */}
      <AnimatePresence>
        {showOverlay && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="hidden lg:block fixed inset-0 z-[39] bg-black/70"
            onClick={() => setOverlayOpen(false)}
          />
        )}
      </AnimatePresence>

      {/* Desktop sidebar (lg+): icon rail; open docked (wide screens) or over the page (laptops) */}
      <aside
        className={`hidden lg:block fixed left-0 top-0 h-screen z-40 bg-dark-600 border-r border-white/[0.06] transition-[width] duration-200 ${
          expanded ? 'w-[280px]' : 'w-16'
        } ${showOverlay ? 'shadow-[8px_0_32px_rgba(0,0,0,0.5)]' : ''}`}
      >
        <SidebarContent
          collapsed={!expanded}
          onNavigate={showOverlay ? () => setOverlayOpen(false) : undefined}
          {...sidebarProps}
        />
        <button
          onClick={toggleSidebar}
          aria-label={expanded ? 'Collapse sidebar' : 'Expand sidebar'}
          className="absolute -right-4 top-[126px] w-8 h-8 rounded-full bg-dark-400 border-4 border-dark-600 text-gray-300 hover:text-white flex items-center justify-center box-content"
        >
          {expanded ? <FiChevronsLeft className="w-4 h-4" /> : <FiChevronsRight className="w-4 h-4" />}
        </button>
      </aside>

      {/* Mobile drawer */}
      <AnimatePresence>
        {sidebarOpen && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              // Above the bottom nav (z-40) so it's dimmed too and a tap there closes the menu
              className="lg:hidden fixed inset-0 bg-black/70 backdrop-blur-sm z-[60]"
              onClick={() => setSidebarOpen(false)}
            />
            <motion.aside
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ type: 'spring', damping: 25, stiffness: 200 }}
              className="lg:hidden w-[280px] fixed left-0 top-0 h-screen z-[61] bg-dark-600 border-r border-white/[0.06] pt-safe pb-safe flex flex-col"
            >
              <div className="flex-1 min-h-0">
                <SidebarContent collapsed={false} onNavigate={() => setSidebarOpen(false)} {...sidebarProps} />
              </div>
            </motion.aside>
            {/* Close button floats outside the drawer, just past its right edge */}
            <motion.button
              initial={{ opacity: 0, scale: 0.8 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.8 }}
              transition={{ delay: 0.08, duration: 0.15 }}
              onClick={() => setSidebarOpen(false)}
              aria-label="Close menu"
              className="lg:hidden fixed z-[61] left-[292px] top-[calc(0.75rem+env(safe-area-inset-top))] w-10 h-10 rounded-full bg-dark-600 border border-white/10 text-white flex items-center justify-center shadow-lg"
            >
              <FiX className="w-5 h-5" />
            </motion.button>
          </>
        )}
      </AnimatePresence>

      {/* Main column */}
      <div className={`transition-[padding] duration-200 ${isWide && !collapsed ? 'lg:pl-[280px]' : 'lg:pl-16'}`}>
        {/* Header */}
        {/* On phones the Games page lets the header scroll away; its category tabs pin instead. */}
        <header className={`${location.pathname === '/games' ? 'relative lg:sticky' : 'sticky'} top-0 z-30 pt-safe bg-dark-600 border-b border-white/[0.06] lg:border-b-0 ${gamePage ? 'max-md:hidden' : ''}`}>
          <div className="max-w-[1600px] mx-auto h-16 lg:h-[72px] flex items-center gap-0 md:gap-3 lg:gap-6 px-3 sm:px-4 lg:px-12">
            <button
              className="lg:hidden p-2 -ml-1 text-gray-300 hover:text-white rounded-lg hover:bg-white/5"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open menu"
            >
              <FiMenu className="w-5 h-5" />
            </button>

            <Logo />

            <nav className="hidden md:flex items-center gap-0.5 p-1 rounded-[24px] bg-dark-400">
              {headerTabs.map((tab) => {
                const active = isPathActive(location.pathname, tab.path);
                return (
                  <Link
                    key={tab.path}
                    to={tab.path}
                    className={`flex items-center gap-1.5 h-9 px-3.5 rounded-[20px] text-sm font-semibold whitespace-nowrap transition-colors ${
                      active ? 'bg-accent text-dark-900' : 'text-gray-200 hover:text-white hover:bg-white/5'
                    }`}
                  >
                    <tab.icon className="w-4 h-4" />
                    {tab.label}
                  </Link>
                );
              })}
            </nav>

            <div className="ml-auto flex items-center gap-2 sm:gap-3">
              {isLoading ? (
                <>
                  <div className="w-36 h-11 rounded-xl bg-dark-400 animate-pulse" />
                  <div className="w-11 h-11 rounded-xl bg-dark-400 animate-pulse" />
                </>
              ) : isAuthenticated ? (
                <>
                  <div className="flex items-stretch h-10 sm:h-11 rounded-[20px] bg-dark-400">
                    <Link
                      to="/wallet"
                      className="flex items-center gap-2 px-2.5 sm:px-3 text-white hover:text-gray-200"
                    >
                      <span className="w-5 h-5 rounded-full bg-gradient-to-br from-amber-300 to-amber-600 flex items-center justify-center text-[10px] font-black text-[#3b2400]">
                        {selectedCurrency?.symbol || '₹'}
                      </span>
                      <span className="font-bold text-sm sm:text-[15px] whitespace-nowrap">
                        {formatCurrency(user?.balance || 0, false)}
                      </span>
                      <FiChevronDown className="hidden sm:block w-4 h-4 text-gray-400" />
                    </Link>
                    <Link
                      to="/wallet?tab=buy"
                      className="flex items-center gap-2 px-3 sm:px-5 rounded-[20px] bg-accent hover:brightness-110 text-dark-900 text-sm sm:text-[15px] font-bold transition"
                    >
                      <FiCreditCard className="w-[18px] h-[18px]" />
                      <span className="hidden sm:inline">Deposit</span>
                    </Link>
                  </div>

                  <button
                    type="button"
                    onClick={() => { setNotifsOpen(true); }}
                    aria-label="Notifications"
                    aria-haspopup="dialog"
                    className="relative w-10 h-10 sm:w-11 sm:h-11 rounded-[20px] bg-dark-400 hover:bg-white/10 flex items-center justify-center transition-colors"
                  >
                    <FiBell className="w-5 h-5 text-white" />
                    {unreadNotifs > 0 && (
                      <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-red-500 ring-2 ring-dark-600" />
                    )}
                  </button>
                </>
              ) : (
                <>
                  <button type="button" onClick={() => openAuth('login')} className="h-10 sm:h-11 px-4 sm:px-5 rounded-[20px] bg-dark-400 hover:bg-white/10 text-white text-sm font-semibold flex items-center transition-colors">
                    Login
                  </button>
                  <button type="button" onClick={() => openAuth('register')} className="h-10 sm:h-11 px-4 sm:px-5 rounded-[20px] bg-accent hover:brightness-110 text-dark-900 text-sm font-bold flex items-center transition">
                    Register
                  </button>
                </>
              )}
            </div>
          </div>
        </header>

        {/* Notification Toast */}
        <AnimatePresence>
          {notifToast && (
            <motion.div
              initial={{ y: -80, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: -80, opacity: 0 }}
              transition={{ type: 'spring', damping: 25, stiffness: 300 }}
              className="fixed top-16 left-0 right-0 mx-auto z-50 w-[calc(100%-2rem)] max-w-sm"
            >
              <div
                onClick={() => { setNotifToast(null); setNotifsOpen(true); }}
                className="flex items-start gap-3 p-4 rounded-xl bg-dark-400 border border-white/10 shadow-2xl shadow-black/40 cursor-pointer hover:border-accent/30 transition-colors"
              >
                <div className={`w-9 h-9 shrink-0 rounded-lg flex items-center justify-center ${
                  notifToast.type === 'personal' ? 'bg-blue-500/20' :
                  notifToast.type === 'update' ? 'bg-amber-500/20' : 'bg-accent/20'
                }`}>
                  <FiBell className={`w-4 h-4 ${
                    notifToast.type === 'personal' ? 'text-blue-400' :
                    notifToast.type === 'update' ? 'text-amber-400' : 'text-accent'
                  }`} />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-white truncate">{rewriteAmounts(notifToast.title)}</p>
                  <p className="text-xs text-gray-400 line-clamp-2 mt-0.5">{rewriteAmounts(notifToast.message)}</p>
                </div>
                <button
                  onClick={(e) => { e.stopPropagation(); setNotifToast(null); }}
                  className="shrink-0 p-1 text-gray-600 hover:text-white"
                >
                  <FiX className="w-3.5 h-3.5" />
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Page Content */}
        <main className={`relative max-w-[1600px] mx-auto px-3 sm:px-4 lg:px-12 py-2 sm:py-4 lg:py-5 min-h-[calc(100vh-4rem)] ${gamePage ? 'max-md:p-0 max-md:min-h-[100dvh]' : ''}`}>
          {/* Page-change loader: covers only this content area. */}
          <AppLoader show={routeLoading.show && routeLoading.mode === 'content'} variant="content" />
          <Outlet />
          {!location.pathname.startsWith('/games/') && (
            <div className={gamePage ? 'max-md:hidden' : undefined}>
              <SiteFooter socialLinks={socialLinks} onOpenSupport={() => setSupportOpen(true)} />
              <div className="h-[calc(4rem+env(safe-area-inset-bottom))] lg:h-6"></div>
            </div>
          )}
        </main>
      </div>

      {/* Phones on a game page: floating back button in place of the site header */}
      {gamePage && (
        <button
          type="button"
          data-game-back
          onClick={goBack}
          aria-label="Back"
          title="Back"
          className="md:hidden fixed z-[45] left-[calc(env(safe-area-inset-left)+0.5rem)] top-[calc(env(safe-area-inset-top)+0.625rem)] w-9 h-9 rounded-full bg-dark-400 border border-white/10 text-white flex items-center justify-center shadow-[0_4px_14px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.08)] active:scale-95 transition-transform"
        >
          <FiArrowLeft className="w-5 h-5" />
        </button>
      )}

      <SupportChat isOpen={supportOpen} onClose={() => setSupportOpen(false)} />
      <NotificationsDrawer
        open={notifsOpen && isAuthenticated}
        onClose={() => setNotifsOpen(false)}
        onUnreadChange={setUnreadNotifs}
      />

      {/* Mobile Bottom Navigation — hidden inside game pages */}
      <nav className={`fixed bottom-0 left-0 right-0 z-40 pb-safe lg:hidden bg-dark-600 border-t border-white/10 ${location.pathname.startsWith('/games/') || gamePage ? 'hidden' : ''}`}>
        <div>
          <div className="flex items-stretch justify-around h-14 px-1">
            {navItems
              .map(item => item.path === '/history' ? { path: '/wallet', label: 'Wallet', icon: FiCreditCard, authRequired: true } : item)
              .filter(item => !item.authRequired || isAuthenticated || (isLoading && localStorage.getItem('token')))
              .map((item) => {
                const isActive = location.pathname === item.path || (item.path === '/games' && location.pathname.startsWith('/games'));
                // Per-item visual theme: Games = purple, VIP = gold, rest = accent.
                const theme = item.special
                  ? {
                      text: 'text-purple-300',
                      tint: '192, 132, 252',
                      glow: 'drop-shadow-[0_0_8px_rgba(192,132,252,0.85)]',
                      dot: 'bg-purple-400',
                      idle: { scale: [1, 1.18, 1] },
                      idleT: { duration: 1.8, repeat: Infinity, ease: 'easeInOut' },
                    }
                  : item.vip
                    ? {
                        text: 'text-amber-300',
                        tint: '252, 211, 77',
                        glow: 'drop-shadow-[0_0_8px_rgba(252,211,77,0.9)]',
                        dot: 'bg-amber-300',
                        idle: { scale: [1, 1.1, 1], rotate: [0, -10, 10, 0] },
                        idleT: { duration: 2.4, repeat: Infinity, ease: 'easeInOut' },
                      }
                    : {
                        text: 'text-accent-400',
                        tint: '34, 197, 94',
                        glow: 'drop-shadow-[0_0_8px_rgba(0,212,170,0.75)]',
                        dot: null,
                        idle: null,
                        idleT: null,
                      };
                const highlighted = item.special || item.vip;
                return (
                  // Active tab: wider pill with icon + label side by side.
                  // Inactive tabs: icon only (label kept for screen readers).
                  <motion.div
                    key={item.path}
                    layout
                    transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                    className={`relative flex min-w-0 ${isActive ? 'flex-[2]' : 'flex-1'}`}
                  >
                    <Link
                      to={item.path}
                      aria-label={item.label}
                      aria-current={isActive ? 'page' : undefined}
                      className="relative flex flex-1 items-center justify-center"
                    >
                      {isActive && (
                        <motion.div
                          layoutId="navPill"
                          transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                          className="absolute inset-y-[7px] inset-x-0.5 rounded-[18px]"
                          style={{ backgroundColor: `rgba(${theme.tint}, 0.16)` }}
                        />
                      )}
                      <motion.div
                        whileTap={{ scale: 0.88 }}
                        className={`relative z-10 flex items-center justify-center gap-1 px-1 transition-colors ${
                          isActive || highlighted ? theme.text : 'text-gray-300/70'
                        }`}
                      >
                        <motion.span
                          animate={isActive ? { scale: 1.05 } : (highlighted ? theme.idle : { scale: 1 })}
                          transition={isActive ? { type: 'spring', stiffness: 500, damping: 24 } : (highlighted ? theme.idleT : { type: 'spring', stiffness: 500, damping: 24 })}
                          className="relative shrink-0"
                        >
                          {highlighted && !isActive && (
                            <span className={`absolute -top-1 -right-1.5 w-1.5 h-1.5 rounded-full ${theme.dot} animate-pulse`} />
                          )}
                          <item.icon
                            className={`${item.iconClass || 'w-5 h-5'} ${(isActive || highlighted) ? theme.glow : ''}`}
                          />
                        </motion.span>
                        <AnimatePresence initial={false}>
                          {isActive && (
                            <motion.span
                              key="label"
                              initial={{ opacity: 0, x: -6 }}
                              animate={{ opacity: 1, x: 0 }}
                              exit={{ opacity: 0, x: -6 }}
                              transition={{ duration: 0.18 }}
                              className="text-[11px] font-semibold leading-none whitespace-nowrap"
                            >
                              {item.label}
                            </motion.span>
                          )}
                        </AnimatePresence>
                      </motion.div>
                    </Link>
                  </motion.div>
                );
              })}
          </div>
        </div>
      </nav>
    </div>
  );
}

export default Layout;
