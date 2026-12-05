import { FiZap, FiStar, FiTarget, FiGrid, FiCrosshair, FiGift, FiTrendingUp } from '../icons/fi';
import { GiTwoCoins, GiTrophy, GiCardJackHearts, GiCardJoker, GiCardRandom, GiSpades, GiJetFighter, GiCartwheel, GiPokerHand, GiSpinningWheel, GiCutDiamond } from 'react-icons/gi';

// Single source for the home-page game rows and "Continue playing".
// `bg` is the solid tile colour, `tag` the darker label pill on top of it.
export const LOTTERY_GAMES = [
  { slug: 'mutka-king', name: 'Mutka King', path: '/games/mutka-king', image: '/stock/mutka-king.webp', imageTitle: true, icon: GiCardJackHearts, maxWin: '15x', bg: 'from-[#03140c] to-black', tag: 'bg-emerald-900/70' },
  { slug: 'uno-king', name: 'UNO King', path: '/games/uno-king', image: '/stock/uno-king.webp', imageTitle: true, icon: GiCardJoker, maxWin: '15x', bg: 'from-[#03140c] to-black', tag: 'bg-blue-900/70' },
  { slug: 'lottery', name: '7-Digit Lottery', path: '/games/lottery', image: '/stock/lottery.webp', imageTitle: true, icon: GiTrophy, maxWin: '80% pool', bg: 'from-[#03140c] to-black', tag: 'bg-orange-900/70' },
];

// Live, server-run crash games (every round is shared by all players).
// Card art made for the tall card (342×456 WebP, ~17 KB); imageTitle puts the name on top.
export const CRASH_GAMES = [
  { slug: 'crash', name: 'Sky Jet', path: '/games/crash', icon: GiJetFighter, maxWin: '1000x', bg: 'from-[#03140c] to-black', tag: 'bg-[#053b30]', tagLabel: 'NGO Games', live: true, image: '/stock/sky-jet.webp', imagePos: 'object-center', imageTitle: true },
];

// Live Casino: classic table games on one shared, server-run table (server decides every result).
export const LIVE_CASINO_GAMES = [
  { slug: 'roulette', name: 'Roulette', path: '/games/roulette', icon: GiCartwheel, maxWin: '35:1', bg: 'from-[#03140c] to-black', tag: 'bg-[#053b30]', tagLabel: 'Live', live: true, image: '/stock/roulette.webp', imagePos: 'object-center', imageTitle: true },
  { slug: 'big-six', name: 'Big Six', path: '/games/big-six', icon: GiSpinningWheel, maxWin: '40:1', bg: 'from-[#03140c] to-black', tag: 'bg-[#053b30]', tagLabel: 'Live', live: true, image: '/stock/big-six.webp', imagePos: 'object-center', imageTitle: true },
  { slug: 'jewels', name: 'Jewels', path: '/games/jewels', icon: GiCutDiamond, maxWin: '198x', bg: 'from-[#03140c] to-black', tag: 'bg-[#053b30]', tagLabel: 'Slot', image: '/stock/jewels.webp', imagePos: 'object-center', imageTitle: true },
];

export const INSTANT_GAMES = [
  { slug: 'coin-flip', name: 'Coin Flip', path: '/games/coin-flip', icon: GiTwoCoins, maxWin: '1.95x', bg: 'from-[#7b3ff2] to-[#4b1fb0]', tag: 'bg-[#3a168a]' },
  { slug: 'dice-roll', name: 'Dice Roll', path: '/games/dice-roll', icon: FiZap, maxWin: '5.7x', bg: 'from-[#e23ad6] to-[#8f1696]', tag: 'bg-[#6d0f73]' },
  { slug: 'lucky-spin', name: 'Lucky Spin', path: '/games/lucky-spin', icon: FiStar, maxWin: '10x', bg: 'from-[#f39a1e] to-[#c45a0a]', tag: 'bg-[#8f3f05]' },
  { slug: 'balloon-pop', name: 'Balloon Pop', path: '/games/balloon-pop', icon: FiTarget, maxWin: '50x', bg: 'from-[#a3461b] to-[#5e2208]', tag: 'bg-[#4a1a05]' },
  { slug: 'limbo', name: 'Limbo', path: '/games/limbo', icon: FiTrendingUp, maxWin: '100x', bg: 'from-[#0f9f8a] to-[#06584d]', tag: 'bg-[#04433b]' },
  { slug: 'arrow-roulette', name: 'Arrow Roulette', path: '/games/arrow-roulette', icon: FiCrosshair, maxWin: '10x', bg: 'from-[#1fb6f0] to-[#0a74b0]', tag: 'bg-[#075683]' },
  { slug: 'egg-hatch', name: 'Egg Hatch', path: '/games/egg-hatch', icon: FiGift, maxWin: '15x', bg: 'from-[#1c3f9c] to-[#0d1f5c]', tag: 'bg-[#0a1847]' },
];

// Games page categories (also the sidebar Games sub-menu). id = ?tab= value; lobby = no param.
export const GAME_CATEGORIES = [
  { id: 'lobby', label: 'Lobby', icon: GiSpades },
  { id: 'lottery', label: 'Lottery', icon: GiTrophy },
  { id: 'crash', label: 'Crash', icon: GiJetFighter },
  { id: 'live-casino', label: 'Live Casino', icon: GiPokerHand },
  { id: 'instant', label: 'Instant', icon: FiZap },
  { id: 'third-party', label: 'Third Party', icon: FiGrid },
];

export const ALL_GAMES = [...LOTTERY_GAMES, ...CRASH_GAMES, ...LIVE_CASINO_GAMES, ...INSTANT_GAMES];
const BY_SLUG = Object.fromEntries(ALL_GAMES.map((g) => [g.slug, g]));

const RECENT_KEY = 'recentGames';
const RECENT_MAX = 8;

// Called by Layout on every route change; remembers the games the user opened.
export function rememberGameVisit(pathname) {
  const m = /^\/games\/([^/?#]+)/.exec(pathname || '');
  if (!m || !BY_SLUG[m[1]]) return;
  try {
    const prev = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]').filter((s) => s !== m[1]);
    localStorage.setItem(RECENT_KEY, JSON.stringify([m[1], ...prev].slice(0, RECENT_MAX)));
  } catch { /* storage unavailable */ }
}

export function getRecentGames() {
  try {
    return JSON.parse(localStorage.getItem(RECENT_KEY) || '[]').map((s) => BY_SLUG[s]).filter(Boolean);
  } catch {
    return [];
  }
}
