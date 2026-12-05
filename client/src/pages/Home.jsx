import { useState, useEffect, useRef } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  FiZap,
  FiAward,
  FiChevronRight,
  FiArrowUpRight,
  FiArrowDownRight,
  FiSend,
  FiShoppingCart,
  FiHeart,
  FiPlay,
  FiGrid,
  FiGift,
  
  FiClock,
  FiDollarSign,
  FiShield,
  FiUsers,
  FiCheckCircle,
  FiTrendingUp,
  FiHeadphones,
  FiRefreshCw,
  FiDownload,
  FiX,
  FiLock,
  FiChevronLeft,
} from "../icons/fi";
import {
  GiTrophy,
  GiJetFighter,
  GiPokerHand,
} from "react-icons/gi";
import { Link, useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import OnboardingGuide from "../components/OnboardingGuide";
import FloatingSocialIcons from "../components/FloatingSocialIcons";
import BannerCarousel from "../components/BannerCarousel";
import { LOTTERY_GAMES, CRASH_GAMES, LIVE_CASINO_GAMES, INSTANT_GAMES, getRecentGames } from "../config/gamesCatalog";
import { SectionHeader, GameRow } from "../components/GameRows";
import { getRecentActivities, getThirdPartyGames, getWalletBalance } from "../services/api";
import socketService from "../services/socket";
import useStore from "../store/useStore";
import { useCurrency } from "../contexts/CurrencyContext";
import usePageTitle from "../hooks/usePageTitle";
import BrandLogo from "../components/BrandLogo";

// Rotating safety notices warning against scams / fake platforms.
const SAFETY_NOTICES = [
  "Important: The only real and official platform is lootmarket.store. Any other website, app, or link using the NGO Club name or logo is fake and created to steal your money. Always check the address bar before you log in or deposit.",
  "We will NEVER ask for your password, OTP, PIN, or screen-sharing access — not on call, not on chat, not anywhere. Anyone who asks for these is a scammer trying to take over your account. Keep them strictly private.",
  "All deposits and withdrawals are processed only inside your wallet on the official site. We do not have any \"agents\", \"managers\", or middlemen. If someone asks you to pay them directly to add or withdraw balance, it is 100% a scam.",
  "Beware of fake NGO Club clones, cloned websites, and Telegram or WhatsApp groups promising guaranteed wins, fixed games, or hacking tricks. No one can guarantee a win — these offers exist only to cheat you out of your money.",
  "Never scan a QR code or make a UPI payment to any number shared in DMs, Telegram, WhatsApp, or comments. Real payments happen only through the secure wallet inside the official app — never to a personal account.",
  "Official support replies to you only inside the app. We will never call, DM, or message you first asking for money, account details, or remote access. If you receive such a message, ignore it and report it immediately.",
  "Watch out for impersonators using our name, logo, or screenshots to look real. When in doubt, do not click any forwarded link — type lootmarket.store directly into your browser and bookmark it so you always reach the genuine site.",
  "Protect your account: use a strong, unique password, never let anyone log in on your behalf, and never share your login. Your account and your balance are your responsibility — keep your credentials to yourself at all times.",
  "If an offer sounds too good to be true — free cash for sharing your password, 'double your deposit instantly', or 'guaranteed jackpot' — it is a scam. Genuine bonuses appear only inside the official app under the Bonus section.",
  "Stay safe: bookmark lootmarket.store, avoid links from unknown sources, and never install APKs or apps shared by strangers claiming to be NGO Club. Only download from the official website to make sure your money and data stay protected.",
];

// Stock-photo slides shown in the hero slot when the admin has not uploaded any banners.
const HERO_SLIDES = [
  { title: ["Daily", "Jackpot"], subtitle: "Play. Win. Repeat.", cta: "Play now", to: "/games", image: "/stock/hero-car.jpg", pos: "object-[70%_center]", tint: "from-black/75 via-black/30" },
  { title: ["VIP Club"], subtitle: "Join & Win", cta: "More details", to: "/vip", image: "/stock/casino.jpg", pos: "object-center", tint: "from-[#0b2236]/90 via-[#0b2236]/40" },
  { title: ["Instant", "Games"], subtitle: "Win up to 200x", cta: "Play now", to: "/games?tab=instant", image: "/stock/arcade.jpg", pos: "object-center", tint: "from-[#1a0b36]/90 via-[#1a0b36]/40" },
  { title: ["Options", "Trade"], subtitle: "Up or Down in seconds", cta: "Trade now", to: "/options-trade", image: "/stock/invest.jpg", pos: "object-[70%_center]", tint: "from-black/80 via-black/40" },
  { title: ["Refer", "& Earn"], subtitle: "Invite friends, get rewards", cta: "Invite now", to: "/promote", image: "/stock/gamer.jpg", pos: "object-[60%_center]", tint: "from-black/80 via-black/40" },
];
const HERO_INTERVAL = 5000;

function HeroSlider() {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const count = HERO_SLIDES.length;
  const go = (step) => setIndex((i) => (i + step + count) % count);

  // Auto-slide. Depends on index so the timer restarts after any manual change.
  useEffect(() => {
    if (paused) return undefined;
    const id = setTimeout(() => setIndex((i) => (i + 1) % count), HERO_INTERVAL);
    return () => clearTimeout(id);
  }, [paused, count, index]);

  // Touch swipe (mobile). A horizontal swipe changes slide and swallows the
  // click that would otherwise open the slide's link.
  const touch = useRef({ x: 0, y: 0, dx: 0, swiped: false });
  const onTouchStart = (e) => {
    touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY, dx: 0, swiped: false };
    setPaused(true);
  };
  const onTouchMove = (e) => {
    touch.current.dx = e.touches[0].clientX - touch.current.x;
  };
  const onTouchEnd = () => {
    const { dx } = touch.current;
    if (Math.abs(dx) > 40) {
      touch.current.swiped = true;
      go(dx < 0 ? 1 : -1);
    }
    setPaused(false);
  };
  const onClickCapture = (e) => {
    if (touch.current.swiped) {
      e.preventDefault();
      e.stopPropagation();
      touch.current.swiped = false;
    }
  };

  return (
    <div
      className="group/hero relative w-full aspect-[9/4] sm:aspect-[3/1] lg:aspect-auto lg:h-full overflow-hidden rounded-[40px] bg-dark-700 touch-pan-y select-none"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onTouchStart={onTouchStart}
      onTouchMove={onTouchMove}
      onTouchEnd={onTouchEnd}
      onClickCapture={onClickCapture}
    >
      {HERO_SLIDES.map((slide, i) => (
        <Link
          key={slide.image}
          to={slide.to}
          aria-hidden={i !== index}
          tabIndex={i === index ? 0 : -1}
          className={`group absolute inset-0 transition-opacity duration-700 ${i === index ? "opacity-100 z-[1]" : "opacity-0 pointer-events-none"}`}
        >
          <img
            src={slide.image}
            alt=""
            fetchpriority={i === 0 ? "high" : "auto"}
            loading={i === 0 ? "eager" : "lazy"}
            className={`absolute inset-0 w-full h-full object-cover ${slide.pos} transition-transform duration-[6000ms] ease-out ${i === index ? "scale-105" : "scale-100"}`}
          />
          <div className={`absolute inset-0 bg-gradient-to-r ${slide.tint} to-transparent`} />
          <div className="relative h-full flex flex-col justify-center p-4 sm:p-5 lg:p-6">
            <h2 className="font-['Oswald',sans-serif] text-white font-semibold uppercase leading-[0.9] text-[32px] sm:text-5xl lg:text-[72px]">
              {slide.title.map((line, n) => (
                <span key={n} className="block">{line}</span>
              ))}
            </h2>
            <p className="mt-2 sm:mt-3 font-['Oswald',sans-serif] text-white/90 font-medium uppercase tracking-wide text-sm sm:text-lg lg:text-2xl">
              {slide.subtitle}
            </p>
            <span className="mt-3 sm:mt-4 lg:mt-5 self-start px-4 py-1.5 sm:py-2 rounded-2xl bg-white text-dark-900 text-xs sm:text-sm font-semibold shadow-lg group-hover:bg-gray-100 transition-colors">
              {slide.cta}
            </span>
          </div>
        </Link>
      ))}

      {/* Dark corner fade behind the arrows, fades in with them on hover */}
      <div className="pointer-events-none absolute inset-0 z-[2] hidden md:block opacity-0 transition-opacity duration-300 group-hover/hero:opacity-100 bg-[radial-gradient(130%_120%_at_100%_100%,rgba(0,0,0,0.75)_0%,rgba(0,0,0,0.35)_28%,transparent_50%)]" />
      {/* Prev / next — bottom-right corner; shown on hover (desktop), swipe on mobile */}
      <div className="absolute z-[3] right-3 bottom-3 hidden md:flex gap-1.5 p-1.5 rounded-3xl bg-white/10 backdrop-blur-md opacity-0 translate-y-1 transition duration-200 group-hover/hero:opacity-100 group-hover/hero:translate-y-0 focus-within:opacity-100 focus-within:translate-y-0">
        <button
          onClick={() => go(-1)}
          aria-label="Previous slide"
          className="w-8 h-8 sm:w-10 sm:h-10 rounded-lg bg-white/15 hover:bg-white/30 text-white flex items-center justify-center transition-colors"
        >
          <FiChevronLeft className="w-5 h-5" />
        </button>
        <button
          onClick={() => go(1)}
          aria-label="Next slide"
          className="w-8 h-8 sm:w-10 sm:h-10 rounded-lg bg-white/25 hover:bg-white/40 text-white flex items-center justify-center transition-colors"
        >
          <FiChevronRight className="w-5 h-5" />
        </button>
      </div>

      {/* Progress dots — bottom left on mobile, centre on larger screens */}
      <div className="absolute z-[2] left-5 sm:left-1/2 sm:-translate-x-1/2 bottom-4 sm:bottom-6 flex items-center gap-1.5">
        {HERO_SLIDES.map((s, i) => (
          <button
            key={s.image}
            onClick={() => setIndex(i)}
            aria-label={`Go to slide ${i + 1}`}
            className={`h-1.5 rounded-full transition-all ${i === index ? "w-6 bg-white" : "w-1.5 bg-white/40 hover:bg-white/70"}`}
          />
        ))}
      </div>
    </div>
  );
}

