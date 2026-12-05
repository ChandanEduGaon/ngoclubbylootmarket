import { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { FiAward, FiX, FiChevronLeft, FiChevronRight, FiInfo, FiVolume2 } from '../../icons/fi';
import { GiCardRandom } from 'react-icons/gi';
import toast from 'react-hot-toast';
import useStore from '../../store/useStore';
import { useCurrency } from '../../contexts/CurrencyContext';
import {
  getMutkaKingState,
  placeMutkaKingBet,
  getMutkaKingHistory,
  getMutkaKingMyBets,
} from '../../services/api';
import socketService from '../../services/socket';
import { decodeCard, SUITS } from '../../components/PlayingCard';
import BetStepper from '../../components/BetStepper';
import GameResultOverlay from '../../components/GameResultOverlay';
import usePageTitle from '../../hooks/usePageTitle';
import { GameTopRow, GameShell, GameHeaderBar } from '../../components/gameShell/GameShell';
import GameSidebar from '../../components/gameShell/GameSidebar';
import SplitLayout, { splitStageHeight } from '../../components/gameShell/SplitLayout';
import { KEY, KEY_ON } from '../../components/gameShell/controlStyles';
import FitCardGrid from '../../components/gameShell/FitCardGrid';
import { useGameShell } from '../../components/gameShell/useGameShell';
import { useGameSound } from '../../components/gameShell/useGameSound';
import { useShrinkingStage, lerp } from '../../components/gameShell/CollapsingStage';
import BrandLogo, { BrandWatermark } from '../../components/BrandLogo';

// Mutka King runs 4 parallel DURATION lanes. Each round reveals ONE card.
// The lane id (1..4) is carried in the legacy `cardCountType` field.
const LANES = [
  { id: 1, label: '30s' },
  { id: 2, label: '1m' },
  { id: 3, label: '5m' },
  { id: 4, label: '10m' },
];
const LANE_LABEL = { 1: '30s', 2: '1m', 3: '5m', 4: '10m' };

// Flat multipliers — one card decides everything.
const MUTKA_MULTIPLIERS = { cards: 15, suit: 5, color: 2 };

const QUICK_AMOUNTS = [10, 50, 100, 500];

// Stage height in px; the shared split-layout steps (must match the stage's height classes).
const mutkaStageHeight = splitStageHeight;

// Rotating safety notices shown in the announcement banner under the balance.
const SAFETY_NOTICES = [
  'Always play only on our real and official website — lootmarket.store. Any other site or app using our name is fake.',
  "Don't trust any other platform, group, or person claiming to be us — we operate only through lootmarket.store.",
  "Never pay or scan any QR code shared on Telegram, WhatsApp, or DM — these are scams and your money will be lost.",
  'We never ask for payments outside the official site. All deposits and withdrawals happen only inside your wallet here.',
  'Beware of fake agents, cloned websites, and impersonators. When in doubt, type lootmarket.store directly in your browser.',
];

// Tile colors for the history pattern strip — cycle through suits to give the
// "study the pattern" feel: each row is a colored chip block per dealt card.
function suitTone(suitIdx) {
  switch (suitIdx) {
    case 0: return 'bg-gray-700 text-gray-200';   // ♣ clubs
    case 1: return 'bg-red-500/80 text-white';    // ♦ diamonds
    case 2: return 'bg-rose-500/80 text-white';   // ♥ hearts
    case 3: return 'bg-slate-900 text-white';     // ♠ spades
    default: return 'bg-dark-700 text-white';
  }
}

function formatPeriodId(periodId) {
  if (!periodId) return '—';
  return String(periodId);
}

// Suit → on-dark tone pair. Used by CardChipMini and the slip-target suit chip
// so the whole page reads in the same dark accent palette.
function suitChipTone(suitIdx) {
  switch (suitIdx) {
    case 0: return { bg: 'bg-slate-700/60', border: 'border-slate-500/40', fg: 'text-slate-100' };   // ♣
    case 1: return { bg: 'bg-red-500/15',   border: 'border-red-500/40',   fg: 'text-red-300' };     // ♦
    case 2: return { bg: 'bg-rose-500/15',  border: 'border-rose-500/40',  fg: 'text-rose-300' };    // ♥
    case 3: return { bg: 'bg-slate-900/70', border: 'border-slate-600/50', fg: 'text-slate-100' };   // ♠
    default: return { bg: 'bg-dark-700',    border: 'border-dark-500',     fg: 'text-gray-200' };
  }
}

function CardChipMini({ id }) {
  const { rank, suit, suitIdx } = decodeCard(id);
  const tone = suitChipTone(suitIdx);
  return (
    <span
      className={`inline-flex flex-col items-center justify-center w-6 h-7 rounded border font-bold text-[9px] leading-none ${tone.bg} ${tone.border} ${tone.fg}`}
      title={`${rank}${suit.symbol}`}
    >
      <span>{rank}</span>
      <span className="text-[8px] -mt-0.5">{suit.symbol}</span>
    </span>
  );
}

function SlipTarget({ slip }) {
  if (slip.kind === 'cards') {
    return (
      <div className="flex flex-wrap gap-0.5">
        {slip.cards.map((cid) => <CardChipMini key={cid} id={cid} />)}
      </div>
    );
  }
  if (slip.kind === 'suit') {
    const s = SUITS[slip.suit];
    const tone = suitChipTone(slip.suit);
    return (
      <span className={`inline-flex items-center gap-1 px-1.5 h-6 rounded border font-bold text-[10px] ${tone.bg} ${tone.border} ${tone.fg}`}>
        <span className="text-xs leading-none">{s.symbol}</span>
        <span className="capitalize">{s.name}</span>
      </span>
    );
  }
  if (slip.kind === 'color') {
    const isRed = slip.color === 'red';
    return (
      <span className={`inline-flex items-center px-2 h-6 rounded border font-bold text-[10px] capitalize ${
        isRed ? 'bg-red-500/15 border-red-500/40 text-red-300' : 'bg-slate-700/50 border-slate-500/40 text-slate-200'
      }`}>
        {slip.color}
      </span>
    );
  }
  return null;
}

function slipKindLabel(slip) {
  if (slip.kind === 'cards') return 'Card';
  if (slip.kind === 'suit')  return 'Suit';
  if (slip.kind === 'color') return 'Color';
  return slip.kind;
}

// A small 3D metallic clock — brushed-steel bezel with depth, glassy face and
// hands. `idKey` keeps the gradient ids unique per instance so multiple clocks
// render correctly on the same page. `active` flips the face/hand tones to read
// on the lit green tab vs the dark inactive tab.
function Clock3D({ size = 26, active = false, idKey = '' }) {
  const g = (s) => `mkclock-${idKey}-${s}`;
  // Brushed-steel bezel works on both the lit (green) and dark tab; green
  // accent hands/ticks tie it to the app theme.
  const faceTop = active ? '#041b29' : '#02141d';
  const faceBot = '#010a0f';
  const hand = active ? '#86efac' : '#4ade80';
  const tick = active ? 'rgba(134,239,172,0.7)' : 'rgba(74,222,128,0.6)';
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" className="relative drop-shadow-[0_2px_3px_rgba(0,0,0,0.55)]">
      <defs>
        {/* Brushed-steel bezel — soft metallic gray sheen */}
        <linearGradient id={g('bezel')} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#e2e8f0" />
          <stop offset="28%" stopColor="#94a3b8" />
          <stop offset="55%" stopColor="#475569" />
          <stop offset="80%" stopColor="#0d2633" />
          <stop offset="100%" stopColor="#cbd5e1" />
        </linearGradient>
        {/* Recessed face — radial depth */}
        <radialGradient id={g('face')} cx="50%" cy="38%" r="65%">
          <stop offset="0%" stopColor={faceTop} />
          <stop offset="100%" stopColor={faceBot} />
        </radialGradient>
        {/* Glass glare */}
        <linearGradient id={g('glare')} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="rgba(255,255,255,0.55)" />
          <stop offset="45%" stopColor="rgba(255,255,255,0.06)" />
          <stop offset="100%" stopColor="rgba(255,255,255,0)" />
        </linearGradient>
      </defs>

      {/* Outer bezel ring */}
      <circle cx="20" cy="20" r="19" fill={`url(#${g('bezel')})`} />
      <circle cx="20" cy="20" r="19" fill="none" stroke="rgba(0,0,0,0.35)" strokeWidth="0.6" />
      {/* Inner bezel notch */}
      <circle cx="20" cy="20" r="16" fill="none" stroke="rgba(255,255,255,0.35)" strokeWidth="0.8" />
      {/* Face */}
      <circle cx="20" cy="20" r="14.5" fill={`url(#${g('face')})`} stroke="rgba(0,0,0,0.4)" strokeWidth="0.6" />

      {/* Hour ticks */}
      {Array.from({ length: 12 }).map((_, i) => {
        const a = (i * 30 * Math.PI) / 180;
        const r1 = 13.5, r2 = i % 3 === 0 ? 11 : 12.2;
        return (
          <line
            key={i}
            x1={20 + r1 * Math.sin(a)}
            y1={20 - r1 * Math.cos(a)}
            x2={20 + r2 * Math.sin(a)}
            y2={20 - r2 * Math.cos(a)}
            stroke={tick}
            strokeWidth={i % 3 === 0 ? 1.1 : 0.6}
            strokeLinecap="round"
          />
        );
      })}

      {/* Hands — fixed at ~10:10 for a clean look */}
      <line x1="20" y1="20" x2="14" y2="13.5" stroke={hand} strokeWidth="1.6" strokeLinecap="round" />
      <line x1="20" y1="20" x2="27" y2="13" stroke={hand} strokeWidth="1.3" strokeLinecap="round" />
      <circle cx="20" cy="20" r="1.6" fill={hand} stroke="rgba(0,0,0,0.4)" strokeWidth="0.4" />

      {/* Glass glare overlay */}
      <ellipse cx="16" cy="14" rx="11" ry="8" fill={`url(#${g('glare')})`} opacity="0.7" />
    </svg>
  );
}

