import { useEffect, useState, useRef } from 'react';
import { Routes, Route, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { Toaster, ToastBar } from 'react-hot-toast';
import useStore from './store/useStore';
import { CurrencyProvider } from './contexts/CurrencyContext';
import Layout from './components/Layout';
import AdminLayout from './components/AdminLayout';
import Home from './pages/Home';
import Leaderboard from './pages/Leaderboard';
import History from './pages/History';
import FAQ from './pages/FAQ';
import Rules from './pages/Rules';
import Privacy from './pages/Privacy';
import Terms from './pages/Terms';
import Contact from './pages/Contact';
import About from './pages/About';
import ResponsibleGaming from './pages/ResponsibleGaming';
import Security from './pages/Security';
import Profile from './pages/Profile';
import AuthModal from './components/AuthModal';
import AdminLogin from './pages/admin/AdminLogin';
import AdminDashboard from './pages/admin/AdminDashboard';
import AdminUsers from './pages/admin/AdminUsers';
import AdminDraws from './pages/admin/AdminDraws';
import AdminSettings from './pages/admin/AdminSettings';
import AdminSocialLinks from './pages/admin/AdminSocialLinks';
import AdminDeposits from './pages/admin/AdminDeposits';
import AdminWithdrawals from './pages/admin/AdminWithdrawals';
import AdminWinners from './pages/admin/AdminWinners';
import AdminRoles from './pages/admin/AdminRoles';
import AdminSmmQueue from './pages/admin/AdminSmmQueue';
import AdminPayments from './pages/admin/AdminPayments';
import AdminSupport from './pages/admin/AdminSupport';
import NumberDetail from './pages/NumberDetail';
import Wallet from './pages/Wallet';
import Promote from './pages/Promote';
import Bonus from './pages/Bonus';
import Vip from './pages/Vip';
import Games from './pages/games/Games';
import Lottery from './pages/games/Lottery';
import MutkaKing from './pages/games/MutkaKing';
import UnoKing from './pages/games/UnoKing';
import CoinFlip from './pages/games/CoinFlip';
import DiceRoll from './pages/games/DiceRoll';
import LuckySpin from './pages/games/LuckySpin';
import BalloonPop from './pages/games/BalloonPop';
import Limbo from './pages/games/Limbo';
import ArrowRoulette from './pages/games/ArrowRoulette';
import EggHatch from './pages/games/EggHatch';
import CrashGame from './pages/games/Crash';
import RouletteGame from './pages/games/Roulette';
import BigSixGame from './pages/games/BigSix';
import JewelsGame from './pages/games/Jewels';
import OptionsTrade from './pages/games/OptionsTrade';
import Notifications from './pages/Notifications';
import AdminNotifications from './pages/admin/AdminNotifications';
import AdminAnalytics from './pages/admin/AdminAnalytics';
import AdminBanners from './pages/admin/AdminBanners';
import AdminMedia from './pages/admin/AdminMedia';
import AdminThirdParty from './pages/admin/AdminThirdParty';
import useTracking from './hooks/useTracking';
import AppLoader from './components/AppLoader';
import { RouteLoadingContext } from './contexts/RouteLoadingContext';
import FreezeOverlay from './components/FreezeOverlay';
import { subscribe as subscribePending, getPending, reset as resetPending } from './utils/loadingTracker';
import { GAME_ROUTE } from './utils/gameRoute';

function PrivateRoute({ children }) {
  const { isAuthenticated, isLoading } = useStore();
  const location = useLocation();

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-dark-800">
        <div className="w-12 h-12 border-3 border-accent border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  // Remember where the user was going; the login popup sends them back there.
  return isAuthenticated ? children : <Navigate to="/login" state={{ from: `${location.pathname}${location.search}` }} replace />;
}

// /login and /register no longer have their own pages: they open the login
// popup over the home page. Keeps old links, redirects from protected pages
// and referral links (/register?ref=CODE) working.
function AuthRoute({ mode }) {
  const { isAuthenticated, isLoading, openAuth } = useStore();
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    if (isLoading) return;
    if (!isAuthenticated) {
      openAuth(mode, {
        redirectTo: location.state?.from,
        referralCode: new URLSearchParams(location.search).get('ref') || undefined,
      });
    }
    navigate('/', { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLoading]);

  return null;
}

function AdminRoute({ children }) {
  const { isAuthenticated, isLoading, user } = useStore();

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-dark-800">
        <div className="w-12 h-12 border-3 border-accent border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/admin/login" />;
  }

  if (!user?.isAdmin) {
    return <Navigate to="/" />;
  }

  return children;
}

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => { window.scrollTo(0, 0); }, [pathname]);
  return null;
}

