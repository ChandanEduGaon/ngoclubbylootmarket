import { Component, Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { AnimatePresence, motion } from 'framer-motion';
import { GiCartwheel } from 'react-icons/gi';
import { FiRotateCcw, FiTrash2, FiRepeat, FiShield, FiX, FiUsers, FiClock } from '../../icons/fi';
import usePageTitle from '../../hooks/usePageTitle';
import useStore from '../../store/useStore';
import { useCurrency } from '../../contexts/CurrencyContext';
import { getRouletteRound } from '../../services/api';
import useLiveTable from '../../hooks/useLiveTable';
import {
  CHIP_VALUES, DEFAULT_LIMITS, PAYOUTS, evaluateBets, maxReturn, numberColor,
} from '../../utils/rouletteRules';
import RouletteFelt, { Chip } from '../../components/roulette/RouletteFelt';
import GameResultOverlay from '../../components/GameResultOverlay';
import { GameTopRow, GameShell, GameHeaderBar } from '../../components/gameShell/GameShell';
import GameSidebar from '../../components/gameShell/GameSidebar';
import SplitLayout, { SPLIT_STAGE_H } from '../../components/gameShell/SplitLayout';
import { useGameShell } from '../../components/gameShell/useGameShell';
import { useGameSound } from '../../components/gameShell/useGameSound';
import { lerp } from '../../components/gameShell/CollapsingStage';
import { KEY, KEY_ON } from '../../components/gameShell/controlStyles';

import { BrandWatermark } from '../../components/BrandLogo';
/**
 * Live Casino: Roulette (European, single zero). One shared table, run by the server
 * (server/src/services/rouletteService.js): it fixes each round's number before betting opens
 * (seed hash published), closes betting, spins and pays. This page only:
 *   1. joins the "roulette" socket room (betting / spin / settled events + table snapshots);
 *   2. replays the spin: the server sends the number and the ball-path seed, so every player sees
 *      the same throw land in the same pocket (RouletteScene);
 *   3. sends chips over REST. Taps are shown at once and sent in small batches (one request per
 *      burst of taps); the server's answer is the player's authoritative layout.
 * (Round state, socket and chip logic: hooks/useLiveTable.js, shared with Big Six.)
 * DEMO (logged out / empty balance): practice chips on the same live round, settled in the page
 * against the server's number with the same payouts. No money moves.
 */

// three.js / react-three-fiber load only with this page's stage, not in the main bundle
const RouletteScene = lazy(() => import('../../components/roulette/RouletteScene'));

function webglAvailable() {
  try {
    const c = document.createElement('canvas');
    return !!(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl')));
  } catch {
    return false;
  }
}

/** No WebGL, a lost context or a failed chunk load: show the 2D stage instead of breaking the page. */
class SceneBoundary extends Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(err) { console.warn('[Roulette] wheel unavailable, using the 2D stage:', err?.message); }
  render() { return this.state.failed ? this.props.fallback : this.props.children; }
}
const PAYOUT_TAGS = [`Straight ${PAYOUTS.straight}:1`, `Split ${PAYOUTS.split}:1`, `Street ${PAYOUTS.street}:1`, `Corner ${PAYOUTS.corner}:1`, `Line ${PAYOUTS.line}:1`, `Dozen ${PAYOUTS.dozen}:1`, `Red/Black ${PAYOUTS.red}:1`];

const NUM_TEXT = { red: 'text-red-400', black: 'text-gray-100', green: 'text-emerald-400' };
const NUM_BG = { red: 'bg-red-600', black: 'bg-dark-900', green: 'bg-emerald-600' };

function useIsPhone() {
  const q = '(max-width: 639px)';
  const [m, setM] = useState(() => window.matchMedia(q).matches);
  useEffect(() => {
    const mq = window.matchMedia(q);
    const on = () => setM(mq.matches);
    mq.addEventListener?.('change', on);
    return () => mq.removeEventListener?.('change', on);
  }, []);
  return m;
}

function FairnessModal({ roundId, currentHash, onClose }) {
  const [data, setData] = useState(null);
  useEffect(() => {
    if (!roundId) return;
    getRouletteRound(roundId).then((r) => setData(r.data.data)).catch(() => toast.error('Could not load round'));
  }, [roundId]);
  const rows = [
    ['Straight (one number)', PAYOUTS.straight], ['Split (2)', PAYOUTS.split], ['Street (3) / Trio', PAYOUTS.street],
    ['Corner (4) / First four', PAYOUTS.corner], ['Six line (6)', PAYOUTS.line], ['Dozen / Column (12)', PAYOUTS.dozen],
    ['Red · Black · Odd · Even · 1–18 · 19–36', PAYOUTS.red],
  ];
  return (
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/70 sm:items-center sm:p-4" onClick={onClose}>
      <div className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-t-3xl border border-white/10 bg-dark-600 p-5 sm:rounded-3xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-bold text-white">How to play</h2>
          <button onClick={onClose} aria-label="Close" className="rounded-xl p-2 text-gray-400 hover:bg-white/5 hover:text-white"><FiX className="h-5 w-5" /></button>
        </div>
        <div className="mb-3 space-y-1 rounded-2xl bg-dark-800 p-3 text-xs leading-relaxed text-gray-300">
          <p>1. Pick a chip, then tap the table while betting is open: a number, the line between numbers (split, street, corner, six line) or an outside box. Every tap adds that chip.</p>
          <p>2. Betting closes when the timer runs out, the ball is thrown and lands in one of 37 pockets (0–36).</p>
          <p>3. Every bet covering that number pays at the rates below; your stake comes back on top. Zero loses every outside bet.</p>
        </div>
        <div className="mb-4 overflow-hidden rounded-2xl bg-dark-800 text-xs">
          {rows.map(([label, p]) => (
            <div key={label} className="flex items-center justify-between border-b border-white/[0.04] px-3 py-2 last:border-0">
              <span className="text-gray-300">{label}</span><span className="font-bold tabular-nums text-white">{p}:1</span>
            </div>
          ))}
        </div>
        <h3 className="mb-2 flex items-center gap-2 text-sm font-bold text-white"><FiShield className="h-4 w-4 text-accent" /> Provably fair</h3>
        {roundId && (
          <div className="space-y-2 text-xs">
            <p className="text-gray-400">Round <span className="font-mono font-semibold text-white">{data ? (data.periodId || roundId) : roundId}</span></p>
            {!data ? <p className="text-gray-500">Loading…</p> : (
              <>
                <Row label="Winning number" value={data.result != null ? String(data.result) : '—'} />
                <Row label="Seed hash (published before betting)" value={data.seedHash} mono />
                <Row label="Server seed (revealed after the round)" value={data.serverSeed || '—'} mono />
              </>
            )}
          </div>
        )}
        <div className="mt-3 rounded-2xl bg-dark-800 p-3 text-xs leading-relaxed text-gray-400">
          <p className="mb-1 font-semibold text-gray-200">How to verify</p>
          <p>1. SHA-256(server seed) must equal the seed hash shown before the round.</p>
          <p>2. h = HMAC-SHA256(key: server seed, message: "round:&lt;round id&gt;:0", the round id as shown above, e.g. "round:20261205110001:0"); read it as eight 32-bit big-endian numbers.</p>
          <p>3. The first number below 4294967289 (37 × 116080197), mod 37, is the winning number (if none is, use ":1", ":2", …).</p>
        </div>
        {currentHash && <p className="mt-3 break-all text-[11px] text-gray-500">Current round hash: <span className="font-mono text-gray-400">{currentHash}</span></p>}
      </div>
    </div>
  );
}

function Row({ label, value, mono }) {
  return (
    <div className="rounded-xl bg-dark-800 px-3 py-2">
      <p className="text-gray-500">{label}</p>
      <p className={`mt-0.5 break-all text-white ${mono ? 'font-mono text-[11px]' : 'text-sm font-bold'}`}>{value}</p>
    </div>
  );
}

export default function Roulette() {
  usePageTitle('Roulette');
  const { user, isAuthenticated, updateBalance } = useStore();
  const shell = useGameShell({ slug: 'roulette', title: 'Roulette', shareText: 'Play live European roulette on NGO Club!' });
  const { muted, toggleMute, play } = useGameSound({ storageKey: 'roulette_muted', containerRef: shell.shellRef });
  const { formatCurrency } = useCurrency();
  const isPhone = useIsPhone();

  const [chip, setChip] = useState(10);
  const [fairRound, setFairRound] = useState(null);
  const t = useLiveTable({ key: 'roulette', evaluateBets, defaultLimits: DEFAULT_LIMITS, user, isAuthenticated, updateBalance, formatCurrency });
  const {
    ready, round, history, board, phase, leftMs, locked, rested, setRestedId, spin, isDemo, shownBets, myTotal,
    lastRound, addChips, undo, clearAll, rebet, double, canUndo, canClear, roundResult, setRoundResult, mine,
  } = t;
  const shownResult = rested ? round.result : null;
  const onPlace = useCallback((key) => addChips({ [key]: chip }), [addChips, chip]);

  // ── stage ──
  const view = phase === 'betting' || phase === 'idle' ? 'betting' : rested ? 'result' : 'spinning';
  const onSettledBall = useCallback((id) => setRestedId(id), [setRestedId]);
  const onImpact = useCallback((ev) => { if (ev.type !== 'bounce' || ev.strength > 0.4) play('wheelTick'); }, [play]);

  const secs = Math.ceil(leftMs / 1000);
  const urgent = phase === 'betting' && secs <= 5;
  const restNumber = history[0]?.result ?? round?.result ?? 0;
  const glOk = useMemo(() => webglAvailable(), []);

  const stage = (shrink) => {
    const sp = shrink.active ? shrink.progress : 0;
    // 2D stage (no WebGL): the wheel icon, spinning while the ball is in play
    const flatStage = (
      <div className="grid h-full w-full place-items-center">
        <GiCartwheel className={`h-1/2 max-h-40 w-1/2 max-w-40 text-gray-500 ${phase === 'spinning' && !rested ? 'animate-spin' : ''}`} />
      </div>
    );
    const h = shrink.active ? shrink.height : null;
    const infoTop = sp > 0 ? lerp(12, Math.max(6, (h - 46) / 2), sp) : 12;
    return (
      <div
        data-game-console
        className={`relative overflow-hidden rounded-2xl border border-white/10 bg-dark-600 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] ${shrink.active ? 'h-full' : SPLIT_STAGE_H}`}
        style={sp > 0 ? { borderRadius: Math.round(lerp(16, 14, sp)) } : undefined}
      >
        <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-1/2 bg-gradient-to-b from-white/[0.06] to-transparent" />
        {/* the wheel: fills the stage, glides to the right as the stage compacts */}
        <div className="absolute inset-y-0 right-0" style={{ width: sp > 0 ? `calc(${(1 - sp) * 100}% + ${Math.round(sp * 150)}px)` : '100%' }}>
          {ready && (glOk ? (
            <SceneBoundary fallback={flatStage}>
              <Suspense fallback={null}>
                <RouletteScene spin={spin} restNumber={restNumber} view={view} onSettled={onSettledBall} onImpact={onImpact} />
              </Suspense>
            </SceneBoundary>
          ) : flatStage)}
        </div>

        {/* live info: timer + round (left), winning number once the ball rests */}
        <div className="pointer-events-none absolute left-3" style={{ top: infoTop }}>
          {phase === 'betting' ? (
            <>
              <p className={`font-['Orbitron',sans-serif] text-3xl font-extrabold leading-none tabular-nums sm:text-4xl ${urgent ? 'text-red-400' : 'text-white'}`}
                style={sp > 0 ? { fontSize: lerp(36, 24, sp) } : undefined}>
                {String(secs).padStart(2, '0')}
              </p>
              <p className="mt-1 text-[11px] font-semibold uppercase tracking-wider text-gray-300">Place bets</p>
            </>
          ) : phase === 'spinning' && !rested ? (
            <p className="text-sm font-bold uppercase tracking-wider text-amber-300">No more bets</p>
          ) : round?.result != null ? (
            <div className="flex items-center gap-2">
              <span className={`grid place-items-center rounded-full font-extrabold text-white tabular-nums shadow ${NUM_BG[numberColor(round.result)]}`}
                style={{ width: lerp(44, 36, sp), height: lerp(44, 36, sp), fontSize: lerp(20, 16, sp) }}>
                {round.result}
              </span>
              <span className="text-[11px] font-semibold uppercase tracking-wider text-gray-300">{numberColor(round.result)}</span>
            </div>
          ) : null}
          {round?.roundId && sp < 0.5 && (
            <p className="mt-1 text-[10px] font-mono text-gray-400" style={{ opacity: 1 - sp * 2 }}>Round {round.periodId || `#${round.roundId}`}</p>
          )}
        </div>
        <div className="pointer-events-none absolute bottom-3 left-3 flex items-center gap-1.5 rounded-full bg-black/40 px-2.5 py-1 text-xs font-semibold text-gray-200" style={{ opacity: 1 - sp }}>
          <FiUsers className="h-3.5 w-3.5" /> {board.count}
        </div>
      </div>
    );
  };

  // ── controls ──
  const label = 'text-[11px] font-semibold uppercase tracking-[0.14em] text-gray-400';
  const controls = (
    <div className="relative space-y-2 p-1.5 sm:p-2">
      <div className="flex items-end justify-between gap-2">
        <div>
          <p className={label}>Tap a pick to bet</p>
          <p className="mt-0.5 text-xs text-gray-300">Each tap adds <b className="tabular-nums text-white">{formatCurrency(chip)}</b>{isDemo && <span className="ml-1 text-amber-300">· practice chips</span>}</p>
        </div>
        <div className="text-right">
          <p className={label}>Total bet</p>
          <p className="text-base font-bold tabular-nums text-white">{formatCurrency(myTotal)}</p>
        </div>
      </div>

      {/* chip rack: the stake each tap places */}
      <div className="grid grid-cols-6 gap-1.5" role="radiogroup" aria-label="Chip value">
        {CHIP_VALUES.map((v) => (
          <button key={v} type="button" role="radio" aria-checked={chip === v} aria-label={`Chip ${v}`} onClick={() => setChip(v)}
            className={`flex h-11 items-center justify-center ${chip === v ? KEY_ON : KEY}`}>
            <Chip value={v} size={30} />
          </button>
        ))}
      </div>

      {/* the felt + "betting closed" cover */}
      <div className="relative">
        <RouletteFelt variant={isPhone ? 'vertical' : 'horizontal'} bets={shownBets} onPlace={onPlace} locked={locked} result={shownResult} />
        <AnimatePresence>
          {locked && phase !== 'idle' && !rested && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              className="absolute inset-0 z-20 flex flex-col items-center justify-center rounded-xl bg-dark-700/75">
              <p className="text-xs font-bold uppercase tracking-widest text-amber-200">Betting closed</p>
              <p className="mt-1 text-xs text-gray-300">The ball is in play</p>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <div className="grid grid-cols-4 gap-1.5">
        <button type="button" onClick={undo} disabled={!canUndo} className={`flex h-10 items-center justify-center gap-1.5 text-xs font-bold ${KEY}`}><FiRotateCcw className="h-4 w-4" /> Undo</button>
        <button type="button" onClick={clearAll} disabled={!canClear} className={`flex h-10 items-center justify-center gap-1.5 text-xs font-bold ${KEY}`}><FiTrash2 className="h-4 w-4" /> Clear</button>
        <button type="button" onClick={rebet} disabled={locked || !Object.keys(lastRound).length} className={`flex h-10 items-center justify-center gap-1.5 text-xs font-bold ${KEY}`}><FiRepeat className="h-4 w-4" /> Rebet</button>
        <button type="button" onClick={double} disabled={locked || myTotal <= 0} className={`flex h-10 items-center justify-center text-xs font-bold ${KEY}`}>2×</button>
      </div>
      {myTotal > 0 && (
        <p className="text-right text-[11px] text-gray-400">Max win <b className="tabular-nums text-gray-100">{formatCurrency(maxReturn(shownBets))}</b></p>
      )}
    </div>
  );

  // ── activity: this round's table (All / Top) + my rounds ──
  const cols = 'grid grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1fr)] items-center gap-2';
  const headings = (left) => (
    <div className={`${cols} px-3 text-[11px] font-semibold uppercase tracking-wider text-gray-400`}>
      <span>{left}</span><span className="text-right">Bet</span><span className="text-right">Win</span>
    </div>
  );
  const emptyRow = (text) => <p className="relative isolate py-10 text-center text-[13px] font-medium text-gray-400"><BrandWatermark />{text}</p>;
  const playerRow = (p) => (
    <div key={p.id} className={`${cols} rounded-lg border px-3 py-2 text-[13px] ${p.win > 0 ? 'border-accent/20 bg-accent/10' : 'border-white/[0.06] bg-dark-400'}`}>
      <span className="truncate font-medium text-gray-100">{p.name} <span className="text-[11px] text-gray-400">· {p.positions}</span></span>
      <span className="text-right tabular-nums text-gray-200">{formatCurrency(p.amount)}</span>
      <span className={`text-right font-semibold tabular-nums ${p.win > 0 ? 'text-emerald-400' : 'text-gray-500'}`}>{p.win > 0 ? formatCurrency(p.win) : p.win === 0 ? '—' : ''}</span>
    </div>
  );
  const topPlayers = board.players.filter((p) => p.win > 0).slice(0, 10);
  const settledMine = mine.filter((m) => !m.refunded);
  const myWins = settledMine.filter((m) => m.win > m.amount).length;
  const myNet = settledMine.reduce((acc, m) => acc + m.win - m.amount, 0);
  const myList = !isAuthenticated ? emptyRow('Sign in to see your history') : mine.length === 0 ? emptyRow('No finished rounds yet') : (
    <div className="space-y-1.5">
      {headings('Round')}
      {mine.map((m) => (
        <div key={m.roundId} className={`${cols} rounded-lg border px-3 py-2 text-[13px] ${m.win > m.amount ? 'border-accent/20 bg-accent/10' : 'border-white/[0.06] bg-dark-400'}`}>
          <button type="button" onClick={() => setFairRound(m.roundId)} className="flex items-center gap-1.5 truncate text-left font-medium text-gray-100 hover:text-white">
            <FiClock className="h-3 w-3 shrink-0 text-gray-400" />{m.periodId || `#${m.roundId}`}
            {m.result != null && <span className={`font-bold ${NUM_TEXT[numberColor(m.result)]}`}>· {m.result}</span>}
          </button>
          <span className="text-right tabular-nums text-gray-200">{formatCurrency(m.amount)}</span>
          <span className={`text-right font-semibold tabular-nums ${m.refunded ? 'text-gray-400' : m.win > m.amount ? 'text-emerald-400' : 'text-rose-400'}`}>
            {m.refunded ? 'Refund' : m.win > 0 ? formatCurrency(m.win) : '—'}
          </span>
        </div>
      ))}
    </div>
  );

  const phaseText = phase === 'betting' ? 'Betting' : phase === 'spinning' ? 'Spinning' : phase === 'settled' ? 'Result' : 'Waiting';

  return (
    <div className="space-y-3 pb-4">
      <GameTopRow mode={isDemo ? 'DEMO' : 'LIVE'} shell={shell} />

      <GameShell shell={shell} Icon={GiCartwheel} title="Roulette" scroll>
        <GameHeaderBar
          Icon={GiCartwheel}
          title="Roulette"
          payouts={PAYOUT_TAGS}
          muted={muted}
          onToggleMute={toggleMute}
          onRules={() => setFairRound(history[0]?.roundId || 'current')}
          balance={user?.balance}
          balanceTo="/wallet"
        />

        <SplitLayout
          shell={shell}
          stageShare={40}
          stage={stage}
          controls={controls}
          historyItems={history}
          historyUnit="spins"
          renderPill={(h) => (
            <button key={h.roundId} type="button" onClick={() => setFairRound(h.roundId)} title={`Round ${h.periodId || `#${h.roundId}`} — verify`}
              className={`flex h-7 min-w-[1.75rem] shrink-0 items-center justify-center rounded-full bg-dark-400 px-2 text-xs font-bold tabular-nums hover:bg-white/10 ${NUM_TEXT[numberColor(h.result)]}`}>
              {h.result}
            </button>
          )}
          activity={
            <GameSidebar
              formatCurrency={formatCurrency}
              roundStatus={phaseText}
              roundStatusBusy={phase !== 'betting'}
              board={{
                all: board.players.length === 0 ? emptyRow('No bets this round yet') : board.players.map(playerRow),
                top: topPlayers.length === 0 ? emptyRow('No winners yet this round') : topPlayers.map(playerRow),
                allCount: board.count,
                topCount: topPlayers.length,
                countLabel: `players · ${formatCurrency(board.totalWager || 0)} on the table`,
                headings: headings('Player'),
              }}
              myCount={mine.length}
              myCountLabel="rounds played"
              myStats={settledMine.length ? [
                { label: 'Win rate', value: `${((myWins / settledMine.length) * 100).toFixed(0)}%` },
                { label: 'Net', value: `${myNet >= 0 ? '+' : '-'}${formatCurrency(Math.abs(myNet))}`, tone: myNet >= 0 ? 'text-emerald-400' : 'text-rose-400' },
              ] : []}
              myContent={myList}
            />
          }
        />

        {/* Win/loss popup: anchored to the stage (data-game-console) */}
        <GameResultOverlay result={roundResult} show={!!roundResult} onClose={() => setRoundResult(null)} title="Roulette" />

        {fairRound && (
          <FairnessModal roundId={fairRound === 'current' ? null : fairRound} currentHash={round?.seedHash} onClose={() => setFairRound(null)} />
        )}
      </GameShell>

      <p className="flex items-center justify-center gap-1.5 text-[11px] text-gray-500">
        <FiShield className="h-3.5 w-3.5 text-accent" /> Provably fair · every spin verifiable
      </p>
    </div>
  );
}