function CardPickerGrid({ selectedSet, onToggle, allDisabled }) {
  // 52-card grid — 13 columns × 4 rows (one suit per row)
  return (
    <FitCardGrid count={52} cols={13} gap={4} render={(id, cw) => {
        const sel = selectedSet.has(id);
        const { rank, suit } = decodeCard(id);
        return (
          <button
            key={id}
            type="button"
            onClick={() => !allDisabled && onToggle(id)}
            disabled={allDisabled}
            className={`relative aspect-[5/7] rounded-md flex flex-col items-center justify-center font-black transition-all ${
              sel
                ? 'bg-accent text-dark-900 ring-2 ring-accent shadow-lg'
                : 'bg-white text-gray-900 hover:brightness-95'
            } ${allDisabled ? 'opacity-50 cursor-not-allowed' : ''}`}
            style={{ ...(cw ? { fontSize: Math.max(10, Math.round(cw * 0.32)) } : {}), ...(!sel ? { color: suit.color } : {}) }}
            title={`${rank}${suit.symbol}`}
          >
            <span>{rank}</span>
            <span className="leading-none" style={cw ? { fontSize: Math.max(9, Math.round(cw * 0.28)) } : undefined}>{suit.symbol}</span>
          </button>
        );
      }} />
  );
}

function SuitPicker({ value, onChange, disabled }) {
  return (
    <div className="grid grid-cols-4 gap-2">
      {SUITS.map((s) => (
        <button
          key={s.id}
          type="button"
          onClick={() => !disabled && onChange(s.id)}
          aria-label={s.name}
          title={s.name}
          disabled={disabled}
          className={`h-12 rounded-lg flex items-center justify-center gap-1.5 transition-all ${
            value === s.id
              ? 'bg-accent text-dark-900 ring-2 ring-accent shadow-lg'
              : 'bg-white hover:brightness-95'
          } ${disabled ? 'opacity-50 cursor-not-allowed' : ''}`}
        >
          <span className="text-lg font-black" style={{ color: value === s.id ? '#0a0a0a' : s.color }}>
            {s.symbol}
          </span>
          <span className="hidden xl:inline text-[11px] font-bold capitalize" style={{ color: value === s.id ? '#0a0a0a' : s.color }}>
            {s.name}
          </span>
        </button>
      ))}
    </div>
  );
}

function ColorPicker({ value, onChange, disabled }) {
  return (
    <div className="grid grid-cols-2 gap-2">
      {['red', 'black'].map((c) => {
        const sel = value === c;
        return (
          <button
            key={c}
            type="button"
            onClick={() => !disabled && onChange(c)}
            disabled={disabled}
            className={`h-12 rounded-lg flex items-center justify-center text-white text-[11px] font-bold tracking-wide capitalize transition-all ${
              sel ? 'ring-2 ring-accent shadow-lg' : ''
            } ${disabled ? 'opacity-50 cursor-not-allowed' : ''}`}
            style={{
              background: c === 'red'
                ? 'linear-gradient(160deg, #ef4444 0%, #991b1b 100%)'
                : 'linear-gradient(160deg, #1f2937 0%, #030712 100%)',
            }}
          >
            {c}
          </button>
        );
      })}
    </div>
  );
}