// cutout: the image is a transparent cut-out (e.g. the cash stack), placed on
// the bottom-right like an object instead of filling the right side as a photo.
function PromoCard({ to, title, subtitle, image, gradient, footer = false, cutout = false }) {
  return (
    <Link
      to={to}
      className={`group relative block overflow-hidden rounded-[40px] ${cutout ? 'bg-gradient-to-r' : 'bg-gradient-to-br'} ${gradient} h-[108px] sm:h-[136px] lg:h-full`}
    >
      {cutout ? (
        <img
          src={image}
          alt=""
          loading="lazy"
          draggable={false}
          className="absolute -right-1 bottom-0 h-[85%] w-auto object-contain transition-transform duration-300 origin-bottom-right group-hover:scale-105"
        />
      ) : (
        <img
          src={image}
          alt=""
          loading="lazy"
          className="absolute right-0 inset-y-0 h-full w-[65%] object-cover [mask-image:linear-gradient(to_right,transparent,black_40%)] transition-transform duration-500 group-hover:scale-105"
        />
      )}
      <div className="relative h-full flex flex-col p-4">
        <p className="text-white text-sm sm:text-[15px] font-semibold">{title}</p>
        <p className="mt-1.5 text-white/80 text-xs sm:text-[13px] leading-snug max-w-[55%]">{subtitle}</p>
        {footer && (
          <p className="mt-auto hidden sm:flex items-center gap-1.5 text-white/90 text-[13px]">
            <span className="w-3.5 h-3.5 rounded-full border-2 border-white/80 flex items-center justify-center">
              <span className="w-1.5 h-1.5 rounded-full bg-white" />
            </span>
            Claim your bonuses
          </p>
        )}
      </div>
    </Link>
  );
}

