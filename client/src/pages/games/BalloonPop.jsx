import { useState, useEffect, useCallback, useRef } from 'react';
import { FiTarget } from '../../icons/fi';
import toast from 'react-hot-toast';
import useStore from '../../store/useStore';
import { useCurrency } from '../../contexts/CurrencyContext';
import { playBalloonPop, getGameStats, getGameHistory } from '../../services/api';
import GameResultOverlay from '../../components/GameResultOverlay';
import usePageTitle from '../../hooks/usePageTitle';
import GameHistory from '../../components/GameHistory';
import { isDemoMode, demoBalloonPop } from '../../utils/demoGame';
import { useGameShell } from '../../components/gameShell/useGameShell';
import { useGameSound } from '../../components/gameShell/useGameSound';
import { GameTopRow, GameShell, GameHeaderBar } from '../../components/gameShell/GameShell';
import GameSidebar from '../../components/gameShell/GameSidebar';
import SplitLayout from '../../components/gameShell/SplitLayout';
import BalloonStage, { balloonStageHeight } from '../../components/balloon/BalloonStage';
import BalloonControls, { MIN_TARGET, MAX_TARGET, TARGETS } from '../../components/balloon/BalloonControls';

// Layout follows the shared game-page structure (see CLAUDE.md).
// This page owns game state and the API call; every child is display / input only.

const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const parseDetails = (d) => { try { return typeof d === 'string' ? JSON.parse(d) : d || {}; } catch { return {}; } };

/** Balloon colour by inflation progress: green -> yellow -> orange -> red (tension cue). */
const balloonColor = (p) => (p < 0.4 ? '#22c55e' : p < 0.7 ? '#eab308' : p < 0.9 ? '#f97316' : '#ef4444');