export default function MutkaKing() {
  usePageTitle('Mutka King');
  // Shared page shell (see CLAUDE.md "Game Page Structure")
  const shell = useGameShell({ slug: 'mutka-king', title: 'Mutka King', shareText: 'Call the card in Mutka King and win up to 15x!' });
  // sound: one click on every control in the game container (ZzFX), with a mute toggle
  const { muted, toggleMute } = useGameSound({ storageKey: 'mutka_muted', containerRef: shell.shellRef });
  const stageRef = useRef(null); // collapses + sticks on phones/tablets while scrolling
  const shrink = useShrinkingStage(stageRef, mutkaStageHeight, !shell.isFullscreen); // shrinks on phones/tablets only; card games stay full size on desktop
  const { user, checkAuth } = useStore();
  const { formatCurrency } = useCurrency();

  // ── Per-lane state (Mutka King runs 4 parallel duration lanes: 30s/1m/5m/10m) ──
  // The active lane drives which round/stage/picker the user sees. `activeType`
  // holds the lane id (1..4) — kept as the field name since the backend still
  // carries the lane in `cardCountType`.
  const LANE_IDS = LANES.map((l) => l.id);
  const [activeType, setActiveType] = useState(1);

  // Map<laneId, ...> slices so socket events for different lanes don't clobber
  // each other.
  const [roundsByType, setRoundsByType] = useState({});         // round metadata per type
  const [phasesByType, setPhasesByType] = useState({});         // 'betting'|'locked'|'reveal'
  const [revealedByType, setRevealedByType] = useState({});     // last revealed cards per type
  const [lastResultByType, setLastResultByType] = useState({}); // most-recent reveal summary per type
  const [pendingSlipsByType, setPendingSlipsByType] = useState({}); // user slips placed this round, per type

  // Derived from active type
  const round = roundsByType[activeType] || null;
  const phase = phasesByType[activeType] || 'betting';
  const lastResult = lastResultByType[activeType] || null;
  const pendingSlips = pendingSlipsByType[activeType] || [];

  const [history, setHistory] = useState([]);
  const [historyPage, setHistoryPage] = useState(1);
  const [historyTotalPages, setHistoryTotalPages] = useState(1);
  const [historyTotal, setHistoryTotal] = useState(0);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [recentRounds, setRecentRounds] = useState([]); // page-1 slice for the history strip
  const HISTORY_PAGE_SIZE = 10;
  const [myBets, setMyBets] = useState([]);
  const [historyTab, setHistoryTab] = useState('game'); // 'game' | 'bet'
  const [howToOpen, setHowToOpen] = useState(false); // "How to play" modal
  const [noticeIdx, setNoticeIdx] = useState(0); // rotating safety-notice index
  const [resultModal, setResultModal] = useState(null); // user-specific outcome
  const [lockRemaining, setLockRemaining] = useState(0);

  // Bet builder state
  const [betKind, setBetKind] = useState('cards');
  const [selected, setSelected] = useState([]);
  // Exactly one card is revealed per round, so a Cards bet picks 1 card.
  const pickTarget = 1;
  const [pickedSuit, setPickedSuit] = useState(null);
  const [pickedColor, setPickedColor] = useState(null);
  const [amount, setAmount] = useState('10');
  const [submitting, setSubmitting] = useState(false);
  // Mobile bottom-sheet visibility for the bet controls
  const [sheetOpen, setSheetOpen] = useState(false);

  // Setter helpers that update only the slot for the round's type — they take
  // an explicit `type` so socket handlers can hit the right pane even when the
  // user is currently viewing a different tab.
  const setRoundForType    = (type, r) => setRoundsByType(prev => ({ ...prev, [type]: r }));
  const setPhaseForType    = (type, p) => setPhasesByType(prev => ({ ...prev, [type]: p }));
  const setRevealedForType = (type, c) => setRevealedByType(prev => ({ ...prev, [type]: c }));
  const setLastResultForType   = (type, r) => setLastResultByType(prev => ({ ...prev, [type]: r }));
  const setPendingSlipsForType = (type, updater) =>
    setPendingSlipsByType(prev => ({
      ...prev,
      [type]: typeof updater === 'function' ? updater(prev[type] || []) : updater,
    }));

  const tickRef = useRef(null);
  // Estimated (serverClock - clientClock) in ms. Every round payload carries
  // the server's authoritative `totalRemainingMs`, so we derive how far the
  // user's device clock is off and count the banner down against SERVER time.
  // Without this, any clock skew makes the on-screen timer drift out of sync
  // with the backend round (betting could appear open after the server locked).
  const serverOffsetRef = useRef(0);
  const syncServerClock = (r) => {
    if (!r || r.totalRemainingMs == null || !r.completeAt) return;
    const completeMs = new Date(r.completeAt).getTime();
    // server "now" at emit ≈ completeAt − totalRemainingMs.
    serverOffsetRef.current = (completeMs - r.totalRemainingMs) - Date.now();
  };
  const historyPageRef = useRef(1);
  useEffect(() => { historyPageRef.current = historyPage; }, [historyPage]);
  // Cycle the safety notice every few seconds.
  useEffect(() => {
    const t = setInterval(() => {
      setNoticeIdx((i) => (i + 1) % SAFETY_NOTICES.length);
    }, 4000);
    return () => clearInterval(t);
  }, []);
  // Mirror activeType into a ref so long-lived socket handlers see the
  // current tab instead of the captured-at-mount value.
  const activeTypeRef = useRef(1);
  useEffect(() => { activeTypeRef.current = activeType; }, [activeType]);
  // Tracks the last whole-second we played a countdown sound for, so each
  // tick from 5..0 fires exactly once even though the timer ticks at 200ms.
  const lastBeepSecRef = useRef(null);

  const loadHistoryPage = useCallback(async (page = 1, typeOverride = null) => {
    setHistoryLoading(true);
    const type = typeOverride != null ? typeOverride : activeType;
    try {
      const res = await getMutkaKingHistory(page, HISTORY_PAGE_SIZE, type);
      const payload = res.data?.data || {};
      const items = Array.isArray(payload) ? payload : (payload.items || []);
      setHistory(items);
      setHistoryPage(payload.page || page);
      setHistoryTotalPages(payload.totalPages || 1);
      setHistoryTotal(payload.total || items.length);
      if ((payload.page || page) === 1) setRecentRounds(items);
      // Latest reveal for this type lives on page 1 slot 0.
      if ((payload.page || page) === 1 && items.length > 0) {
        setLastResultForType(type, {
          roundId: items[0].roundId,
          periodId: items[0].periodId,
          cards: items[0].cards || [],
        });
      }
    } catch {}
    setHistoryLoading(false);
  }, [activeType]);

  const refreshMyBets = useCallback(async (typeOverride = null) => {
    if (!user) return;
    const type = typeOverride != null ? typeOverride : activeType;
    try {
      const mine = await getMutkaKingMyBets(20, type);
      setMyBets(mine.data.data || []);
    } catch {}
  }, [user, activeType]);

  // Initial fetch + socket subscriptions
  useEffect(() => {
    const token = localStorage.getItem('token');
    socketService.connect(token);

    getMutkaKingState()
      .then((res) => {
        const rounds = res.data?.data?.rounds || {};
        for (const t of LANE_IDS) {
          const r = rounds[t];
          if (r) {
            syncServerClock(r);
            setRoundForType(t, r);
            setPhaseForType(t, r.status);
          }
        }
      })
      .catch(() => {});

    loadHistoryPage(1);
    refreshMyBets();

    const unsubState = socketService.onMutkaRoundState?.((r) => {
      if (r && r.cardCountType) {
        syncServerClock(r);
        setRoundForType(r.cardCountType, r);
        setPhaseForType(r.cardCountType, r.status);
      }
    });
    const unsubOpen = socketService.onMutkaRoundOpen?.((r) => {
      const t = r?.cardCountType;
      if (!t) return;
      syncServerClock(r);
      setRoundForType(t, r);
      setPhaseForType(t, 'betting');
      setRevealedForType(t, null);
      setPendingSlipsForType(t, []);
      if (t === activeTypeRef.current) {
        setSelected([]);
        setPickedSuit(null);
        setPickedColor(null);
      }
    });
    const unsubLock = socketService.onMutkaRoundLock?.((data) => {
      const t = data?.cardCountType;
      if (!t) return;
      setPhaseForType(t, 'locked');
      if (t === activeTypeRef.current) setSheetOpen(false);
    });
    const unsubResult = socketService.onMutkaRoundResult?.((data) => {
      const t = data?.cardCountType;
      if (!t) return;
      setRevealedForType(t, data.cards);
      setPhaseForType(t, 'reveal');
      setLastResultForType(t, {
        roundId: data.roundId,
        periodId: data.periodId,
        cards: data.cards || [],
      });
      if (t === activeTypeRef.current) {
        loadHistoryPage(historyPageRef.current, t);
        refreshMyBets(t);
      }
    });
    const unsubSettled = socketService.onMutkaRoundSettled?.((data) => {
      setResultModal(data);
      checkAuth?.();
    });
    const unsubBalance = socketService.onBalanceUpdate?.(() => {
      checkAuth?.();
    });

    return () => {
      unsubState?.();
      unsubOpen?.();
      unsubLock?.();
      unsubResult?.();
      unsubSettled?.();
      unsubBalance?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // When the user switches type tab, reload history & my-bets filtered to that
  // type so the "Pattern History" and "Your Recent Bets" panels match the
  // round they're now viewing.
  useEffect(() => {
    setHistoryPage(1);
    loadHistoryPage(1, activeType);
    refreshMyBets(activeType);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeType]);

  // Tick every 200ms for smooth countdowns
  useEffect(() => {
    const tick = () => {
      if (!round) return;
      // Count against SERVER time (client clock + measured offset) so the banner
      // stays in lock-step with the backend round regardless of device skew.
      const now = Date.now() + serverOffsetRef.current;
      const lockMs = new Date(round.lockedAt).getTime();
      const completeMs = new Date(round.completeAt).getTime();
      const remaining = Math.max(0, completeMs - now);
      setLockRemaining(remaining);
      if (phase === 'betting' && now >= lockMs) setPhaseForType(activeType, 'locked');

      // Final 5-second countdown SFX. Ticks fire once per integer second
      // 5..2, then a dramatic "drop" sound at the last tick (1s) so the
      // moment feels conclusive before the reveal at 0. Reset once we
      // leave the window.
      const wholeSec = Math.ceil(remaining / 1000);
      if (remaining > 0 && wholeSec <= 5) {
        if (lastBeepSecRef.current !== wholeSec) {
          lastBeepSecRef.current = wholeSec;
        }
      } else if (wholeSec > 5) {
        lastBeepSecRef.current = null;
      }
    };
    tick();
    tickRef.current = setInterval(tick, 200);
    return () => clearInterval(tickRef.current);
  }, [round, phase]);

  // Locked when the round is past betting, OR the active type's round hasn't
  // loaded yet (page just opened / between rounds) — guards against bets that
  // would 400 with "Type-N round has not been opened yet".
  const isLocked = phase !== 'betting' || !round;

  const pickCount = selected.length;
  const currentAmount = parseFloat(amount) || 0;
  let currentMultiplier = 0;
  let currentPickLabel = '—';
  let isPickValid = false;
  if (betKind === 'cards') {
    currentMultiplier = MUTKA_MULTIPLIERS.cards;
    currentPickLabel = pickCount === 1 ? 'Card' : '—';
    isPickValid = pickCount === 1;
  } else if (betKind === 'suit') {
    currentMultiplier = MUTKA_MULTIPLIERS.suit;
    currentPickLabel = pickedSuit != null ? SUITS[pickedSuit].name : '—';
    isPickValid = pickedSuit != null;
  } else if (betKind === 'color') {
    currentMultiplier = MUTKA_MULTIPLIERS.color;
    currentPickLabel = pickedColor || '—';
    isPickValid = pickedColor != null;
  }
  const projectedWin = currentMultiplier * currentAmount;

  const totalPendingWager = useMemo(
    () => pendingSlips.reduce((s, b) => s + Number(b.amount || 0), 0),
    [pendingSlips]
  );

  const toggleCard = (id) => {
    if (isLocked) return;
    setSelected((prev) => {
      if (prev.includes(id)) return [];
      // Single-card pick — selecting a new card replaces the previous one.
      return [id];
    });
  };

  // Switching the lane tab switches which round the user is viewing/betting.
  const handlePickTarget = (n) => {
    if (!LANE_IDS.includes(n)) return;
    setActiveType(n);
  };

  // Tap-to-bet: a pick places a slip immediately at the current stake.
  // `pick` = { kind: 'cards', cards: [id] } | { kind: 'suit', suit } | { kind: 'color', color }
  const placeBet = async (pick) => {
    if (!user) { toast.error('Please log in to play'); return; }
    if (isLocked) { toast.error('Betting is locked for this round'); return; }
    if (submitting || !pick) return; // one slip at a time
    if (currentAmount < 1) { toast.error('Min bet is 1'); return; }
    if (currentAmount > 10000) { toast.error('Max bet is 10,000'); return; }

    const kind = pick.kind;
    const multiplier = MUTKA_MULTIPLIERS[kind];
    const payload = { kind, amount: currentAmount, cardCountType: activeType };
    if (kind === 'cards') payload.cards = [...pick.cards];
    else if (kind === 'suit')  payload.suit = pick.suit;
    else if (kind === 'color') payload.color = pick.color;

    setSubmitting(true);
    try {
      const res = await placeMutkaKingBet(payload);
      const data = res.data?.data;
      const slip = {
        id: data.betId,
        kind,
        amount: currentAmount,
        multiplier,
        ...(kind === 'cards' ? { cards: payload.cards } : {}),
        ...(kind === 'suit'  ? { suit: payload.suit } : {}),
        ...(kind === 'color' ? { color: payload.color } : {}),
      };
      setPendingSlipsForType(activeType, (prev) => [...prev, slip]);
      // Clear builder
      setSelected([]);
      setPickedSuit(null);
      setPickedColor(null);
      checkAuth?.();
      refreshMyBets(activeType); // show the bet in Bet History instantly
      toast.success(`Bet placed: ${currentAmount} Z (${LANE_LABEL[activeType]})`);
      setSheetOpen(false);
    } catch (error) {
      toast.error(error.response?.data?.message || 'Failed to place bet');
    } finally {
      setSubmitting(false);
    }
  };

  // History strip: refetch page 1 on every new result in this lane, so it stays
  // current even while the full table is on another page.
  const latestRoundId = lastResultByType[activeType]?.roundId;
  useEffect(() => {
    let cancelled = false;
    getMutkaKingHistory(1, HISTORY_PAGE_SIZE, activeType)
      .then((res) => {
        if (cancelled) return;
        const payload = res.data?.data || {};
        setRecentRounds(Array.isArray(payload) ? payload : (payload.items || []));
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [latestRoundId, activeType]);

  const closeResultModal = () => {
    setResultModal(null);
  };

  // Countdown values rounded
  const lockSecs = Math.ceil(lockRemaining / 1000);
  // The real locked-phase length for THIS lane, derived from the round window
  // (lockedAt → completeAt). Using the actual window instead of a hardcoded cap
  // keeps the pre-reveal countdown seamless on every lane — it starts at the
  // true lock seconds (now a uniform 5) and ticks cleanly to 0, never freezing.
  const lockWindowSec = round
    ? Math.max(
        1,
        Math.round(
          (new Date(round.completeAt).getTime() - new Date(round.lockedAt).getTime()) / 1000
        )
      )
    : 5;
  const lockPhaseSec = Math.max(0, Math.min(lockWindowSec, lockSecs));

  // ── Derived display values for the shell ──
  const totalSec = Math.max(0, Math.ceil(lockRemaining / 1000));
  const mm = String(Math.floor(totalSec / 60)).padStart(2, '0');
  const ss = String(totalSec % 60).padStart(2, '0');
  const urgent = phase === 'betting' && totalSec <= 5 && totalSec > 0;
  const phaseText = !round ? 'Waiting' : phase === 'locked' ? 'Locked' : phase === 'reveal' ? 'Reveal' : 'Open';
  const revealedCard = phase === 'reveal' ? (revealedByType[activeType] || [])[0] : null;

  // Phones/tablets: the shrinking stage places the card and timer by continuous
  // interpolation (sp: 0 = full stage, 1 = compact strip), so there is no jump.
  //   full:    card centred, timer centred under it
  //   compact: timer on the left, card on the right, both vertically centred
  const sp = shrink.active ? shrink.progress : 0;
  const stageH = shrink.height;
  const cardH = Math.round(lerp(shrink.full * 0.47, 52, sp));
  const cardW = Math.round((cardH * 5) / 7);
  const timerFs = Math.round(lerp(36, 24, sp));
  const timerH = timerFs + 19; // digits + period line
  const groupTop = (stageH - (cardH + 12 + timerH)) / 2;
  const cardPos = shrink.active ? {
    position: 'absolute',
    height: cardH,
    width: cardW,
    top: Math.round(lerp(groupTop, (stageH - cardH) / 2, sp)),
    left: `calc(${50 * (1 - sp) + 100 * sp}% - ${Math.round((cardW / 2) * (1 - sp) + (cardW + 16) * sp)}px)`,
  } : undefined;
  const timerPos = shrink.active ? {
    position: 'absolute',
    top: Math.round(lerp(groupTop + cardH + 12, (stageH - timerH) / 2, sp)),
    left: `calc(${50 * (1 - sp)}% + ${Math.round(16 * sp)}px)`,
    transform: `translateX(${-50 * (1 - sp)}%)`,
    textAlign: sp < 0.5 ? 'center' : 'left',
    whiteSpace: 'nowrap',
  } : undefined;
  const tile = Math.round(lerp(36, 22, sp));
  // corners shrink only while the stage minimises (normal radius at sp = 0)
  const cardRadius = sp > 0 ? { borderRadius: Math.round(lerp(12, Math.max(6, cardH * 0.12), sp)) } : undefined;
  const cardInner = sp > 0 ? { inset: Math.round(lerp(8, 3, sp)), borderRadius: Math.round(lerp(8, Math.max(4, cardH * 0.08), sp)) } : undefined;
  const stageRadius = sp > 0 ? { borderRadius: Math.round(lerp(16, 14, sp)) } : undefined;

  // "My" tab stats over the player's recent settled bets in this lane
  const settledBets = myBets.filter(b => b.status !== 'pending');
  const myWins = settledBets.filter(b => b.isWin).length;
  const myNet = settledBets.reduce((s, b) => s + (b.isWin ? Number(b.winAmount || 0) : 0) - Number(b.amount || 0), 0);

  // Tap-to-bet: the pick is highlighted while its slip is sent, then the builder clears.
  const pickColor = (v) => { if (isLocked || submitting) return; setSelected([]); setPickedSuit(null); setPickedColor(v); setBetKind('color'); placeBet({ kind: 'color', color: v }); };
  const pickSuit  = (v) => { if (isLocked || submitting) return; setSelected([]); setPickedColor(null); setPickedSuit(v); setBetKind('suit'); placeBet({ kind: 'suit', suit: v }); };
  const pickCard  = (id) => { if (isLocked || submitting) return; setPickedColor(null); setPickedSuit(null); setSelected([id]); setBetKind('cards'); placeBet({ kind: 'cards', cards: [id] }); };

  const setStake = (v) => { if (!isLocked) { setAmount(String(Math.min(10000, Math.max(1, Math.floor(v))))); } };
  const maxStake = Math.min(10000, Math.floor(parseFloat(user?.balance) || 0));


  const chipCls = (active) => `flex-1 min-w-0 h-8 rounded-lg text-xs font-bold tabular-nums ${active ? KEY_ON : KEY}`;
  const deckLabel = 'text-[11px] font-semibold uppercase tracking-[0.14em] text-gray-400 mb-1.5';

  const miniCard = (cid, size = 'w-6 h-8 text-[10px]', bordered = true) => {
    const { rank, suit } = decodeCard(cid);
    return (
      <span className={`inline-flex flex-col items-center justify-center rounded bg-white ${bordered ? 'border border-gray-200' : ''} font-black leading-none ${size}`} style={{ color: suit.color }} title={`${rank}${suit.symbol}`}>
        <span>{rank}</span>
        <span className="text-[0.9em]">{suit.symbol}</span>
      </span>
    );
  };

  // Full paginated round history (opens from the history strip's "All" button)
  const historyTable = (
    <div className="overflow-hidden">
      <div className="flex items-center justify-between px-3 py-2">
        <span className="text-xs font-semibold text-gray-200">Game history · {LANE_LABEL[activeType]}</span>
        <span className="text-[11px] text-gray-400">{historyTotal} rounds</span>
      </div>
      {history.length === 0 ? (
        <div className="relative isolate p-10 text-center text-gray-400 text-[13px]"><BrandWatermark />No completed rounds yet — sit tight.</div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="text-gray-400">
              <tr>
                <th className="px-3 py-2 text-left font-semibold">Period</th>
                <th className="px-2 py-2 text-center font-semibold">Lane</th>
                <th className="px-3 py-2 text-left font-semibold">Card</th>
                <th className="px-2 py-2 text-center font-semibold">Suit</th>
                <th className="px-2 py-2 text-center font-semibold">Color</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {history.map((h) => {
                const cards = h.cards || [];
                const suits = cards.map((c) => Math.floor(c / 13));
                const reds = cards.filter((c) => { const s = Math.floor(c / 13); return s === 1 || s === 2; }).length;
                const dom = reds > cards.length - reds ? 'red' : 'black';
                return (
                  <tr key={h.roundId}>
                    <td className="px-3 py-2 text-gray-100 font-mono">{formatPeriodId(h.periodId)}</td>
                    <td className="px-2 py-2 text-center">
                      <span className="inline-block px-1.5 py-0.5 rounded bg-accent-500/15 text-accent-100 border border-accent-400/30 text-[10px] font-bold uppercase">
                        {LANE_LABEL[h.cardCountType] || `${h.cardCountType}`}
                      </span>
                    </td>
                    <td className="px-3 py-2"><div className="flex items-center gap-1">{cards.map((cid, i) => <span key={i}>{miniCard(cid)}</span>)}</div></td>
                    <td className="px-2 py-2">
                      <div className="flex items-center justify-center gap-1">
                        {suits.map((s, i) => (
                          <span key={i} className={`w-4 h-4 rounded ${suitTone(s)} flex items-center justify-center text-[9px] font-bold`} title={SUITS[s].name}>{SUITS[s].symbol}</span>
                        ))}
                      </div>
                    </td>
                    <td className="px-2 py-2 text-center">
                      <span className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold uppercase ${dom === 'red' ? 'bg-red-500/20 text-red-300' : 'bg-gray-700/60 text-gray-200'}`}>{dom}</span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {historyTotalPages > 1 && (
        <div className="flex items-center justify-between gap-2 px-3 py-2">
          <button
            type="button"
            onClick={() => loadHistoryPage(Math.max(1, historyPage - 1))}
            disabled={historyPage <= 1 || historyLoading}
            className="flex items-center gap-1 px-2.5 py-1 rounded-md bg-dark-400 border border-white/10 disabled:opacity-40 disabled:cursor-not-allowed text-xs text-white"
          >
            <FiChevronLeft className="w-3.5 h-3.5" /> Prev
          </button>
          <span className="text-[11px] text-gray-400">Page <b className="text-white">{historyPage}</b> / {historyTotalPages}</span>
          <button
            type="button"
            onClick={() => loadHistoryPage(Math.min(historyTotalPages, historyPage + 1))}
            disabled={historyPage >= historyTotalPages || historyLoading}
            className="flex items-center gap-1 px-2.5 py-1 rounded-md bg-dark-400 border border-white/10 disabled:opacity-40 disabled:cursor-not-allowed text-xs text-white"
          >
            Next <FiChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );

  // Player's bets in this lane (sidebar "My" tab)
  const myBetsList = myBets.length === 0 ? (
    <p className="relative isolate text-center text-[13px] font-medium text-gray-400 py-10"><BrandWatermark />{user ? 'No bets yet.' : 'Log in to see your bets.'}</p>
  ) : (
    <div className="space-y-1.5">
      {myBets.map((b) => {
        const slip = { kind: b.kind, ...(b.details || {}) };
        const laneLabel = LANE_LABEL[b.cardCountType] || '—';
        const revealed = b.cards || [];
        return (
          <details key={b.betId} className="group rounded-lg bg-dark-400 border border-white/[0.06]">
            <summary className="flex items-center gap-2 px-3 py-2 cursor-pointer list-none">
              <FiChevronRight className="w-3.5 h-3.5 text-gray-400 group-open:rotate-90 transition-transform shrink-0" />
              <span className="font-mono text-[12px] text-gray-100 truncate">{formatPeriodId(b.periodId)}</span>
              <span className="px-1.5 py-0.5 rounded text-[9px] font-bold uppercase bg-accent-500/15 text-accent-100 border border-accent-400/30 shrink-0">{laneLabel}</span>
              <span className="ml-auto shrink-0 text-right">
                {b.status === 'pending' ? (
                  <span className="text-amber-200 text-[11px] font-semibold">Pending</span>
                ) : b.isWin ? (
                  <span className="text-emerald-400 text-[13px] font-semibold tabular-nums">+{formatCurrency(b.winAmount || 0)}</span>
                ) : (
                  <span className="text-rose-400 text-[13px] font-semibold tabular-nums">-{formatCurrency(b.amount || 0)}</span>
                )}
              </span>
            </summary>
            <div className="px-3 pb-3 pt-1 text-[12px] text-gray-200 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-gray-400">Bet</span>
                <span className="flex items-center gap-1.5">
                  <span className="px-1.5 py-0.5 rounded bg-dark-700 text-[9px] text-gray-200 uppercase font-bold">{slipKindLabel(slip)}</span>
                  <SlipTarget slip={slip} />
                </span>
              </div>
              <div className="flex justify-between gap-2"><span className="text-gray-400">Stake</span><span className="text-white font-semibold tabular-nums">{formatCurrency(b.amount)}</span></div>
              <div className="flex justify-between gap-2"><span className="text-gray-400">Multiplier</span><span className="text-gold-light font-bold">{b.multiplier}x</span></div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-gray-400">Result card</span>
                <span className="flex items-center gap-1">{revealed.length === 0 ? <span className="text-gray-400">—</span> : revealed.map((cid, i) => <span key={i}>{miniCard(cid)}</span>)}</span>
              </div>
              {b.createdAt && (
                <div className="flex justify-between gap-2"><span className="text-gray-400">Placed</span><span className="text-gray-300">{new Date(b.createdAt).toLocaleString()}</span></div>
              )}
            </div>
          </details>
        );
      })}
    </div>
  );

  return (
    <div className="space-y-3 pb-4">
      <GameTopRow mode="LIVE" shell={shell} />

      <GameShell shell={shell} Icon={GiCardRandom} title="Mutka King" scroll>
        <GameHeaderBar
          Icon={GiCardRandom}
          title="Mutka King"
          muted={muted}
          onToggleMute={toggleMute}
          payouts={[`Color ${MUTKA_MULTIPLIERS.color}x`, `Suit ${MUTKA_MULTIPLIERS.suit}x`, `Card ${MUTKA_MULTIPLIERS.cards}x`]}
          onRules={() => setHowToOpen(true)}
          balance={user?.balance}
          balanceTo="/wallet"
        />

        <SplitLayout
          shell={shell}
          stageRef={stageRef}
          shrink={shrink}
          stageShare={40}
          threeColFullscreen
          fillControls
          historyPanel={historyTable}
          // lane / timer tabs: only as wide as the stage (the controls sit beside them)
          aboveStage={
            <div className="grid grid-cols-4 gap-1.5">
              {LANES.map(({ id: n, label: laneLabel }) => {
                const active = activeType === n;
                const tabPhase = phasesByType[n] || 'betting';
                const dot = tabPhase === 'locked' ? 'bg-amber-400' : tabPhase === 'reveal' ? 'bg-rose-400' : 'bg-emerald-400';
                return (
                  <button
                    key={n}
                    type="button"
                    onClick={() => handlePickTarget(n)}
                    title={`${laneLabel} round · ${tabPhase}`}
                    className={`flex items-center justify-center gap-2 h-11 rounded-xl ${active ? KEY_ON : KEY}`}
                  >
                    <Clock3D size={20} active={active} idKey={n} />
                    <span className="text-sm font-bold">{laneLabel}</span>
                    <span className={`w-1.5 h-1.5 rounded-full ${dot}`} />
                  </button>
                );
              })}
            </div>
          }
          getFull={mutkaStageHeight}
          stage={() => (
            <>
            {/* Stage: solid surface, the card and the countdown */}
            <div style={stageRadius} data-game-console className={`relative rounded-2xl overflow-hidden border border-white/10 bg-dark-600 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] shrink-0${shrink.active ? ' h-full' : ''}`}>
              <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-1/2 bg-gradient-to-b from-white/[0.06] to-transparent" />
              <div className={shrink.active ? 'relative h-full' : 'relative flex flex-col items-center justify-center gap-3 h-60 sm:h-64 md:h-[clamp(18rem,40dvh,40rem)] lg:h-[clamp(20rem,55dvh,36rem)] py-6 lg:gap-2 lg:py-3'}>
                {/* the drawn card: face down until this lane reveals */}
                <div className="[perspective:900px] lg:h-[52%] lg:min-h-[5rem] lg:max-h-[17rem]" style={cardPos}>
                  <motion.div
                    animate={{ rotateY: revealedCard != null ? 180 : 0 }}
                    transition={{ duration: 0.6, ease: 'easeOut' }}
                    className={`relative aspect-[5/7] ${shrink.active ? 'h-full' : 'h-28 sm:h-32 md:h-[clamp(8rem,17dvh,14rem)] lg:h-full'}`}
                    style={{ transformStyle: 'preserve-3d' }}
                  >
                    {/* card back: simple glossy surface in the app's muted tones, monochrome brand mark */}
                    <div className="absolute inset-0 rounded-xl overflow-hidden border border-white/15 bg-gradient-to-br from-dark-400 via-dark-500 to-dark-700 shadow-[0_8px_18px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.12)]" style={{ backfaceVisibility: 'hidden', ...cardRadius }}>
                      <div className="absolute inset-x-0 top-0 h-1/2 bg-gradient-to-b from-white/[0.12] to-transparent" />
                      <div className="absolute inset-2 rounded-lg border border-white/10 flex flex-col items-center justify-center gap-1.5" style={cardInner}>
                        <div
                          className={`rounded-lg overflow-hidden ${shrink.active ? '' : 'w-9 h-9 sm:w-10 sm:h-10'}`}
                          style={shrink.active ? { width: tile, height: tile } : undefined}
                        >
                          <BrandLogo muted rounded="rounded-none" className="w-full h-full" />
                        </div>
                        {sp < 0.45 && (
                          <span className="text-[13px] sm:text-sm font-black tracking-tight text-gray-300 leading-none" style={{ opacity: 1 - sp * 2 }}>
                            NGO<span className="font-light text-gray-500 ml-0.5">Club</span>
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="absolute inset-0 rounded-xl bg-white border border-gray-200 shadow-[0_8px_18px_rgba(0,0,0,0.45)] flex flex-col items-center justify-center" style={{ backfaceVisibility: 'hidden', transform: 'rotateY(180deg)', ...cardRadius }}>
                      {revealedCard != null && (() => {
                        const { rank, suit } = decodeCard(revealedCard);
                        return (
                          <span className="flex flex-col items-center font-black leading-none" style={{ color: suit.color }}>
                            <span className="text-3xl sm:text-4xl lg:text-5xl" style={shrink.active ? { fontSize: Math.round(cardH * 0.27) } : undefined}>{rank}</span>
                            <span className="text-2xl sm:text-3xl lg:text-4xl" style={shrink.active ? { fontSize: Math.round(cardH * 0.22) } : undefined}>{suit.symbol}</span>
                          </span>
                        );
                      })()}
                    </div>
                  </motion.div>
                </div>

                {/* countdown + period (glides to the left of the card as the stage shrinks) */}
                <div className="text-center" style={timerPos}>
                  <p
                    className={`font-['Orbitron',sans-serif] font-extrabold tabular-nums text-3xl sm:text-4xl lg:text-5xl leading-none ${urgent ? 'text-red-400' : phase === 'locked' ? 'text-amber-300' : 'text-white'}`}
                    style={shrink.active ? { fontSize: timerFs } : undefined}
                  >
                    {mm}:{ss}
                  </p>
                  <p className="mt-1 text-[11px] font-mono font-semibold text-gray-300 tabular-nums truncate">
                    {sp >= 0.5 ? `${LANE_LABEL[activeType]} · ` : ''}Period {formatPeriodId(round?.periodId)}
                  </p>
                </div>
              </div>

            </div>

            </>
          )}
          controls={
            <>
            {/* Control deck: stake | picks, then the exact-card grid filling the space left. Beside the stage on desktop (60%). */}
            <div className="relative z-0 lg:flex-1 lg:min-h-0 lg:flex lg:flex-col">
              <AnimatePresence>
                {phase === 'locked' && (
                  <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    className="absolute inset-0 z-20 rounded-xl bg-dark-700/90 flex flex-col items-center justify-center"
                  >
                    <p className="text-amber-200 text-xs uppercase tracking-widest font-bold mb-1">Betting closed</p>
                    <p className="text-white font-black text-6xl tabular-nums font-['Orbitron',sans-serif]">{lockPhaseSec}</p>
                    <p className="text-gray-300 text-xs mt-1">Card revealing in {lockPhaseSec}s</p>
                  </motion.div>
                )}
              </AnimatePresence>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-2 shrink-0">
                {/* Stake panel */}
                <div className="p-1.5 sm:p-2">
                  <div className="flex items-center justify-between mb-1.5">
                    <p className={`${deckLabel} !mb-0`}>Stake</p>
                    <p className="text-[11px] text-gray-400">{submitting ? 'Placing bet...' : 'Tap a pick to bet'}</p>
                  </div>
                  <BetStepper amount={amount} setAmount={setAmount} min={1} max={10000} step={5} disabled={isLocked} />
                  <div className="flex gap-1.5 mb-1.5">
                    <button type="button" disabled={isLocked} onClick={() => setStake(currentAmount / 2)} className={chipCls(false)}>½</button>
                    <button type="button" disabled={isLocked} onClick={() => setStake(currentAmount * 2)} className={chipCls(false)}>2×</button>
                    <button type="button" disabled={isLocked || maxStake < 1} onClick={() => setStake(maxStake)} className={chipCls(maxStake >= 1 && amount === String(maxStake))}>MAX</button>
                  </div>
                  <div className="flex gap-1.5">
                    {QUICK_AMOUNTS.map((q) => (
                      <button key={q} type="button" disabled={isLocked} onClick={() => setStake(q)} className={chipCls(amount === String(q))}>{q}</button>
                    ))}
                  </div>
                  <div className="grid grid-cols-2 gap-2 mt-2 text-center">
                    <div className="rounded-lg bg-dark-400 border border-white/10 py-1">
                      <p className="text-[9px] uppercase tracking-wider text-gray-500">Each tap bets</p>
                      <p className="text-sm font-bold text-white tabular-nums">{formatCurrency(currentAmount)}</p>
                    </div>
                    <div className="rounded-lg bg-dark-400 border border-white/10 py-1">
                      <p className="text-[9px] uppercase tracking-wider text-gray-500">Bets this round</p>
                      <p className="text-sm font-bold text-white tabular-nums">{formatCurrency(totalPendingWager)}</p>
                    </div>
                  </div>
                </div>

                {/* Picks panel: color, suit, card (one pick is the active bet) */}
                <div className="p-1.5 sm:p-2 space-y-2.5">
                  {/* Color + Suit share one row (2 + 4 buttons, equal widths) */}
                  <div className="grid grid-cols-[2fr_4fr] lg:grid-cols-1 gap-2">
                    <div className="min-w-0">
                      <p className={deckLabel}>Color · {MUTKA_MULTIPLIERS.color}x</p>
                      <ColorPicker value={betKind === 'color' ? pickedColor : null} onChange={pickColor} disabled={isLocked || submitting} />
                    </div>
                    <div className="min-w-0">
                      <p className={deckLabel}>Suit · {MUTKA_MULTIPLIERS.suit}x</p>
                      <SuitPicker value={betKind === 'suit' ? pickedSuit : null} onChange={pickSuit} disabled={isLocked || submitting} />
                    </div>
                  </div>
                </div>
              </div>
              <div className="p-1.5 sm:p-2 lg:flex-1 lg:min-h-0 lg:flex lg:flex-col">
                  <div className="lg:flex-1 lg:min-h-0 lg:flex lg:flex-col">
                    <p className={deckLabel}>Card · {MUTKA_MULTIPLIERS.cards}x</p>
                    <CardPickerGrid selectedSet={new Set(betKind === 'cards' ? selected : [])} onToggle={pickCard} allDisabled={isLocked || submitting} />
                  </div>
              </div>
            </div>

            </>
          }
          historyItems={recentRounds}
          renderPill={(h, i) => {
                const cid = h.cards?.[0];
                if (cid == null) return null;
                return <span key={h.roundId ?? i} className="shrink-0">{miniCard(cid, 'w-6 h-8 text-[10px]', false)}</span>;
              }}
          historyExpanded={historyTable}
          activity={
            <>
            {/* This round's slips */}
            {pendingSlips.length > 0 && (
              <div className="px-1.5">
                <div className="flex items-center justify-between py-1.5">
                  <span className="text-[10px] uppercase tracking-wider font-bold text-gray-500">Your bets this round</span>
                  <span className="text-xs text-white font-bold tabular-nums">{formatCurrency(totalPendingWager)}</span>
                </div>
                <div className="space-y-1.5 max-h-48 overflow-y-auto">
                  {pendingSlips.map((s) => (
                    <div key={s.id} className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-dark-400 border border-white/[0.06]">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="px-1.5 py-0.5 rounded bg-dark-700 text-[10px] text-gray-200 uppercase font-bold">{slipKindLabel(s)}</span>
                        <SlipTarget slip={s} />
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-white text-[13px] font-semibold tabular-nums">{formatCurrency(s.amount)}</p>
                        <p className="text-gold-light text-[10px] font-bold">{s.multiplier}x</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

              {/* desktop: two columns below the game, the previous rounds (left) and All / My / Top (right).
                  In full screen the round table lives in the third column, so the activity takes the full width. */}
              <div className={shell.isFullscreen ? '' : 'lg:grid lg:grid-cols-2 lg:gap-3 lg:items-start'}>
                {!shell.isFullscreen && <div className="hidden lg:block min-w-0">{historyTable}</div>}
                <div className="min-w-0">
                <GameSidebar
                  formatCurrency={formatCurrency}
                  roundStatus={`${LANE_LABEL[activeType]} · ${phaseText}`}
                  roundStatusBusy={phase !== 'betting'}
                  myCount={myBets.length}
                  myCountLabel={`bets · ${LANE_LABEL[activeType]}`}
                  myStats={settledBets.length ? [
                    { label: 'Win rate', value: `${((myWins / settledBets.length) * 100).toFixed(0)}%` },
                    { label: 'Net', value: `${myNet >= 0 ? '+' : '-'}${formatCurrency(Math.abs(myNet))}`, tone: myNet >= 0 ? 'text-emerald-400' : 'text-rose-400' },
                  ] : []}
                  myContent={myBetsList}
                />
                </div>
              </div>
            </>
          }
        />

        {/* How-to-play modal (opened by the Rules pill); inside the container so it shows in full screen */}
        <AnimatePresence>
          {howToOpen && (
            <motion.div
              className="fixed inset-0 z-50 flex items-center justify-center p-4"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
            >
              <div className="absolute inset-0 bg-black/60" onClick={() => setHowToOpen(false)} />
              <motion.div
                initial={{ scale: 0.95, opacity: 0, y: 12 }}
                animate={{ scale: 1, opacity: 1, y: 0 }}
                exit={{ scale: 0.95, opacity: 0, y: 12 }}
                className="relative w-full max-w-sm rounded-2xl border border-white/10 bg-dark-400 shadow-2xl overflow-hidden"
              >
                <div className="flex items-center justify-between px-4 py-3 border-b border-white/10">
                  <div className="flex items-center gap-2">
                    <FiInfo className="w-4 h-4 text-accent-300" />
                    <h3 className="text-white font-bold text-sm">How to play</h3>
                  </div>
                  <button type="button" onClick={() => setHowToOpen(false)} className="w-7 h-7 rounded-full bg-dark-700 flex items-center justify-center text-gray-300 hover:text-white" aria-label="Close">
                    <FiX className="w-4 h-4" />
                  </button>
                </div>
                <div className="p-4 space-y-3 text-xs text-gray-300">
                  <p className="leading-relaxed">
                    Pick a duration lane (<b className="text-white">30s / 1m / 5m / 10m</b>). Each round, <b className="text-white">one card</b> is drawn from a 52-card deck. Bet before the round locks — a hit pays your stake <b className="text-white">× multiplier</b>.
                  </p>
                  <div className="grid grid-cols-3 gap-2">
                    {[['Color', MUTKA_MULTIPLIERS.color, 'red / black'], ['Suit', MUTKA_MULTIPLIERS.suit, '♠♥♦♣'], ['Card', MUTKA_MULTIPLIERS.cards, 'exact card']].map(([k, m, d]) => (
                      <div key={k} className="rounded-lg bg-dark-700 border border-white/10 px-2 py-2 text-center">
                        <p className="text-[10px] text-gray-400">{k}</p>
                        <p className="text-gold-light font-black text-sm">{m}x</p>
                        <p className="text-[9px] text-gray-500 mt-0.5">{d}</p>
                      </div>
                    ))}
                  </div>
                  <p className="text-[11px] text-gray-400 leading-relaxed">
                    Example: bet <b className="text-white">100</b> on a suit and hit — you win <b className="text-emerald-400">{100 * MUTKA_MULTIPLIERS.suit}</b>. Place as many slips as you like per lane; they all settle when the card reveals. Min bet 1, max 10,000 per slip.
                  </p>
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Win/loss popup: anchors to the stage (data-game-console) */}
        <GameResultOverlay
          result={resultModal ? {
            isWin: resultModal.isWin,
            betAmount: resultModal.totalBet || 0,
            winAmount: resultModal.totalWin || 0,
            multiplier: (resultModal.totalBet || 0) > 0
              ? Math.round((resultModal.totalWin / resultModal.totalBet) * 100) / 100
              : 0,
            result: (resultModal.cards || []).map((id) => {
              const c = decodeCard(id);
              return `${c.rank}${c.suit.symbol}`;
            }).join(' '),
          } : null}
          show={!!resultModal}
          onClose={closeResultModal}
          title="Mutka King"
        />
      </GameShell>

      {/* Safety notice (anti-scam), outside the game container */}
      <div className="rounded-xl border border-dark-600/50 bg-dark-800/60 px-2.5 py-1.5 flex items-center gap-2 overflow-hidden">
        <span className="flex items-center justify-center w-6 h-6 shrink-0 rounded-full bg-amber-500/20 text-amber-300">
          <FiVolume2 className="w-4 h-4" />
        </span>
        <div className="flex-1 min-w-0">
          <AnimatePresence mode="wait">
            <motion.p
              key={noticeIdx}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.4, ease: 'easeInOut' }}
              className="text-[11px] font-semibold text-amber-200 leading-snug line-clamp-2"
            >
              {SAFETY_NOTICES[noticeIdx]}
            </motion.p>
          </AnimatePresence>
        </div>
      </div>

      {/* Rules + FAQ — payout reference and common questions. */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 items-start">
        <div className="rounded-xl bg-dark-700/50 overflow-hidden">
          <div className="flex items-center gap-2 px-4 py-2.5 border-b border-dark-600/50">
            <FiAward className="w-4 h-4 text-amber-300" />
            <h3 className="text-white font-semibold text-sm">Game Rules & Payouts</h3>
          </div>
          <div className="p-4 space-y-3 text-xs text-gray-300">
            <p className="text-gray-400 leading-relaxed">
              Mutka King runs <b className="text-white">4 parallel lanes</b> — pick a duration tab (<b className="text-white">30s / 1m / 5m / 10m</b>) at the top of the stage. Each lane reveals <b className="text-white">one card</b> from a shuffled 52-card deck every round. Place bets before the round locks — winnings pay your stake × the multiplier on a hit.
            </p>
            <div>
              <p className="text-[10px] uppercase tracking-widest text-gray-500 font-bold mb-1.5">Bet types & payouts</p>
              <div className="grid grid-cols-3 gap-2">
                <div className="rounded-lg bg-dark-800/60 border border-dark-600/40 px-2 py-1.5 text-center">
                  <p className="text-[10px] text-gray-400">Color</p>
                  <p className="text-gold-light font-black">2x</p>
                </div>
                <div className="rounded-lg bg-dark-800/60 border border-dark-600/40 px-2 py-1.5 text-center">
                  <p className="text-[10px] text-gray-400">Suit</p>
                  <p className="text-gold-light font-black">5x</p>
                </div>
                <div className="rounded-lg bg-dark-800/60 border border-dark-600/40 px-2 py-1.5 text-center">
                  <p className="text-[10px] text-gray-400">Card</p>
                  <p className="text-gold-light font-black">15x</p>
                </div>
              </div>
              <p className="text-[10px] text-gray-500 mt-1"><b>Color</b> = red/black of the drawn card · <b>Suit</b> = its suit (♠♥♦♣) · <b>Card</b> = the exact card.</p>
            </div>
            <ul className="text-gray-400 space-y-1 list-disc list-inside">
              <li>Each lane (30s / 1m / 5m / 10m) has its own period, round timer, and history.</li>
              <li>Min bet <b className="text-white">1</b>, max bet <b className="text-white">10,000</b> per slip.</li>
              <li>Place as many slips as you like per lane — they all settle when that lane's round reveals.</li>
              <li>Bets close when the countdown locks; the single card reveals shortly after.</li>
            </ul>
          </div>
        </div>

        {/* General FAQ — applies across the platform */}
      <div className="rounded-xl bg-dark-700/50 overflow-hidden">
        <div className="flex items-center gap-2 px-4 py-2.5 border-b border-dark-600/50">
          <FiAward className="w-4 h-4 text-gold-light" />
          <h3 className="text-white font-semibold text-sm">FAQ</h3>
        </div>
        <div className="divide-y divide-dark-600/40">
          {[
            {
              q: 'Are the games provably fair?',
              a: 'Outcomes are generated server-side using cryptographic randomness. Round seeds and results are stored so any draw can be audited.',
            },
            {
              q: 'Can I cancel a placed bet?',
              a: 'No — once a slip is submitted it is locked into the round. Double-check your stake and selection before placing.',
            },
            {
              q: 'How fast are winnings credited?',
              a: 'Wins are credited to your wallet automatically the moment the round settles. The balance widget updates in real-time over the socket.',
            },
            {
              q: 'What are the global stake limits?',
              a: 'Min 1 and max 10,000 per slip on most games. Some games (Lottery, Lucky Spin) use their own ticket pricing — check that game for specifics.',
            },
            {
              q: 'Can I play multiple games at once?',
              a: 'Yes. Each game runs on its own round/timer and your wallet is shared, so you can keep slips active across several games simultaneously.',
            },
            {
              q: 'Where can I see my history?',
              a: 'Every game page has a "Your Recent Bets" panel with the last 20+ outcomes. Your full transaction log is on the Profile page.',
            },
          ].map((item, i) => (
            <details key={i} className="group">
              <summary className="flex items-center justify-between gap-3 px-4 py-2.5 cursor-pointer list-none hover:bg-dark-800/30">
                <span className="text-white text-xs font-semibold">{item.q}</span>
                <span className="text-accent text-lg font-bold group-open:rotate-45 transition-transform">+</span>
              </summary>
              <div className="px-4 pb-3 pt-1 text-xs text-gray-400 leading-relaxed">
                {item.a}
              </div>
            </details>
          ))}
        </div>
      </div>
      </div>
    </div>
  );
}
