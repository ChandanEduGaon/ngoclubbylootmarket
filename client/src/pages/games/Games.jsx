import { useState, useEffect, useRef } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
import toast from "react-hot-toast";
import { FiLock, FiZap, FiGrid, FiChevronRight, FiClock } from "../../icons/fi";
import { GiTrophy, GiJetFighter, GiPokerHand } from "react-icons/gi";
import usePageTitle from "../../hooks/usePageTitle";
import useStore from "../../store/useStore";
import { getThirdPartyGames, getWalletBalance } from "../../services/api";
import { LOTTERY_GAMES, CRASH_GAMES, LIVE_CASINO_GAMES, INSTANT_GAMES, GAME_CATEGORIES, getRecentGames } from "../../config/gamesCatalog";
import { SectionHeader, GameRow, GameTile, GameGrid } from "../../components/GameRows";

import { BrandWatermark } from '../../components/BrandLogo';
const CATEGORY_IDS = GAME_CATEGORIES.map((c) => c.id);

// Baseline "playing" counts per game (drift a little over time).
const BASE_PLAYERS = {
  "mutka-king": 88, "uno-king": 56, lottery: 142, roulette: 64, "big-six": 47, jewels: 39,
  "coin-flip": 24, "dice-roll": 18, "lucky-spin": 15, "balloon-pop": 31, limbo: 22,
  "arrow-roulette": 19, "egg-hatch": 27,
};
const ALL_SLUGS = Object.keys(BASE_PLAYERS);
const randomCount = (base) => base + Math.floor(Math.random() * Math.ceil(base * 0.4));