function Home() {
  usePageTitle("Home");
  const { formatCurrency } = useCurrency();

  const formatActivityDescription = (activity) => {
    if (!activity?.description) return "";
    if (!activity?.amount) return activity.description;
    return activity.description.replace(
      `${activity.amount}Z`,
      formatCurrency(activity.amount),
    );
  };

  const [recentActivities, setRecentActivities] = useState([]);
  const [noticeIdx, setNoticeIdx] = useState(0); // rotating safety-notice index
  const [recentGames] = useState(getRecentGames);
  const lotteryRowRef = useRef(null);
  const crashRowRef = useRef(null);
  const liveCasinoRowRef = useRef(null);
  const instantRowRef = useRef(null);

  // Third-party games (admin catalog) — opening one is gated behind a deposit.
  const navigate = useNavigate();
  const { isAuthenticated } = useStore();
  const [thirdPartyGames, setThirdPartyGames] = useState([]);
  const [hasDeposited, setHasDeposited] = useState(false);
  const [depositPrompt, setDepositPrompt] = useState(false);

  useEffect(() => {
    getThirdPartyGames()
      .then((res) => setThirdPartyGames(res.data?.data || []))
      .catch(() => setThirdPartyGames([]));
  }, []);

  useEffect(() => {
    if (!isAuthenticated) { setHasDeposited(false); return; }
    getWalletBalance()
      .then((res) => setHasDeposited((res.data?.data?.totalDeposited || 0) > 0))
      .catch(() => {});
  }, [isAuthenticated]);

  const handleThirdPartyClick = (game) => {
    if (!isAuthenticated) { navigate("/login"); return; }
    if (!hasDeposited) { setDepositPrompt(true); return; }
    if (game.game_url) {
      window.open(game.game_url, "_blank", "noopener,noreferrer");
    } else {
      toast("This game is coming soon!", { icon: "🎮" });
    }
  };

  // Cycle the safety notice every few seconds.
  useEffect(() => {
    const id = setInterval(() => {
      setNoticeIdx((i) => (i + 1) % SAFETY_NOTICES.length);
    }, 5000);
    return () => clearInterval(id);
  }, []);

  // Android APK download banner
  const APK_URL = '/loot.apk';
  const [showInstall, setShowInstall] = useState(false);

  useEffect(() => {
    // Show only on Android devices.
    const isAndroid = /android/i.test(navigator.userAgent || '');
    if (!isAndroid) return;

    // Suppress for 7 days after the user dismisses.
    const dismissedAt = parseInt(localStorage.getItem('apkPromptDismissedAt') || '0', 10);
    if (dismissedAt && Date.now() - dismissedAt < 7 * 24 * 60 * 60 * 1000) return;

    setShowInstall(true);
  }, []);

  const handleInstallClick = () => {
    // Triggers an APK download. The user will get an "install from this source"
    // prompt on Android once the file lands in their Downloads folder.
    const a = document.createElement('a');
    a.href = APK_URL;
    a.download = 'loot.apk';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  // Lets the floating chat button move above the banner on mobile (see index.css).
  useEffect(() => {
    document.body.classList.toggle('apk-banner-open', showInstall);
    return () => document.body.classList.remove('apk-banner-open');
  }, [showInstall]);

  const handleDismissInstall = () => {
    setShowInstall(false);
    localStorage.setItem('apkPromptDismissedAt', Date.now().toString());
  };

  const activityMeta = {
    vote: { icon: FiHeart, color: "text-pink-400", bgColor: "bg-pink-500/20" },
    buy: {
      icon: FiShoppingCart,
      color: "text-accent",
      bgColor: "bg-accent/20",
    },
    sell: {
      icon: FiArrowUpRight,
      color: "text-purple-light",
      bgColor: "bg-purple/20",
    },
    win: { icon: FiAward, color: "text-gold-light", bgColor: "bg-gold/20" },
    zynk_buy: {
      icon: FiDollarSign,
      color: "text-emerald-light",
      bgColor: "bg-emerald/20",
    },
    transfer: {
      icon: FiSend,
      color: "text-blue-400",
      bgColor: "bg-blue-500/20",
    },
    withdrawal: {
      icon: FiArrowDownRight,
      color: "text-orange-400",
      bgColor: "bg-orange-500/20",
    },
    game_win: {
      icon: FiAward,
      color: "text-emerald-light",
      bgColor: "bg-emerald/20",
    },
    game_play: {
      icon: FiPlay,
      color: "text-purple-light",
      bgColor: "bg-purple/20",
    },
    bonus_daily: {
      icon: FiGift,
      color: "text-amber-300",
      bgColor: "bg-amber-500/20",
    },
    bonus_weekly: {
      icon: FiGift,
      color: "text-emerald-300",
      bgColor: "bg-emerald-500/20",
    },
    bonus_monthly: {
      icon: FiGift,
      color: "text-fuchsia-300",
      bgColor: "bg-fuchsia-500/20",
    },
    bonus_first_deposit: {
      icon: FiGift,
      color: "text-accent",
      bgColor: "bg-accent/20",
    },
    invest: {
      icon: FiTrendingUp,
      color: "text-purple-light",
      bgColor: "bg-purple/20",
    },
    invest_return: {
      icon: FiTrendingUp,
      color: "text-emerald-light",
      bgColor: "bg-emerald/20",
    },
  };

  useEffect(() => {
    getRecentActivities()
      .then((res) => {
        const items = (res.data.data || []).map((a) => {
          const meta = activityMeta[a.type] || activityMeta.buy;
          return {
            ...a,
            ...meta,
            time: `${Math.max(1, Math.floor((Date.now() - a.timestamp) / 1000))}s ago`,
          };
        });
        if (items.length > 0) setRecentActivities(items);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    const token = localStorage.getItem("token");
    socketService.connect(token);

    const unsub = socketService.onActivityNew?.((activity) => {
      const meta = activityMeta[activity.type] || activityMeta.buy;
      const enriched = { ...activity, ...meta };

      setRecentActivities((prev) => {
        const filtered = prev.filter((a) => a.id !== enriched.id);
        const updated = [enriched, ...filtered].slice(0, 15);
        return updated.map((act, idx) => ({
          ...act,
          time:
            idx === 0
              ? "Just now"
              : `${Math.floor((Date.now() - act.timestamp) / 1000)}s ago`,
        }));
      });
    });

    return () => unsub?.();
  }, []);

  return (
    <>
      <OnboardingGuide />
      <FloatingSocialIcons />

      <div className="space-y-4 lg:space-y-5">
        {/* Hero: admin banners (stock-photo fallback) + two promo cards */}
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,2.1fr)_minmax(0,1fr)] gap-3 lg:gap-4">
          <BannerCarousel
            className="lg:h-[300px] rounded-[40px]"
            sizeClass="aspect-[9/4] sm:aspect-[3/1] lg:aspect-auto lg:h-full rounded-[40px]"
            fallback={<HeroSlider />}
          />
          <div className="hidden sm:grid grid-cols-2 lg:grid-cols-1 lg:grid-rows-2 gap-3 lg:gap-4 lg:h-[300px]">
            <PromoCard
              to="/promote"
              title="Free money"
              subtitle={<>Invite friends<br />and earn rewards</>}
              image="/stock/free-money.avif"
              gradient="from-[#00819e] via-[#319da2] to-[#a7b09d]"
              cutout
            />
            <PromoCard
              to="/bonus"
              title="Bonuses"
              subtitle="Daily · Weekly · Monthly"
              image="/stock/bonuses.jpg"
              gradient="from-[#2c3a4f] via-[#4b5f7a] to-[#8396ae]"
              footer
            />
          </div>
        </div>

        {/* Safety notice — rotating warnings against scams / fake platforms. */}
        <div className="relative overflow-hidden">
          <div className="flex items-center gap-3 py-2.5">
            <div className="flex-1 min-w-0">
              {/* Label header */}
              <div className="flex items-center gap-1.5 mb-0.5">
                <span className="text-[9px] font-bold uppercase tracking-[0.18em] text-amber-400">Stay Safe</span>
                <span className="w-1 h-1 rounded-full bg-amber-500/50" />
                <span className="text-[9px] font-medium uppercase tracking-wider text-amber-500/60">Scam Alert</span>
              </div>
              <AnimatePresence mode="wait">
                <motion.p
                  key={noticeIdx}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.4, ease: "easeInOut" }}
                  className="text-[11px] font-medium text-amber-100/90 leading-snug line-clamp-2"
                >
                  {SAFETY_NOTICES[noticeIdx]}
                </motion.p>
              </AnimatePresence>
              {/* Progress indicators */}
              <div className="flex items-center gap-1 mt-1.5">
                {SAFETY_NOTICES.map((_, i) => (
                  <span
                    key={i}
                    className={`h-0.5 rounded-full transition-all duration-300 ${
                      i === noticeIdx ? 'w-3 bg-amber-400' : 'w-1 bg-amber-500/25'
                    }`}
                  />
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Continue playing — games this device opened recently */}
        {recentGames.length > 0 && (
          <section>
            <SectionHeader
              icon={<span className="w-8 h-8 rounded-full bg-gray-300 flex items-center justify-center"><FiClock className="w-[18px] h-[18px] text-dark-800" /></span>}
              title="Continue playing"
            />
            <GameRow games={recentGames} />
          </section>
        )}

        {/* Lottery / card games */}
        <section>
          <SectionHeader
            icon={<GiTrophy className="w-6 h-6 text-gold-light" />}
            title="Lottery games"
            to="/games"
            scrollRef={lotteryRowRef}
          />
          <GameRow games={LOTTERY_GAMES} rowRef={lotteryRowRef} />
        </section>

        {/* Crash games */}
        <section>
          <SectionHeader
            icon={<GiJetFighter className="w-6 h-6 text-gold-light" />}
            title="Crash games"
            to="/games?tab=crash"
            scrollRef={crashRowRef}
          />
          <GameRow games={CRASH_GAMES} rowRef={crashRowRef} />
        </section>

        {/* Live Casino */}
        <section>
          <SectionHeader
            icon={<GiPokerHand className="w-6 h-6 text-gold-light" />}
            title="Live Casino"
            to="/games?tab=live-casino"
            scrollRef={liveCasinoRowRef}
          />
          <GameRow games={LIVE_CASINO_GAMES} rowRef={liveCasinoRowRef} />
        </section>

        {/* Instant games */}
        <section>
          <SectionHeader
            icon={<BrandLogo size={28} />}
            title="Instant games"
            to="/games?tab=instant"
            scrollRef={instantRowRef}
          />
          <GameRow games={INSTANT_GAMES} rowRef={instantRowRef} />
        </section>

        {/* Live Activity */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.05 }}
          className="rounded-3xl bg-dark-700/50 px-4 py-3.5"
        >
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-accent animate-pulse" />
              <h3 className="text-sm font-semibold text-white">Live activity</h3>
            </div>
          </div>

          <div className="relative mt-3 border-t border-white/[0.05] pt-2.5">
            <div className="flex overflow-x-auto scrollbar-hide divide-x divide-white/[0.05]">
              <AnimatePresence initial={false} mode="popLayout">
                {recentActivities.map((activity) => {
                  const IconComponent = activity.icon;
                  return (
                    <motion.div
                      key={activity.id}
                      layout
                      initial={{ opacity: 0, scale: 0.9 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.9 }}
                      transition={{
                        layout: { type: "spring", stiffness: 300, damping: 30 },
                        opacity: { duration: 0.3 },
                        scale: { duration: 0.3 },
                      }}
                      className="flex-shrink-0 w-full sm:w-max justify-between flex items-center gap-2 py-1 sm:px-4 sm:first:pl-0 overflow-hidden"
                      style={{ willChange: "opacity, transform" }}
                    >
                      <div className="flex items-center gap-2">
                        <div
                          className={`w-7 h-7 rounded-full ${activity.bgColor} flex items-center justify-center flex-shrink-0`}
                        >
                          <IconComponent
                            className={`w-3.5 h-3.5 ${activity.color}`}
                          />
                        </div>
                        <div className="flex flex-col flex-shrink-0">
                          <span className="text-white text-xs font-medium whitespace-nowrap">
                            {activity.username}
                          </span>
                          <span className="text-gray-400 text-[11px] whitespace-nowrap">
                            {formatActivityDescription(activity)}
                          </span>
                        </div>
                      </div>
                      <span className="text-gray-500 text-[11px] ml-3 whitespace-nowrap flex-shrink-0">
                        {activity.time}
                      </span>
                    </motion.div>
                  );
                })}
              </AnimatePresence>
            </div>
          </div>
        </motion.div>

        {/* Third Party Games */}
        {thirdPartyGames.length > 0 && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.09 }}
            className="rounded-3xl bg-dark-700/50 overflow-hidden"
          >
            <div className="flex items-start justify-between">
              <div className="bg-dark-800/30 rounded-br-2xl px-4 py-2.5 flex items-center gap-2">
                <FiGrid className="w-4 h-4 text-accent" />
                <h3 className="text-white font-semibold text-sm">
                  Third Party
                </h3>
              </div>
              <Link
                to="/games?tab=third-party"
                className="text-accent text-xs font-medium flex items-center gap-1 hover:underline px-4 py-2.5"
              >
                View All <FiChevronRight className="w-3 h-3" />
              </Link>
            </div>

            <div className="grid grid-cols-3 sm:grid-cols-4 gap-2 px-4 pb-4 pt-1">
              {thirdPartyGames.slice(0, 8).map((game) => (
                <button
                  key={game.id}
                  type="button"
                  onClick={() => handleThirdPartyClick(game)}
                  className="group relative rounded-3xl overflow-hidden border border-dark-600 bg-dark-800 aspect-[3/4] text-left"
                >
                  <img
                    src={game.image_url}
                    alt={game.name || "Game"}
                    loading="lazy"
                    className="absolute inset-0 w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/10 to-transparent" />
                  {!hasDeposited && (
                    <div className="absolute top-1.5 right-1.5 flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-black/60 border border-white/10 text-[9px] font-semibold text-amber-300">
                      <FiLock className="w-2.5 h-2.5" /> Deposit
                    </div>
                  )}
                  {game.name && (
                    <p className="absolute inset-x-0 bottom-0 p-2 text-[11px] font-semibold text-white truncate drop-shadow">
                      {game.name}
                    </p>
                  )}
                </button>
              ))}
            </div>
          </motion.div>
        )}

        {/* Hot Promotions */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.12 }}
          className="rounded-3xl bg-dark-700/50 px-4 py-3.5"
        >
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <FiGift className="w-4 h-4 text-pink-400" />
              <h3 className="text-white font-semibold text-sm">
                Hot Promotions
              </h3>
            </div>
            <span className="text-pink-400 text-[10px] font-semibold flex items-center gap-1 uppercase tracking-wide">
              <span className="w-1.5 h-1.5 bg-pink-400 rounded-full animate-pulse" />
              Limited
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3 border-t border-white/[0.05] pt-3">
            <Link to="/wallet" className="block">
              <div className="relative rounded-3xl hover:brightness-110 transition-all overflow-hidden min-h-[110px]">
                <div className="relative">
                  <span className="inline-block px-2 py-0.5 rounded-full bg-pink-500/30 text-pink-200 text-[9px] font-semibold uppercase tracking-wide mb-2">
                    New User
                  </span>
                  <p className="text-white text-base font-semibold">
                    100% Welcome Bonus
                  </p>
                  <p className="text-gray-300 text-[11px] mt-1">
                    Double your first deposit up to ₹5,000
                  </p>
                  <div className="mt-2.5 inline-flex items-center gap-1 text-accent text-[11px] font-semibold">
                    Claim now <FiChevronRight className="w-3 h-3" />
                  </div>
                </div>
              </div>
            </Link>

            <Link to="/wallet" className="block">
              <div className="relative rounded-3xl hover:brightness-110 transition-all overflow-hidden min-h-[110px]">
                <div className="relative">
                  <span className="inline-block px-2 py-0.5 rounded-full bg-emerald-500/30 text-emerald-200 text-[9px] font-semibold uppercase tracking-wide mb-2">
                    Daily
                  </span>
                  <p className="text-white text-base font-semibold">
                    Daily Cashback 10%
                  </p>
                  <p className="text-gray-300 text-[11px] mt-1">
                    Lose nothing — get back 10% every 24h
                  </p>
                  <div className="mt-2.5 inline-flex items-center gap-1 text-accent text-[11px] font-semibold">
                    Activate <FiChevronRight className="w-3 h-3" />
                  </div>
                </div>
              </div>
            </Link>

            <Link to="/promote" className="block sm:col-span-2">
              <div className="relative rounded-3xl hover:brightness-110 transition-all overflow-hidden min-h-[90px]">
                <div className="relative flex items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <span className="inline-block px-2 py-0.5 rounded-full bg-gold/30 text-gold-light text-[9px] font-semibold uppercase tracking-wide mb-2">
                      Refer & Earn
                    </span>
                    <p className="text-white text-base font-semibold">
                      Earn ₹100 per friend
                    </p>
                    <p className="text-gray-300 text-[11px] mt-1">
                      Plus 5% lifetime commission on their plays
                    </p>
                  </div>
                  <FiChevronRight className="w-5 h-5 text-gold-light shrink-0" />
                </div>
              </div>
            </Link>
          </div>
        </motion.div>

        {/* Platform Stats */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.14 }}
          className="rounded-3xl bg-dark-700/50 px-4 py-3.5"
        >
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <FiTrendingUp className="w-4 h-4 text-emerald-light" />
              <h3 className="text-white font-semibold text-sm">
                Platform Stats
              </h3>
            </div>
            <span className="text-gray-500 text-[10px] uppercase tracking-wide">
              Live · Today
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-3 border-t border-white/[0.05] pt-3">
            {[
              {
                label: "Total Payouts",
                value: "₹2.4Cr+",
                icon: FiDollarSign,
                color: "text-emerald-light",
                bg: "from-emerald-500/20 to-emerald-700/10",
                border: "border-emerald-500/30",
              },
              {
                label: "Active Players",
                value: "12,480",
                icon: FiUsers,
                color: "text-accent",
                bg: "from-accent/20 to-purple/10",
                border: "border-accent/30",
              },
              {
                label: "Games Played",
                value: "84,210",
                icon: FiPlay,
                color: "text-purple-light",
                bg: "from-purple/20 to-pink-500/10",
                border: "border-purple/30",
              },
              {
                label: "Winners Today",
                value: "1,524",
                icon: FiAward,
                color: "text-gold-light",
                bg: "from-gold/20 to-amber-500/10",
                border: "border-gold/30",
              },
            ].map((stat) => (
              <div
                key={stat.label}
                className="rounded-3xl"
              >
                <stat.icon className={`w-5 h-5 ${stat.color} mb-2`} />
                <p className="text-white font-semibold text-base sm:text-lg leading-tight">
                  {stat.value}
                </p>
                <p className="text-gray-400 text-[10px] mt-0.5 uppercase tracking-wide">
                  {stat.label}
                </p>
              </div>
            ))}
          </div>
        </motion.div>

        {/* Why Choose Us */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.16 }}
          className="rounded-3xl bg-dark-700/50 px-4 py-3.5"
        >
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <FiShield className="w-4 h-4 text-accent" />
              <h3 className="text-white font-semibold text-sm">
                Why Choose Us
              </h3>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 mt-3 border-t border-white/[0.05] pt-3">
            {[
              {
                title: "100% Secure",
                desc: "Bank-grade encryption",
                icon: FiShield,
                color: "text-emerald-light",
                bg: "bg-emerald-500/15",
              },
              {
                title: "Instant Payouts",
                desc: "Withdraw within minutes",
                icon: FiZap,
                color: "text-yellow-400",
                bg: "bg-yellow-500/15",
              },
              {
                title: "Provably Fair",
                desc: "Transparent results",
                icon: FiCheckCircle,
                color: "text-accent",
                bg: "bg-accent/15",
              },
              {
                title: "24/7 Support",
                desc: "Always here to help",
                icon: FiHeadphones,
                color: "text-purple-light",
                bg: "bg-purple/15",
              },
            ].map((feat) => (
              <div
                key={feat.title}
                className="flex items-start gap-2.5 rounded-3xl"
              >
                <div
                  className={`w-9 h-9 shrink-0 rounded-lg ${feat.bg} flex items-center justify-center`}
                >
                  <feat.icon className={`w-4 h-4 ${feat.color}`} />
                </div>
                <div className="min-w-0">
                  <p className="text-white text-xs font-semibold">
                    {feat.title}
                  </p>
                  <p className="text-gray-400 text-[10px] mt-0.5">
                    {feat.desc}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </motion.div>

        {/* 18+ / responsible play: the last thing on the home feed.
            Same quiet section style as the blocks above it. */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.2 }}
          className="rounded-3xl bg-dark-700/50 px-4 py-3.5"
        >
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-red-500/40 text-[13px] font-semibold text-red-300">
              18+
            </span>
            <div className="min-w-0 flex-1">
              <h3 className="text-sm font-semibold text-white">Play responsibly</h3>
              <p className="mt-0.5 text-[11px] leading-snug text-gray-400">
                For adults only. Play within your means and take a break if it stops being fun.
              </p>
            </div>
            <Link
              to="/responsible-gaming"
              className="hidden shrink-0 items-center gap-1 text-xs font-semibold text-gray-300 transition-colors hover:text-white sm:inline-flex"
            >
              Learn more <FiChevronRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          <div className="mt-3 flex items-center justify-between gap-3 border-t border-white/[0.05] pt-2.5 text-[11px] text-gray-500">
            <span className="inline-flex items-center gap-1.5">
              <FiShield className="h-3.5 w-3.5 text-emerald-400/80" /> Secure &amp; encrypted
            </span>
            <Link to="/responsible-gaming" className="inline-flex items-center gap-1 font-semibold text-gray-400 hover:text-white sm:hidden">
              Learn more <FiChevronRight className="h-3 w-3" />
            </Link>
          </div>
        </motion.div>
      </div>

      {/* Sticky PWA install banner — sits above the mobile bottom nav. */}
      <AnimatePresence>
        {showInstall && (
          <motion.div
            initial={{ y: 80, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 80, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 380, damping: 30 }}
            className="fixed left-0 right-0 z-30 px-3 lg:hidden pointer-events-none"
            style={{ bottom: 'calc(4rem + env(safe-area-inset-bottom))' }}
          >
            <div className="pointer-events-auto max-w-[1400px] mx-auto">
              <div className="relative flex items-center gap-3 rounded-2xl border border-accent/30 bg-dark-800/95 backdrop-blur-md shadow-lg shadow-black/40 p-2.5 pr-3">
                <BrandLogo size={40} rounded="rounded-xl" />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-white leading-tight truncate">NGO Club App</p>
                  <p className="text-[11px] text-gray-400 leading-tight truncate mt-0.5">
                    Android · Faster &amp; smoother
                  </p>
                </div>
                <button
                  onClick={handleInstallClick}
                  className="shrink-0 flex items-center gap-1.5 h-9 px-3.5 rounded-xl bg-accent text-dark-900 text-xs font-semibold hover:brightness-110 transition"
                >
                  <FiDownload className="w-4 h-4" />
                  Download
                </button>
                {/* Close sits on the corner so the floating chat button can't cover it */}
                <button
                  onClick={handleDismissInstall}
                  aria-label="Dismiss APK download prompt"
                  className="absolute -top-2.5 -left-2 w-7 h-7 rounded-full bg-dark-400 border border-white/15 text-gray-300 hover:text-white flex items-center justify-center shadow-md"
                >
                  <FiX className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Deposit-required gate for third-party games */}
      <AnimatePresence>
        {depositPrompt && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
            onClick={() => setDepositPrompt(false)}
          >
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm rounded-[32px] border border-dark-600 bg-dark-800 p-5 text-center"
            >
              <div className="mx-auto w-14 h-14 rounded-[32px] bg-accent/15 grid place-items-center mb-4">
                <FiLock className="w-7 h-7 text-accent" />
              </div>
              <h3 className="text-lg font-semibold text-white">Deposit to unlock</h3>
              <p className="text-sm text-gray-400 mt-1.5">
                Make your first deposit to start playing third-party games.
              </p>
              <div className="mt-4 flex gap-2">
                <button
                  onClick={() => setDepositPrompt(false)}
                  className="flex-1 py-2.5 rounded-lg bg-dark-700 border border-dark-600 text-sm font-semibold text-gray-300 hover:text-white"
                >
                  Not now
                </button>
                <button
                  onClick={() => navigate("/wallet?tab=buy")}
                  className="flex-1 py-2.5 rounded-lg bg-accent text-dark-900 text-sm font-semibold hover:opacity-90"
                >
                  Deposit now
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}

export default Home;