function BalloonPop() {
  usePageTitle('Balloon Pop');

  const { user, checkAuth } = useStore();
  const { formatCurrency } = useCurrency();
  const isDemo = isDemoMode(user);

  const shell = useGameShell({ slug: 'balloon-pop', title: 'Balloon Pop', shareText: 'Pick a target and cash out before the balloon pops!' });
  // sound: one click on every control in the game container (ZzFX), with a mute toggle
  const { muted, toggleMute } = useGameSound({ storageKey: 'balloon_muted', containerRef: shell.shellRef });
  const [rulesOpen, setRulesOpen] = useState(false);

  const [amount, setAmount] = useState('');
  const [target, setTarget] = useState(null);
  const [busy, setBusy] = useState(false);          // a round is being sent or animated
  const [multiplier, setMultiplier] = useState(1.0); // live readout
  const [popped, setPopped] = useState(false);
  const [result, setResult] = useState(null);
  const [showResult, setShowResult] = useState(false);
  const [stats, setStats] = useState(null);
  const [historyKey, setHistoryKey] = useState(0);

  const [session, setSession] = useState([]);       // this session's rounds, newest first
  const [savedRounds, setSavedRounds] = useState([]);
  const netRef = useRef(0);

  // auto-play
  const [autoEnabled, setAutoEnabled] = useState(false);
  const [autoRounds, setAutoRounds] = useState(10);
  const [stopProfit, setStopProfit] = useState('');
  const [autoRunning, setAutoRunning] = useState(false);
  const [autoLeft, setAutoLeft] = useState(0);
  const auto = useRef({ running: false, left: 0 });

  const animRef = useRef(0);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true; // also re-armed after React's dev double-mount
    return () => {
      mounted.current = false;
      auto.current.running = false;
      cancelAnimationFrame(animRef.current);
    };
  }, []);

  const loadData = useCallback(async () => {
    if (!user) return;
    try {
      const statsRes = await getGameStats();
      setStats((statsRes.data.data || []).find(s => s.game_type === 'balloon_pop') || null);
    } catch {
      // stats are optional
    }
  }, [user]);

  useEffect(() => { loadData(); }, [loadData]);

  // seed the history strip from saved rounds
  useEffect(() => {
    if (!user) return undefined;
    let cancelled = false;
    getGameHistory(1, 30, 'balloon_pop')
      .then(res => {
        if (cancelled) return;
        const bets = res.data.data?.bets || [];
        setSavedRounds(bets.map(b => ({ id: b.id, pop: parseFloat(parseDetails(b.details).popPoint) || 0, win: !!b.is_win })));
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [user, historyKey]);

  /** Inflate from 1.00x to `end` over `ms`, eased; resolves when done. */
  const inflate = (end, ms) => new Promise((resolve) => {
    const start = performance.now();
    const tick = (now) => {
      if (!mounted.current) { resolve(); return; }
      const p = Math.min((now - start) / ms, 1);
      const eased = 1 - Math.pow(1 - p, 2); // fast start, slow near the end: tension
      setMultiplier(1 + (end - 1) * eased);
      if (p < 1) animRef.current = requestAnimationFrame(tick);
      else resolve();
    };
    animRef.current = requestAnimationFrame(tick);
  });

  // One round at target `t`. Returns true when it completed so auto-play knows whether to continue.
  const playRound = async (t) => {
    const betAmount = parseFloat(amount);
    if (!betAmount || betAmount <= 0) { toast.error('Enter a valid bet amount'); return false; }
    if (!t || t < MIN_TARGET || t > MAX_TARGET) { toast.error(`Pick a cash-out target (${MIN_TARGET}x - ${MAX_TARGET}x)`); return false; }

    setBusy(true);
    setPopped(false);
    setResult(null);
    setMultiplier(1.0);

    try {
      const res = isDemoMode(user)
        ? demoBalloonPop(betAmount, t)
        : await playBalloonPop(betAmount, t);
      const data = res.data.data;

      // The server decided it; the animation only shows it: inflate to the target (win) or the pop point (loss).
      const end = data.isWin ? t : Math.max(1, data.popPoint);
      const ms = Math.max(data.isWin ? 3000 : (3000 * (end - 1)) / (t - 1), 800);
      await inflate(end, ms);
      if (!mounted.current) return false;

      if (!data.isWin) setPopped(true);
      await sleep(data.isWin ? 400 : 600);

      const delta = data.isWin ? (parseFloat(data.winAmount) || 0) - betAmount : -betAmount;
      netRef.current += delta;
      setSession(s => [{ id: `s${Date.now()}`, pop: parseFloat(data.popPoint) || 0, win: !!data.isWin }, ...s].slice(0, 30));
      setResult(data);
      setShowResult(!auto.current.running);

      if (!data.isDemo) {
        checkAuth();
        loadData();
        setHistoryKey(k => k + 1);
      }
      return true;
    } catch (error) {
      toast.error(error.response?.data?.message || 'Failed to play');
      return false;
    } finally {
      if (mounted.current) setBusy(false);
    }
  };

  const startAuto = async (t) => {
    const rounds = autoRounds || Infinity;
    auto.current = { running: true, left: rounds };
    setAutoRunning(true);
    setAutoLeft(autoRounds);
    const stopAt = parseFloat(stopProfit) || 0;
    const startNet = netRef.current;

    while (auto.current.running) {
      const ok = await playRound(t);
      if (!ok || !auto.current.running) break;
      auto.current.left -= 1;
      setAutoLeft(Number.isFinite(auto.current.left) ? auto.current.left : 0);
      if (auto.current.left <= 0) break;
      if (stopAt > 0 && netRef.current - startNet >= stopAt) { toast.success('Profit target reached'); break; }
      await sleep(900);
    }
    auto.current.running = false;
    if (mounted.current) setAutoRunning(false);
  };

  const stopAuto = () => { auto.current.running = false; };

  // Tap-to-bet: tapping a target inflates right away at the current bet
  // (or starts auto-play at that target when Auto is on). No extra button.
  const onPick = (t) => {
    if (busy || autoRunning) return;
    setTarget(t);
    if (!autoEnabled) playRound(t); // with Auto on, a tap only selects; Start Auto runs it
  };

  const closeResult = useCallback(() => {
    setShowResult(false);
    setPopped(false);
    setMultiplier(1.0);
  }, []);

  const winRate = stats && stats.total_bets ? ((stats.wins / stats.total_bets) * 100).toFixed(1) : '0.0';
  const netProfit = stats ? (parseFloat(stats.total_won) - parseFloat(stats.total_wagered)).toFixed(2) : '0.00';

  const progress = target ? Math.min((multiplier - 1) / (target - 1), 1) : 0;
  const stripItems = (isDemo || !user ? session : savedRounds).slice(0, 30);

  const renderHistoryItem = useCallback((bet) => {
    const details = parseDetails(bet.details);
    return (
      <div key={bet.id} className="flex items-center justify-between px-3 py-2">
        <div className="min-w-0">
          <p className="text-[13px] font-medium text-gray-100 truncate">
            {formatCurrency(parseFloat(bet.bet_amount))} at {details.cashoutMultiplier}x
          </p>
          <p className="text-[11px] text-gray-400 truncate">
            {bet.is_win ? 'Cashed out' : `Popped at ${(parseFloat(details.popPoint) || 0).toFixed(2)}x`} · {new Date(bet.created_at).toLocaleString()}
          </p>
        </div>
        <span className={`text-[13px] font-semibold tabular-nums shrink-0 ${bet.is_win ? 'text-emerald-400' : 'text-rose-400'}`}>
          {bet.is_win ? `+${formatCurrency(parseFloat(bet.win_amount))}` : `-${formatCurrency(parseFloat(bet.bet_amount))}`}
        </span>
      </div>
    );
  }, [formatCurrency]);

  // Round pill: result text in green (win) or red (loss); no dot, no border. Newest is larger.
  const renderPill = (it, i) => (
    <span
      key={it.id ?? i}
      title={`Popped at ${it.pop.toFixed(2)}x - ${it.win ? 'win' : 'loss'}`}
      className={`relative shrink-0 rounded-full bg-dark-400 font-bold tabular-nums ${i === 0 ? 'px-3 py-1 text-[13px]' : 'px-2.5 py-0.5 text-xs'} ${it.win ? 'text-emerald-400' : 'text-red-400'}`}
    >
      {it.pop.toFixed(2)}x
    </span>
  );

  return (
    <div className="space-y-3 pb-4">
      <GameTopRow mode={isDemo ? 'DEMO' : 'LIVE'} shell={shell} />

      <GameShell shell={shell} Icon={FiTarget} title="Balloon Pop" scroll>
        {/* popup lives inside the container so it still shows in full screen; anchors to the stage */}
        <GameResultOverlay
          result={result}
          show={showResult && !busy && !autoRunning}
          onClose={closeResult}
          title="balloon"
        />

        <div className="relative">
          <GameHeaderBar
            Icon={FiTarget}
            title="Balloon Pop"
            muted={muted}
            onToggleMute={toggleMute}
            payouts={TARGETS.map(t => `${t}x`).concat(`up to ${MAX_TARGET}x`)}
            onRules={() => setRulesOpen(o => !o)}
            balance={user?.balance}
            balanceTo="/wallet"
          />
          {rulesOpen && (
            <div className="absolute right-2 top-full mt-2 z-40 w-72 max-w-[calc(100vw-2rem)] rounded-xl bg-dark-400 border border-white/10 shadow-2xl p-3 text-xs text-gray-300 space-y-1.5">
              <p className="text-white font-bold text-sm">How to play</p>
              <p>1. Set your bet.</p>
              <p>2. Tap a cash-out target (or type your own, {MIN_TARGET}x - {MAX_TARGET}x): the balloon starts inflating right away.</p>
              <p>3. If it reaches your target before it pops, you win bet × target.</p>
              <p>4. Higher targets pay more but pop more often.</p>
              <p>5. <b>Auto-play</b>: turn it on, tap a target to select it, choose the rounds, then press <b>Start Auto</b>. An optional profit stop ends it early.</p>
              <p>6. Every result is decided by the server; the balloon only shows it.</p>
              <p className="text-gray-500">DEMO mode is practice play when your balance is empty.</p>
              <button type="button" onClick={() => setRulesOpen(false)} className="mt-1 text-accent-300 font-semibold">Got it</button>
            </div>
          )}
        </div>

        <SplitLayout
          shell={shell}
          getFull={balloonStageHeight}
          stage={(shrink) => (
            <BalloonStage
              large={shell.isFullscreen}
              shrink={shrink}
              multiplier={multiplier}
              progress={progress}
              color={balloonColor(progress)}
              popped={popped}
              active={busy}
            />
          )}
          controls={
            <BalloonControls
              amount={amount}
              setAmount={setAmount}
              balance={user?.balance}
              busy={busy || autoRunning}
             
              target={target}
              onPick={onPick}
              onStopAuto={stopAuto}
              onStartAuto={() => target && !busy && startAuto(target)}
              autoEnabled={autoEnabled}
              setAutoEnabled={setAutoEnabled}
              autoRounds={autoRounds}
              setAutoRounds={setAutoRounds}
              stopProfit={stopProfit}
              setStopProfit={setStopProfit}
              autoRunning={autoRunning}
              autoLeft={autoLeft}
            />
          }
          historyItems={stripItems}
          renderPill={renderPill}
          activity={
            <GameSidebar
              formatCurrency={formatCurrency}
              roundStatus={busy ? 'Inflating' : 'Ready'}
              roundStatusBusy={busy}
              myCount={stats?.total_bets ?? 0}
              myCountLabel="rounds"
              myStats={stats ? [
                { label: 'Win rate', value: `${winRate}%` },
                { label: 'Net', value: `${parseFloat(netProfit) >= 0 ? '+' : ''}${formatCurrency(netProfit)}`, tone: parseFloat(netProfit) >= 0 ? 'text-emerald-400' : 'text-rose-400' },
              ] : []}
              myContent={<GameHistory gameType="balloon_pop" title="Recent Rounds" refreshKey={historyKey} renderItem={renderHistoryItem} />}
            />
          }
        />
      </GameShell>

    </div>
  );
}

export default BalloonPop;