function Games() {
  usePageTitle("Games");
  const navigate = useNavigate();
  const { isAuthenticated } = useStore();

  // Active category comes from ?tab= so it is deep-linkable (sidebar, home "View all").
  const [searchParams, setSearchParams] = useSearchParams();
  const tabParam = searchParams.get("tab");
  const active = CATEGORY_IDS.includes(tabParam) ? tabParam : "lobby";
  const setActive = (id) => {
    setSearchParams(id === "lobby" ? {} : { tab: id }, { replace: true });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const [playerCounts, setPlayerCounts] = useState(() =>
    Object.fromEntries(ALL_SLUGS.map((s) => [s, randomCount(BASE_PLAYERS[s])])),
  );
  useEffect(() => {
    const id = setInterval(() => {
      setPlayerCounts((prev) => {
        const next = {};
        ALL_SLUGS.forEach((s) => {
          const base = BASE_PLAYERS[s];
          const drift = Math.floor(Math.random() * 5) - 2;
          next[s] = Math.max(base - 3, Math.min(base + Math.ceil(base * 0.5), (prev[s] || base) + drift));
        });
        return next;
      });
    }, 8000);
    return () => clearInterval(id);
  }, []);

  // Third-party games: admin catalog of image tiles, opening one needs a first deposit.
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

  const [recentGames] = useState(getRecentGames);
  const recentRef = useRef(null);
  const lotteryRef = useRef(null);
  const crashRef = useRef(null);
  const liveCasinoRef = useRef(null);
  const instantRef = useRef(null);
  const thirdRef = useRef(null);
  const tabsRef = useRef(null);
  const pinnedTabsRef = useRef(null);

  // Pin the category tabs (mobile) once the user has scrolled past them.
  const barRef = useRef(null);
  const [pinned, setPinned] = useState(false);
  useEffect(() => {
    const el = barRef.current;
    if (!el) return undefined;
    const io = new IntersectionObserver(
      ([entry]) => setPinned(!entry.isIntersecting && entry.boundingClientRect.top < 0),
      { threshold: 0 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const playing = (slug) => (
    <span>
      <span className="font-semibold text-white">{(playerCounts[slug] || 0).toLocaleString()}</span> playing
    </span>
  );

  const thirdPartyTiles = thirdPartyGames.map((g) => ({
    id: g.id,
    name: g.name,
    image: g.image_url,
    tagLabel: "Partner",
    tag: "bg-black/60",
    raw: g,
  }));

  const ownTile = (game, wide) => (
    <GameTile
      key={game.slug}
      game={game}
      footer={game.live ? <span className="font-semibold text-white">Live now</span> : playing(game.slug)}
      {...(wide ? { className: "w-full" } : {})}
    />
  );
  const thirdTile = (game, wide) => (
    <GameTile
      key={game.id}
      game={game}
      locked={!hasDeposited}
      onClick={() => handleThirdPartyClick(game.raw)}
      footer={<span>{hasDeposited ? "Play now" : "Deposit to unlock"}</span>}
      {...(wide ? { className: "w-full" } : {})}
    />
  );

  // Category pills (rendered in the page and in the pinned mobile bar).
  const renderTabs = (ref) => (
    <div ref={ref} className="flex items-center gap-1.5 overflow-x-auto scrollbar-hide pr-10 md:pr-0">
      {GAME_CATEGORIES.map((cat) => {
        const isActive = active === cat.id;
        return (
          <button
            key={cat.id}
            onClick={() => setActive(cat.id)}
            className={`flex items-center gap-1.5 h-9 px-3.5 rounded-[18px] text-[13px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
              isActive ? "bg-accent text-dark-900" : "bg-dark-400 text-gray-200 hover:bg-white/10 hover:text-white"
            }`}
          >
            <cat.icon className="w-4 h-4" />
            {cat.label}
          </button>
        );
      })}
    </div>
  );

  const sectionIcon = (Icon) => (
    <span className="w-8 h-8 rounded-full bg-gray-300 flex items-center justify-center shrink-0">
      <Icon className="w-[18px] h-[18px] text-dark-800" />
    </span>
  );

  return (
    <div>
      {/* Category bar (its spot in the page; observed to pin a copy on mobile) */}
      <div ref={barRef} className="relative mb-6">
        {renderTabs(tabsRef)}
        <button
          onClick={() => tabsRef.current?.scrollBy({ left: 240, behavior: "smooth" })}
          aria-label="More categories"
          className="md:hidden absolute right-0 top-0 h-9 w-9 rounded-[18px] bg-dark-400 hover:bg-white/10 text-white flex items-center justify-center shadow-[-12px_0_16px_-4px_rgba(0,0,0,0.35)]"
        >
          <FiChevronRight className="w-5 h-5" />
        </button>
      </div>

      {/* Mobile: once the tabs scroll out of view, a pinned copy slides down from the top */}
      <AnimatePresence>
        {pinned && (
          <motion.div
            initial={{ y: "-100%" }}
            animate={{ y: 0 }}
            exit={{ y: "-100%" }}
            transition={{ type: "spring", stiffness: 420, damping: 38 }}
            className="lg:hidden fixed inset-x-0 top-0 z-30 pt-safe bg-dark-600 border-b border-white/[0.06] shadow-[0_8px_20px_-8px_rgba(0,0,0,0.6)]"
          >
            <div className="px-3 py-2">{renderTabs(pinnedTabsRef)}</div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence mode="wait">
        <motion.div
          key={active}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -8 }}
          transition={{ duration: 0.18 }}
          className="space-y-6 lg:space-y-8"
        >
          {active === "lobby" && (
            <>
              {recentGames.length > 0 && (
                <section>
                  <SectionHeader icon={sectionIcon(FiClock)} title="Continue playing" scrollRef={recentRef} />
                  <GameRow games={recentGames} rowRef={recentRef} renderTile={(g) => ownTile(g)} />
                </section>
              )}
              <section>
                <SectionHeader icon={sectionIcon(GiTrophy)} title="Lottery" onTitleClick={() => setActive("lottery")} scrollRef={lotteryRef} />
                <GameRow games={LOTTERY_GAMES} rowRef={lotteryRef} renderTile={(g) => ownTile(g)} />
              </section>
              <section>
                <SectionHeader icon={sectionIcon(GiJetFighter)} title="Crash" onTitleClick={() => setActive("crash")} scrollRef={crashRef} />
                <GameRow games={CRASH_GAMES} rowRef={crashRef} renderTile={(g) => ownTile(g)} />
              </section>
              <section>
                <SectionHeader icon={sectionIcon(GiPokerHand)} title="Live Casino" onTitleClick={() => setActive("live-casino")} scrollRef={liveCasinoRef} />
                <GameRow games={LIVE_CASINO_GAMES} rowRef={liveCasinoRef} renderTile={(g) => ownTile(g)} />
              </section>
              <section>
                <SectionHeader icon={sectionIcon(FiZap)} title="Instant games" onTitleClick={() => setActive("instant")} scrollRef={instantRef} />
                <GameRow games={INSTANT_GAMES} rowRef={instantRef} renderTile={(g) => ownTile(g)} />
              </section>
              {thirdPartyTiles.length > 0 && (
                <section>
                  <SectionHeader icon={sectionIcon(FiGrid)} title="Third party" onTitleClick={() => setActive("third-party")} scrollRef={thirdRef} />
                  <GameRow games={thirdPartyTiles} rowRef={thirdRef} renderTile={(g) => thirdTile(g)} />
                </section>
              )}
            </>
          )}

          {active === "lottery" && (
            <section>
              <SectionHeader icon={sectionIcon(GiTrophy)} title="Lottery" />
              <GameGrid>{LOTTERY_GAMES.map((g) => ownTile(g, true))}</GameGrid>
            </section>
          )}

          {active === "crash" && (
            <section>
              <SectionHeader icon={sectionIcon(GiJetFighter)} title="Crash" />
              <GameGrid>{CRASH_GAMES.map((g) => ownTile(g, true))}</GameGrid>
            </section>
          )}

          {active === "live-casino" && (
            <section>
              <SectionHeader icon={sectionIcon(GiPokerHand)} title="Live Casino" />
              <GameGrid>{LIVE_CASINO_GAMES.map((g) => ownTile(g, true))}</GameGrid>
            </section>
          )}

          {active === "instant" && (
            <section>
              <SectionHeader icon={sectionIcon(FiZap)} title="Instant games" />
              <GameGrid>{INSTANT_GAMES.map((g) => ownTile(g, true))}</GameGrid>
            </section>
          )}

          {active === "third-party" && (
            <section>
              <SectionHeader icon={sectionIcon(FiGrid)} title="Third party" />
              {thirdPartyTiles.length === 0 ? (
                <div className="relative isolate flex flex-col items-center justify-center py-16 text-center">
                  <BrandWatermark />
                  <FiGrid className="w-10 h-10 text-gray-600 mb-3" />
                  <p className="text-gray-400 font-medium">No third-party games yet</p>
                  <p className="text-gray-600 text-sm mt-1">Check back soon — new games are added regularly.</p>
                </div>
              ) : (
                <GameGrid>{thirdPartyTiles.map((g) => thirdTile(g, true))}</GameGrid>
              )}
            </section>
          )}
        </motion.div>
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
              className="w-full max-w-sm rounded-2xl border border-dark-600 bg-dark-800 p-6 text-center"
            >
              <div className="mx-auto w-14 h-14 rounded-2xl bg-accent/15 grid place-items-center mb-4">
                <FiLock className="w-7 h-7 text-accent" />
              </div>
              <h3 className="text-lg font-bold text-white">Deposit to unlock</h3>
              <p className="text-sm text-gray-400 mt-1.5">
                Make your first deposit to start playing third-party games.
              </p>
              <div className="mt-5 flex gap-2">
                <button
                  onClick={() => setDepositPrompt(false)}
                  className="flex-1 py-2.5 rounded-lg bg-dark-700 border border-dark-600 text-sm font-semibold text-gray-300 hover:text-white"
                >
                  Not now
                </button>
                <button
                  onClick={() => navigate("/wallet?tab=buy")}
                  className="flex-1 py-2.5 rounded-lg bg-accent text-dark-900 text-sm font-bold hover:opacity-90"
                >
                  Deposit now
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export default Games;
