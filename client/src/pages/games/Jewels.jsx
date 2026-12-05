import { Component, Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { GiCutDiamond } from 'react-icons/gi';
import { FiPlay, FiSquare, FiX, FiZap } from '../../icons/fi';
import usePageTitle from '../../hooks/usePageTitle';
import useStore from '../../store/useStore';
import { useCurrency } from '../../contexts/CurrencyContext';
import { spinJewels, getJewelsState, getGameStats, getGameHistory } from '../../services/api';
import { isDemoMode, demoJewelsSpin, EMPTY_FREE } from '../../utils/demoGame';
import { FREE_SPINS, PAYTABLE, SCATTER_PAYS, SYMBOL_INFO } from '../../components/jewels/engine/slotRules';
import GameResultOverlay from '../../components/GameResultOverlay';
import GameHistory from '../../components/GameHistory';
import { GameTopRow, GameShell, GameHeaderBar } from '../../components/gameShell/GameShell';
import GameSidebar from '../../components/gameShell/GameSidebar';
import SplitLayout, { SPLIT_STAGE_H, splitStageHeight } from '../../components/gameShell/SplitLayout';
import { useGameShell } from '../../components/gameShell/useGameShell';
import { useGameSound } from '../../components/gameShell/useGameSound';
import { lerp } from '../../components/gameShell/CollapsingStage';
import { BetPanel, AutoPanel, deckPanel, PRIMARY, DANGER } from '../../components/gameShell/DeckPanels';

/**
 * Live Casino: Jewels slot (5 × 3 reels, 20 fixed lines). The server is the single source of truth
 * (server/src/services/jewelsService.js): each spin request draws the stops, settles the money and
 * keeps the player's free spins. The page sends the bet, spins the reels onto the server's stops
 * (SlotScene) and only then shows the win and the new balance.
 * Free spins (3+ scatters: 10 at ×3, they can retrigger) are owed to the player: they play by
 * themselves, at the bet that won them, and resume after a reload.
 * DEMO (logged out / empty balance, and no real free spins pending): the same maths in the page
 * (demoJewelsSpin, utils/demoGame.js).
 */

const SlotScene = lazy(() => import('../../components/jewels/SlotScene'));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MAX_SPIN_X = 66.25; // largest base-game spin (× stake), see jewelsService.js
const MAX_BET = 1000; // server limit (jewelsService.js)
const PAYOUT_TAGS = ['20 lines', `Wild up to ${PAYTABLE.W[2]}× line`, `Free spins ×${FREE_SPINS.multiplier}`, `up to ${Math.floor(MAX_SPIN_X * FREE_SPINS.multiplier)}x`];
const PAY_SYMBOLS = ['W', '7', 'D', 'E', 'R', 'B', 'A', 'K', 'Q', 'J'];

function webglAvailable() {
  try {
    const c = document.createElement('canvas');
    return !!(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl')));
  } catch {
    return false;
  }
}

class SceneBoundary extends Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(err) { console.warn('[Jewels] reels unavailable, using the 2D stage:', err?.message); this.props.onFail?.(); }
  render() { return this.state.failed ? this.props.fallback : this.props.children; }
}

/** How to play + paytable (symbol art drawn by the same atlas as the reels, loaded on open). */
function PaytableModal({ onClose }) {
  const [imgs, setImgs] = useState({});
  useEffect(() => {
    let off = false;
    import('../../components/jewels/symbolAtlas.js').then(({ createSymbolCanvas, symbolDataURL }) => {
      if (off) return;
      const c = createSymbolCanvas();
      const out = {};
      for (const k of [...PAY_SYMBOLS, 'S']) out[k] = symbolDataURL(c, k, 72);
      setImgs(out);
    }).catch(() => {});
    return () => { off = true; };
  }, []);
  const img = (k) => (imgs[k] ? <img src={imgs[k]} alt="" className="h-9 w-9 shrink-0 rounded-lg" /> : <span className="h-9 w-9 shrink-0 rounded-lg bg-dark-800" />);
  return (
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/70 sm:items-center sm:p-4" onClick={onClose}>
      <div className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-t-3xl border border-white/10 bg-dark-600 p-5 sm:rounded-3xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-bold text-white">How to play</h2>
          <button onClick={onClose} aria-label="Close" className="rounded-xl p-2 text-gray-400 hover:bg-white/5 hover:text-white"><FiX className="h-5 w-5" /></button>
        </div>
        <div className="mb-3 space-y-1 rounded-2xl bg-dark-800 p-3 text-xs leading-relaxed text-gray-300">
          <p>1. Set your bet and tap <b>Spin</b> (or the machine). Your bet covers all 20 lines; each line bets 1/20 of it.</p>
          <p>2. 3, 4 or 5 matching symbols on a line, from the leftmost reel, pay the line amounts below (only the best win per line). Wild stands in for every symbol except the Scatter.</p>
          <p>3. Scatters pay anywhere on the reels. 3 or more also win <b>{FREE_SPINS.award} free spins</b>: every win in them is ×{FREE_SPINS.multiplier}, and more scatters add 10 more. They play by themselves at the bet that won them.</p>
          <p>4. Tap Spin again while the reels turn to stop them early; the result does not change.</p>
          <p>5. Every spin is drawn by the server; the reels only show it. Return to player: 96.5%.</p>
        </div>
        <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-gray-400">Line pays · × line bet for 3 / 4 / 5</p>
        <div className="mb-3 grid grid-cols-2 gap-1.5">
          {PAY_SYMBOLS.map((k) => (
            <div key={k} className="flex items-center gap-2 rounded-xl bg-dark-800 px-2 py-1.5">
              {img(k)}
              <div className="min-w-0 text-xs">
                <p className="truncate font-semibold text-gray-200">{SYMBOL_INFO[k].name}</p>
                <p className="tabular-nums text-gray-400">{PAYTABLE[k].join(' · ')}</p>
              </div>
            </div>
          ))}
        </div>
        <div className="flex items-center gap-2 rounded-xl bg-dark-800 px-2 py-1.5 text-xs">
          {img('S')}
          <div>
            <p className="font-semibold text-gray-200">Scatter</p>
            <p className="tabular-nums text-gray-400">{SCATTER_PAYS.join(' · ')} × total bet for 3 / 4 / 5 · 3+ = {FREE_SPINS.award} free spins</p>
          </div>
        </div>
        <p className="mt-3 text-[11px] text-gray-500">DEMO mode is practice play when your balance is empty: same maths, no money.</p>
      </div>
    </div>
  );
}

export default function Jewels() {
  usePageTitle('Jewels');
  const { user, updateBalance } = useStore();
  const { formatCurrency } = useCurrency();
  const shell = useGameShell({ slug: 'jewels', title: 'Jewels', shareText: 'Spin the Jewels slot on NGO Club!' });
  const { muted, toggleMute, play } = useGameSound({ storageKey: 'jewels_muted', containerRef: shell.shellRef });
  const [rulesOpen, setRulesOpen] = useState(false);

  // free spins: the server's (live) and the page's own (demo)
  const [liveFree, setLiveFree] = useState(EMPTY_FREE);
  const [demoFree, setDemoFree] = useState(EMPTY_FREE);
  // a player with real free spins pending stays LIVE even at zero balance: those spins are owed
  const isDemo = isDemoMode(user) && !liveFree.active;
  const free = isDemo ? demoFree : liveFree;
  const freeRef = useRef(free);
  freeRef.current = free;
  const demoRef = useRef(isDemo);
  demoRef.current = isDemo;

  const [amount, setAmountRaw] = useState('');
  const setAmount = useCallback((v) => {
    if (parseFloat(v) > MAX_BET) {
      toast(`Maximum bet is ${MAX_BET.toLocaleString('en-US')}`, { id: 'jewels-max' });
      setAmountRaw(String(MAX_BET));
    } else setAmountRaw(v);
  }, []);
  const [busy, setBusy] = useState(false); // a spin is in progress (request + reels + win display)
  const busyRef = useRef(false);
  const [reelsTurning, setReelsTurning] = useState(false);
  const [spin, setSpin] = useState(null); // { id, stops }
  const [slamKey, setSlamKey] = useState(0);
  const [presentation, setPresentation] = useState(null);
  const [result, setResult] = useState(null);
  const [showResult, setShowResult] = useState(false);
  const [session, setSession] = useState([]);
  const [savedRounds, setSavedRounds] = useState([]);
  const [stats, setStats] = useState(null);
  const [historyKey, setHistoryKey] = useState(0);
  const stateRef = useRef({ phase: 'idle', winning: false, free: false });
  const stopWaiter = useRef(null);
  const netRef = useRef(0);
  const [glOk] = useState(() => webglAvailable());
  const sceneOk = useRef(glOk);
  const [sceneReady, setSceneReady] = useState(false);
  const [sceneFailed, setSceneFailed] = useState(false);
  const canPlay = !glOk || sceneFailed || sceneReady; // never spin before the reels can show it
  const [freePaused, setFreePaused] = useState(false); // a free spin failed: wait for the player
  const restStops = useMemo(() => [3, 9, 14, 20, 27], []);

  // auto-play
  const [autoEnabled, setAutoEnabled] = useState(false);
  const [autoRounds, setAutoRounds] = useState(10);
  const [stopProfit, setStopProfit] = useState('');
  const [autoRunning, setAutoRunning] = useState(false);
  const [autoLeft, setAutoLeft] = useState(0);
  const auto = useRef({ running: false, left: 0 });
  useEffect(() => () => { auto.current.running = false; }, []);

  stateRef.current.free = free.active;

  // real free spins pending from an earlier visit
  const userId = user?.id;
  const syncFree = useCallback(() => {
    if (!userId) return Promise.resolve();
    return getJewelsState().then((r) => setLiveFree(r.data.data?.free || EMPTY_FREE)).catch(() => {});
  }, [userId]);
  useEffect(() => { syncFree(); }, [syncFree]);

  const loadStats = useCallback(() => {
    if (!userId) return;
    getGameStats().then((r) => setStats((r.data.data || []).find((s) => s.game_type === 'jewels') || null)).catch(() => {});
  }, [userId]);
  useEffect(() => { loadStats(); }, [loadStats]);

  useEffect(() => {
    if (!userId) return undefined;
    let cancelled = false;
    getGameHistory(1, 30, 'jewels').then((res) => {
      if (cancelled) return;
      setSavedRounds((res.data.data?.bets || []).map((b) => ({ id: b.id, label: `${Number(b.multiplier || 0).toFixed(2)}x`, win: !!b.is_win })));
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [userId, historyKey]);

  // stats + history refresh once play goes quiet (not after every spin: the game rate limit counts
  // those requests too, and a long auto or free-spin run would hit it)
  const refreshTimer = useRef(null);
  const quietRef = useRef(true);
  const scheduleRefresh = useCallback(() => {
    clearTimeout(refreshTimer.current);
    refreshTimer.current = setTimeout(() => {
      if (!quietRef.current) { scheduleRefresh(); return; }
      loadStats();
      setHistoryKey((k) => k + 1);
    }, 1500);
  }, [loadStats]);
  useEffect(() => () => clearTimeout(refreshTimer.current), []);

  /** Resolves when the reels have stopped (or at once without the 3D scene). */
  const waitForReels = (id) => new Promise((resolve) => {
    if (!sceneOk.current) { setTimeout(resolve, 900); return; }
    stopWaiter.current = { id, resolve };
    // safety net: a lost WebGL context must never freeze the game
    setTimeout(() => { if (stopWaiter.current?.id === id) { stopWaiter.current = null; resolve(); } }, 12000);
  });
  const onStopped = useCallback((id) => {
    const w = stopWaiter.current;
    if (w && w.id === id) { stopWaiter.current = null; w.resolve(); }
  }, []);
  const onReelStop = useCallback(() => play('wheelTick'), [play]);
  const onSceneReady = useCallback(() => setSceneReady(true), []);

  /** One spin (a free spin if any are pending). Returns the server's data, or null on failure. */
  const playRound = async ({ quiet = false } = {}) => {
    if (busyRef.current) return null;
    const demo = demoRef.current;
    const pendingFree = freeRef.current.active;
    const betAmount = parseFloat(amount);
    if (!pendingFree && !(betAmount > 0)) { toast.error('Enter a valid bet amount'); return null; }
    busyRef.current = true;
    setBusy(true);
    setPresentation(null);
    setShowResult(false);
    stateRef.current.winning = false;
    try {
      const res = demo ? demoJewelsSpin(betAmount, freeRef.current) : await spinJewels(betAmount, pendingFree);
      const d = res.data.data;
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      stateRef.current.phase = 'spinning';
      setReelsTurning(true);
      setSpin({ id, stops: d.stops });
      await waitForReels(id);
      setReelsTurning(false);

      // the reels have stopped: now the win, the balance and the free-spin state
      if (!demo && d.newBalance != null) updateBalance(d.newBalance);
      if (demo) setDemoFree(d.free); else setLiveFree(d.free);
      const win = d.totalWin;
      stateRef.current.phase = 'presenting';
      stateRef.current.winning = win > 0;
      setPresentation({ id, lines: d.lines, scatterCells: d.scatters >= 3 ? d.scatterCells : [] });
      netRef.current += win - d.bet_amount;
      setSession((s) => [{ id, label: `${d.xBet.toFixed(2)}x`, win: d.is_win }, ...s].slice(0, 30));
      if (d.freeSpinsAwarded) toast.success(d.isFree ? `+${d.freeSpinsAwarded} free spins!` : `${d.freeSpinsAwarded} free spins at ×${FREE_SPINS.multiplier}!`);

      // popups: none inside a free-spin series (one summary at its end) or while auto runs
      if (d.freeSummary) {
        const s = d.freeSummary;
        if (s.win > 0) {
          setResult({ isWin: true, winAmount: s.win, betAmount: s.bet, multiplier: s.win / s.bet });
          setShowResult(true);
        } else {
          toast('Free spins over: no win this time');
        }
      } else if (!quiet && !d.isFree && !d.free.active) {
        const stake = d.bet_amount;
        setResult(win > stake
          ? { isWin: true, winAmount: win, betAmount: stake, multiplier: win / stake }
          : { isWin: false, betAmount: stake - win });
        setShowResult(true);
      }
      if (!demo) scheduleRefresh();
      await sleep(win > 0 ? 1500 : 350);
      stateRef.current.phase = 'idle';
      return d;
    } catch (error) {
      toast.error(error.response?.data?.message || 'Spin failed');
      stateRef.current.phase = 'idle';
      setReelsTurning(false);
      if (pendingFree && !demo) {
        // never retry a failed free spin in a loop: resync with the server and let the player resume
        setFreePaused(true);
        const f = error.response?.data?.free;
        if (f) setLiveFree({ ...EMPTY_FREE, ...f, active: f.remaining > 0 });
        else syncFree();
      }
      return null;
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  // free spins play by themselves (auto-play runs them inside its own loop)
  quietRef.current = !busy && !autoRunning && !free.active;
  useEffect(() => { if (!free.active) setFreePaused(false); }, [free.active]);
  useEffect(() => {
    if (!free.active || busy || autoRunning || freePaused || !canPlay) return undefined;
    const id = setTimeout(() => { if (freeRef.current.active && !busyRef.current) playRound(); }, 900);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [free.active, free.remaining, busy, autoRunning, freePaused, canPlay]);

  const startAuto = async () => {
    const rounds = autoRounds || Infinity;
    auto.current = { running: true, left: rounds };
    setAutoRunning(true);
    setAutoLeft(autoRounds);
    const stopAt = parseFloat(stopProfit) || 0;
    const startNet = netRef.current;
    while (auto.current.running) {
      const wasFree = freeRef.current.active;
      const d = await playRound({ quiet: true });
      if (!d) break;
      if (!wasFree) {
        auto.current.left -= 1;
        setAutoLeft(Number.isFinite(auto.current.left) ? auto.current.left : 0);
      }
      // finish a free-spin series before stopping
      if (!d.free.active) {
        if (auto.current.left <= 0) break;
        if (stopAt > 0 && netRef.current - startNet >= stopAt) { toast.success('Profit target reached'); break; }
      }
      await sleep(d.free.active ? 700 : 450);
    }
    auto.current.running = false;
    setAutoRunning(false);
  };
  const stopAuto = () => { auto.current.running = false; };

  /** The one action: spin, start auto, or (while the reels turn) stop them early. */
  const onSpin = () => {
    if (reelsTurning) { setSlamKey((k) => k + 1); return; }
    if (free.active && freePaused && !busy) { setFreePaused(false); return; }
    if (busy || autoRunning || free.active || !canPlay) return;
    if (autoEnabled) startAuto();
    else playRound();
  };

  const closeResult = useCallback(() => setShowResult(false), []);

  // ── stage ──
  const flatStage = (
    <div className="grid h-full w-full place-items-center">
      <GiCutDiamond className={`h-1/3 max-h-32 w-1/3 max-w-32 text-gray-500 ${reelsTurning ? 'animate-pulse' : ''}`} />
    </div>
  );
  const stage = (shrink) => {
    const sp = shrink.active ? shrink.progress : 0;
    return (
      <div
        data-game-console
        role="button"
        tabIndex={0}
        aria-label={reelsTurning ? 'Stop the reels' : 'Spin'}
        onClick={onSpin}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSpin(); } }}
        className={`relative cursor-pointer overflow-hidden rounded-2xl border border-white/10 bg-dark-600 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] ${shrink.active ? 'h-full' : SPLIT_STAGE_H}`}
        style={sp > 0 ? { borderRadius: Math.round(lerp(16, 14, sp)) } : undefined}
      >
        <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-1/2 bg-gradient-to-b from-white/[0.06] to-transparent" />
        <div className="absolute inset-0">
          {glOk ? (
            <SceneBoundary fallback={flatStage} onFail={() => { sceneOk.current = false; setSceneFailed(true); onStopped(stopWaiter.current?.id); }}>
              <Suspense fallback={null}>
                <SlotScene spin={spin} restStops={restStops} slamKey={slamKey} presentation={presentation} stateRef={stateRef} onStopped={onStopped} onReelStop={onReelStop} onReady={onSceneReady} />
              </Suspense>
            </SceneBoundary>
          ) : flatStage}
        </div>
      </div>
    );
  };

  // ── controls ──
  const label = 'text-[11px] font-semibold uppercase tracking-[0.14em] text-gray-400';
  const controls = (
    <div className="grid grid-cols-1 gap-2 md:grid-cols-2 lg:grid-cols-1">
      <BetPanel amount={amount} setAmount={setAmount} balance={user?.balance} busy={busy || autoRunning || free.active} />
      <div className={deckPanel}>
        {free.active && (
          <div className="mb-2.5 flex items-center justify-between rounded-xl border border-accent/40 bg-accent/15 px-3 py-2">
            <div>
              <p className={`${label} !text-accent-100`}>Free spins ×{FREE_SPINS.multiplier}</p>
              <p className="text-sm font-bold tabular-nums text-white">{free.played} / {free.total} · bet {formatCurrency(free.bet)}</p>
            </div>
            <div className="text-right">
              <p className={label}>Won</p>
              <p className="text-sm font-bold tabular-nums text-emerald-400">{formatCurrency(free.win)}</p>
            </div>
          </div>
        )}
        {autoRunning ? (
          <button type="button" onClick={reelsTurning ? onSpin : stopAuto}
            className={`mb-3 inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl text-sm tracking-wide ${reelsTurning ? PRIMARY : DANGER}`}>
            {reelsTurning ? <><FiZap className="h-4 w-4" /> Quick stop</> : <><FiSquare className="h-3.5 w-3.5 fill-current" /> Stop Auto{autoLeft > 0 ? ` · ${autoLeft} left` : ''}</>}
          </button>
        ) : (
          <button type="button" onClick={onSpin} disabled={!reelsTurning && (busy || !canPlay || (free.active && !freePaused))}
            className={`mb-3 inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl text-sm tracking-wide ${PRIMARY}`}>
            {reelsTurning ? <><FiZap className="h-4 w-4" /> Quick stop</>
              : !canPlay ? <>Loading…</>
                : free.active && freePaused ? <><FiPlay className="h-4 w-4" /> Resume free spins · {free.remaining} left</>
                  : free.active ? <>Free spins · {free.remaining} left</>
                    : <><FiPlay className="h-4 w-4" /> {autoEnabled ? 'Start Auto' : 'Spin'}</>}
          </button>
        )}
        <AutoPanel
          title="Auto-spin"
          autoEnabled={autoEnabled}
          setAutoEnabled={setAutoEnabled}
          autoRounds={autoRounds}
          setAutoRounds={setAutoRounds}
          stopProfit={stopProfit}
          setStopProfit={setStopProfit}
          autoRunning={autoRunning}
          autoLeft={autoLeft}
        />
      </div>
    </div>
  );

  const winRate = stats && stats.total_bets ? ((stats.wins / stats.total_bets) * 100).toFixed(1) : '0.0';
  const netProfit = stats ? parseFloat(stats.total_won) - parseFloat(stats.total_wagered) : 0;
  const stripItems = (isDemo || !user ? session : savedRounds).slice(0, 30);
  const renderPill = (it, i) => (
    <span key={it.id ?? i} title={`${it.label} - ${it.win ? 'win' : 'loss'}`}
      className={`relative shrink-0 rounded-full bg-dark-400 font-bold tabular-nums ${i === 0 ? 'px-3 py-1 text-[13px]' : 'px-2.5 py-0.5 text-xs'} ${it.win ? 'text-emerald-400' : 'text-red-400'}`}>
      {it.label}
    </span>
  );
  const renderHistoryItem = useCallback((bet) => (
    <div key={bet.id} className="flex items-center justify-between px-3 py-2">
      <div className="min-w-0">
        <p className="truncate text-[13px] font-medium text-gray-100">{bet.result}</p>
        <p className="truncate text-[11px] text-gray-400">{new Date(bet.created_at).toLocaleString()}</p>
      </div>
      <span className={`shrink-0 text-[13px] font-semibold tabular-nums ${bet.is_win ? 'text-emerald-400' : 'text-rose-400'}`}>
        {bet.is_win
          ? `+${formatCurrency(parseFloat(bet.win_amount) - parseFloat(bet.bet_amount))}`
          : `-${formatCurrency(parseFloat(bet.bet_amount) - parseFloat(bet.win_amount))}`}
      </span>
    </div>
  ), [formatCurrency]);

  return (
    <div className="space-y-3 pb-4">
      <GameTopRow mode={isDemo ? 'DEMO' : 'LIVE'} shell={shell} />

      <GameShell shell={shell} Icon={GiCutDiamond} title="Jewels" scroll>
        <GameResultOverlay result={result} show={showResult && !busy} onClose={closeResult} title="Jewels" />
        <GameHeaderBar
          Icon={GiCutDiamond}
          title="Jewels"
          payouts={PAYOUT_TAGS}
          muted={muted}
          onToggleMute={toggleMute}
          onRules={() => setRulesOpen(true)}
          balance={user?.balance}
          balanceTo="/wallet"
        />

        <SplitLayout
          shell={shell}
          getFull={splitStageHeight}
          stage={stage}
          controls={controls}
          historyItems={stripItems}
          renderPill={renderPill}
          activity={
            <GameSidebar
              formatCurrency={formatCurrency}
              roundStatus={free.active ? 'Free spins' : busy ? 'Spinning' : 'Ready'}
              roundStatusBusy={busy}
              myCount={stats?.total_bets ?? 0}
              myCountLabel="spins"
              myStats={stats ? [
                { label: 'Win rate', value: `${winRate}%` },
                { label: 'Net', value: `${netProfit >= 0 ? '+' : '-'}${formatCurrency(Math.abs(netProfit))}`, tone: netProfit >= 0 ? 'text-emerald-400' : 'text-rose-400' },
              ] : []}
              myContent={<GameHistory gameType="jewels" title="Recent Spins" refreshKey={historyKey} renderItem={renderHistoryItem} />}
            />
          }
        />
        {rulesOpen && <PaytableModal onClose={() => setRulesOpen(false)} />}
      </GameShell>
    </div>
  );
}