// Shows the branded overlay loader on every route change AND on initial app
// boot. No fixed timer — the loader stays visible until ALL of:
//   1. The browser reports `document.readyState === 'complete'`
//      (initial mount only — covers scripts/images/fonts).
//   2. The new route has actually painted at least one frame
//      (double-RAF after the location change).
//   3. Every HTTP request initiated by the new route has settled — the
//      axios interceptors push/pop a global counter (`loadingTracker`).
//      Mark a request as `{ silent: true }` to skip the counter (use for
//      background polls so the overlay never sticks forever).
//
// `SETTLE_DELAY_MS` is a tiny debounce after `pending` reaches 0 so the
// loader doesn't flash off between two back-to-back requests where the
// gap is shorter than a frame.
const SETTLE_DELAY_MS = 120;
// Anti-flicker: a page change only shows the loader if it is still loading
// after SHOW_DELAY_MS (fast pages appear directly, no flash), and once shown
// the loader stays at least MIN_VISIBLE_MS (no blink on/off).
const SHOW_DELAY_MS = 200;
const MIN_VISIBLE_MS = 350;

// Routes that are NOT wrapped in the app shell (sidebar/header). These always
// get the full-screen loader; everything else only loads in the content area.
const OUTSIDE_SHELL = [];

// Game pages with a game container (not the /games list or the lottery page), plus Options Trade.
// (GAME_ROUTE lives in utils/gameRoute.js, shared with Layout.)

function RouteLoader({ children }) {
  const { pathname } = useLocation();
  // True once the first page has finished loading: from then on the shell is
  // on screen, so page changes only need a loader over the content area.
  const bootedRef = useRef(false);
  const isAdminRoute = pathname.startsWith('/admin');
  // Visible immediately on first boot; later page changes start hidden.
  const [show, setShow] = useState(true);
  const showRef = useRef(true);
  const shownAtRef = useRef(Date.now());
  const initialLoadDone = useRef(false);
  const paintedRef = useRef(false);
  const timers = useRef({ settle: null, show: null, hide: null });

  const setVisible = (v) => {
    showRef.current = v;
    if (v) shownAtRef.current = Date.now();
    setShow(v);
  };

  useEffect(() => {
    const T = timers.current;
    clearTimeout(T.settle);
    clearTimeout(T.hide);
    clearTimeout(T.show);
    paintedRef.current = false;
    // Drop any stale in-flight counter from the previous route — prevents
    // an aborted/orphaned request from pinning the overlay.
    resetPending();

    const isBoot = !initialLoadDone.current;
    // Page change: reveal the loader only if loading takes noticeably long.
    if (!isBoot && !showRef.current) {
      T.show = setTimeout(() => setVisible(true), SHOW_DELAY_MS);
    }

    let raf1, raf2;
    let cancelled = false;

    const finish = () => {
      clearTimeout(T.show); // fast page: the loader never appears
      if (!showRef.current) return;
      const left = Math.max(0, MIN_VISIBLE_MS - (Date.now() - shownAtRef.current));
      T.hide = setTimeout(() => { if (!cancelled) setVisible(false); }, isBoot ? 0 : left);
    };

    const tryHide = () => {
      if (cancelled) return;
      if (!paintedRef.current) return;       // not painted yet
      if (getPending() > 0) return;          // requests still in flight
      // All clear. Debounce briefly to absorb back-to-back requests.
      clearTimeout(T.settle);
      T.settle = setTimeout(() => {
        if (!cancelled && paintedRef.current && getPending() === 0) finish();
      }, SETTLE_DELAY_MS);
    };

    // Re-check whenever the pending count changes.
    const unsubscribe = subscribePending(() => tryHide());

    // Once the new page has painted, mark it and re-check.
    const markPainted = () => {
      raf1 = requestAnimationFrame(() => {
        raf2 = requestAnimationFrame(() => {
          if (cancelled) return;
          paintedRef.current = true;
          tryHide();
        });
      });
    };

    const cleanup = () => {
      cancelled = true;
      unsubscribe();
      if (raf1) cancelAnimationFrame(raf1);
      if (raf2) cancelAnimationFrame(raf2);
      clearTimeout(T.settle);
      clearTimeout(T.show);
      clearTimeout(T.hide);
    };

    if (isBoot && document.readyState !== 'complete') {
      // First mount + document still loading. Wait for window 'load',
      // then start counting paint frames.
      const onLoad = () => {
        initialLoadDone.current = true;
        markPainted();
      };
      window.addEventListener('load', onLoad, { once: true });
      return () => {
        cleanup();
        window.removeEventListener('load', onLoad);
      };
    }

    initialLoadDone.current = true;
    markPainted();
    return cleanup;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  useEffect(() => {
    if (!show) bootedRef.current = true;
  }, [show]);

  const inShell = !isAdminRoute && !OUTSIDE_SHELL.includes(pathname);
  // Game pages draw their own loader inside the game container (GameLoader),
  // so the app loader stays off. The very first boot still uses the full
  // overlay: the app shell isn't on screen yet.
  const isGameRoute = GAME_ROUTE.test(pathname);
  const mode = !bootedRef.current || !inShell ? 'full' : isGameRoute ? 'game' : 'content';

  // Admin routes never show the route loader — they poll continuously,
  // which would otherwise keep the overlay pinned.
  const visible = show && !isAdminRoute;

  return (
    <RouteLoadingContext.Provider value={{ show: visible, mode }}>
      {/* Full-screen overlay: first boot and pages outside the shell only.
          Inside the shell, Layout renders the loader over <main> instead. */}
      {!isAdminRoute && <AppLoader show={visible && mode === 'full'} />}
      {children}
    </RouteLoadingContext.Provider>
  );
}

function TrackingInit() {
  useTracking();
  return null;
}

function App() {
  const { checkAuth } = useStore();

  useEffect(() => {
    checkAuth();
  }, [checkAuth]);

  return (
    <CurrencyProvider>
      <Toaster
        position="top-center"
        containerStyle={{ top: '50%', left: '50%', right: 'auto', bottom: 'auto', transform: 'translate(-50%, -50%)' }}
        toastOptions={{
          style: {
            background: '#111921',
            color: '#fff',
            border: '1px solid #1e2a36',
            width: 'max-content',
            minWidth: "250px"
          },
          success: {
            iconTheme: {
              primary: '#00d4aa',
              secondary: '#0a0e13',
            },
          },
          error: {
            iconTheme: {
              primary: '#ef4444',
              secondary: '#fff',
            },
          },
        }}
      >
        {(t) => (
          <ToastBar
            toast={t}
            style={{
              ...t.style,
              // Opacity-only fade, ease-in-out (overrides the default slide/scale).
              animation: 'none',
              opacity: t.visible ? 1 : 0,
              transition: 'opacity 0.3s ease-in-out',
            }}
          />
        )}
      </Toaster>
      <ScrollToTop />
      <TrackingInit />
      <FreezeOverlay />
      <RouteLoader>
      <Routes>
        {/* Public Routes */}
        <Route path="/login" element={<AuthRoute mode="login" />} />
        <Route path="/register" element={<AuthRoute mode="register" />} />

        {/* Admin Routes */}
        <Route path="/admin/login" element={<AdminLogin />} />
        <Route path="/admin" element={<AdminRoute><AdminLayout /></AdminRoute>}>
          <Route index element={<AdminDashboard />} />
          <Route path="draws" element={<AdminDraws />} />
          <Route path="winners" element={<AdminWinners />} />
          <Route path="roles" element={<AdminRoles />} />
          <Route path="smm-queue" element={<AdminSmmQueue />} />
          <Route path="users" element={<AdminUsers />} />
          <Route path="payments" element={<AdminPayments />} />
          <Route path="deposits" element={<AdminDeposits />} />
          <Route path="withdrawals" element={<AdminWithdrawals />} />
          <Route path="support" element={<AdminSupport />} />
          <Route path="notifications" element={<AdminNotifications />} />
          <Route path="analytics" element={<AdminAnalytics />} />
          <Route path="settings" element={<AdminSettings />} />
          <Route path="social-links" element={<AdminSocialLinks />} />
          <Route path="banners" element={<AdminBanners />} />
          <Route path="media" element={<AdminMedia />} />
          <Route path="third-party" element={<AdminThirdParty />} />
        </Route>

        {/* Main App Routes */}
        <Route path="/" element={<Layout />}>
          <Route index element={<Home />} />
          <Route path="number/:number" element={<NumberDetail />} />
          <Route path="wallet" element={<PrivateRoute><Wallet /></PrivateRoute>} />
          {/* Withdraw is now a section of the wallet; keep the old URL working. */}
          <Route path="wallet/withdraw" element={<Navigate to="/wallet?tab=withdraw" replace />} />
          <Route path="checkout" element={<Navigate to="/wallet?tab=buy" replace />} />
          <Route path="profile" element={<PrivateRoute><Profile /></PrivateRoute>} />
          <Route path="promote" element={<PrivateRoute><Promote /></PrivateRoute>} />
          <Route path="bonus" element={<PrivateRoute><Bonus /></PrivateRoute>} />
          <Route path="vip" element={<PrivateRoute><Vip /></PrivateRoute>} />
          <Route path="options-trade" element={<OptionsTrade />} />
          <Route path="invest" element={<Navigate to="/options-trade" replace />} />
          <Route path="notifications" element={<PrivateRoute><Notifications /></PrivateRoute>} />
          <Route path="games" element={<Games />} />
          <Route path="games/lottery" element={<PrivateRoute><Lottery /></PrivateRoute>} />
          <Route path="games/mutka-king" element={<PrivateRoute><MutkaKing /></PrivateRoute>} />
          <Route path="games/uno-king" element={<PrivateRoute><UnoKing /></PrivateRoute>} />
          <Route path="games/shuffle-card" element={<Navigate to="/games" replace />} />
          <Route path="games/coin-flip" element={<CoinFlip />} />
          <Route path="games/dice-roll" element={<DiceRoll />} />
          <Route path="games/lucky-spin" element={<LuckySpin />} />
          <Route path="games/balloon-pop" element={<BalloonPop />} />
          <Route path="games/limbo" element={<Limbo />} />
          <Route path="games/arrow-roulette" element={<ArrowRoulette />} />
          <Route path="games/egg-hatch" element={<EggHatch />} />
          <Route path="games/crash" element={<CrashGame />} />
          <Route path="games/roulette" element={<RouletteGame />} />
          <Route path="games/big-six" element={<BigSixGame />} />
          <Route path="games/jewels" element={<JewelsGame />} />
          <Route path="leaderboard" element={<Leaderboard />} />
          {/* Winners page was removed; old links go home instead of a blank screen. */}
          <Route path="winners" element={<Navigate to="/" replace />} />
          <Route path="history" element={<History />} />
          <Route path="faq" element={<FAQ />} />
          <Route path="rules" element={<Rules />} />
          <Route path="privacy" element={<Privacy />} />
          <Route path="terms" element={<Terms />} />
          <Route path="contact" element={<Contact />} />
          <Route path="about" element={<About />} />
          <Route path="responsible-gaming" element={<ResponsibleGaming />} />
          <Route path="security" element={<Security />} />
        </Route>
      </Routes>
      </RouteLoader>
      <AuthModal />
    </CurrencyProvider>
  );
}

export default App;
