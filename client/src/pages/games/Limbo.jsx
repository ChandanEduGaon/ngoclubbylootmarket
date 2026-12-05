import { useState, useEffect, useCallback, useRef } from 'react';
import { FiTrendingUp } from '../../icons/fi';
import toast from 'react-hot-toast';
import useStore from '../../store/useStore';
import { useCurrency } from '../../contexts/CurrencyContext';
import { playLimbo, getGameStats, getGameHistory } from '../../services/api';
import GameResultOverlay from '../../components/GameResultOverlay';
import usePageTitle from '../../hooks/usePageTitle';
import GameHistory from '../../components/GameHistory';
import { isDemoMode, demoLimbo, LIMBO_MAX_TARGET } from '../../utils/demoGame';
import { useGameShell } from '../../components/gameShell/useGameShell';
import { useGameSound } from '../../components/gameShell/useGameSound';
import { GameTopRow, GameShell, GameHeaderBar } from '../../components/gameShell/GameShell';
import GameSidebar from '../../components/gameShell/GameSidebar';
import SplitLayout from '../../components/gameShell/SplitLayout';
import LimboStage, { limboStageHeight, ROLL_MS } from '../../components/limbo/LimboStage';
import LimboControls, { TARGETS, winChance } from '../../components/limbo/LimboControls';

// Limbo (see CLAUDE.md). Pick a target multiplier; the server draws a result multiplier and the
// round is a win when result >= target. The page owns state and the API call; the stage only
// counts up to the server's result.

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function Limbo() {
  usePageTitle('Limbo');

  const { user, checkAuth } = useStore();
  const { formatCurrency } = useCurrency();
  const isDemo = isDemoMode(user);

  const shell = useGameShell({ slug: 'limbo', title: 'Limbo', shareText: `Pick a target and beat it: up to ${LIMBO_MAX_TARGET}x!` });
  const { muted, toggleMute } = useGameSound({ storageKey: 'limbo_muted', containerRef: shell.shellRef });
  const [rulesOpen, setRulesOpen] = useState(false);

  const [amount, setAmount] = useState('');
  const [target, setTarget] = useState(null);
  const [playing, setPlaying] = useState(false);
  const [rolled, setRolled] = useState(null);    // { result, rollKey, tone }
  const [result, setResult] = useState(null);
  const [showResult, setShowResult] = useState(false);
  const [stats, setStats] = useState(null);
  const [historyKey, setHistoryKey] = useState(0);
  const [session, setSession] = useState([]);
  const [savedRounds, setSavedRounds] = useState([]);
  const netRef = useRef(0);

  // auto-play
  const [autoEnabled, setAutoEnabled] = useState(false);
  const [autoRounds, setAutoRounds] = useState(10);
  const [stopProfit, setStopProfit] = useState('');
  const [autoRunning, setAutoRunning] = useState(false);
  const [autoLeft, setAutoLeft] = useState(0);
  const auto = useRef({ running: false, left: 0 });

  const loadData = useCallback(async () => {
    if (!user) return;
    try {
      const statsRes = await getGameStats();
      setStats((statsRes.data.data || []).find((s) => s.game_type === 'limbo') || null);
    } catch { /* stats are optional */ }
  }, [user]);

  useEffect(() => { loadData(); }, [loadData]);
  useEffect(() => () => { auto.current.running = false; }, []);

  // history strip from saved rounds
  useEffect(() => {
    if (!user) return undefined;
    let cancelled = false;
    getGameHistory(1, 30, 'limbo')
      .then((res) => {
        if (cancelled) return;
        const bets = res.data.data?.bets || [];
        setSavedRounds(bets.map((b) => ({ id: b.id, value: parseFloat(b.result), win: !!b.is_win })));
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [user, historyKey]);

  // One round at `pick`. Returns true when it completed so auto-play knows whether to continue.
  const playRound = async (pick = target) => {
    if (!pick) { toast.error('Pick a target'); return false; }
    const betAmount = parseFloat(amount);
    if (!betAmount || betAmount <= 0) { toast.error('Enter a valid bet amount'); return false; }

    setPlaying(true);
    setResult(null);
    try {
      const res = isDemoMode(user) ? demoLimbo(betAmount, pick) : await playLimbo(betAmount, pick);
      const data = res.data.data;
      const value = parseFloat(data.resultMultiplier ?? data.result);

      // count up to the server's result, then colour it
      setRolled({ result: value, rollKey: Date.now(), tone: 'idle' });
      await sleep(ROLL_MS + 40);
      setRolled((r) => ({ ...r, tone: data.isWin ? 'win' : 'lose' }));

      const delta = data.isWin ? (parseFloat(data.winAmount) || 0) - betAmount : -betAmount;
      netRef.current += delta;
      setSession((s) => [{ id: `s${Date.now()}`, value, win: !!data.isWin }, ...s].slice(0, 30));
      setResult(data);
      setShowResult(!auto.current.running);

      if (!data.isDemo) {
        checkAuth();
        loadData();
        setHistoryKey((k) => k + 1);
      }
      return true;
    } catch (error) {
      toast.error(error.response?.data?.message || 'Failed to play');
      return false;
    } finally {
      setPlaying(false);
    }
  };

  const startAuto = async (pick) => {
    const rounds = autoRounds || Infinity;
    auto.current = { running: true, left: rounds };
    setAutoRunning(true);
    setAutoLeft(autoRounds);
    const goal = parseFloat(stopProfit) || 0;
    const startNet = netRef.current;
    while (auto.current.running) {
      const ok = await playRound(pick);
      if (!ok || !auto.current.running) break;
      auto.current.left -= 1;
      setAutoLeft(Number.isFinite(auto.current.left) ? auto.current.left : 0);
      if (auto.current.left <= 0) break;
      if (goal > 0 && netRef.current - startNet >= goal) { toast.success('Profit target reached'); break; }
      await sleep(500);
    }
    auto.current.running = false;
    setAutoRunning(false);
  };

  const stopAuto = () => { auto.current.running = false; };

  // Tap-to-bet: tapping a target plays right away (with Auto on it only selects).
  const onPick = (t) => {
    if (playing || autoRunning) return;
    setTarget(t);
    if (!autoEnabled) playRound(t);
  };

  const closeResult = useCallback(() => setShowResult(false), []);

  const winRate = stats && stats.total_bets ? ((stats.wins / stats.total_bets) * 100).toFixed(1) : '0.0';
  const netProfit = stats ? (parseFloat(stats.total_won) - parseFloat(stats.total_wagered)).toFixed(2) : '0.00';
  const stripItems = (isDemo || !user ? session : savedRounds).slice(0, 30);

  const renderHistoryItem = useCallback((bet) => {
    let d = bet.details;
    try { d = typeof d === 'string' ? JSON.parse(d) : d; } catch { d = {}; }
    return (
      <div key={bet.id} className="flex items-center justify-between px-3 py-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className={`h-7 px-1.5 shrink-0 rounded-lg flex items-center justify-center text-[11px] font-bold tabular-nums ${
            bet.is_win ? 'bg-emerald-500/20 text-emerald-300' : 'bg-red-500/20 text-red-300'
          }`}>
            {bet.result}
          </div>
          <div className="min-w-0">
            <p className="text-[13px] font-medium text-gray-100 truncate">
              {formatCurrency(parseFloat(bet.bet_amount))}{d?.target ? ` at ${Number(d.target).toFixed(2)}x` : ''}
            </p>
            <p className="text-[11px] text-gray-400 truncate">{new Date(bet.created_at).toLocaleString()}</p>
          </div>
        </div>
        <span className={`text-[13px] font-semibold tabular-nums shrink-0 ${bet.is_win ? 'text-emerald-400' : 'text-rose-400'}`}>
          {bet.is_win ? `+${formatCurrency(parseFloat(bet.win_amount))}` : `-${formatCurrency(parseFloat(bet.bet_amount))}`}
        </span>
      </div>
    );
  }, [formatCurrency]);

  // round pill: the result multiplier, green (win) or red (loss); newest is larger
  const renderPill = (it, i) => (
    <span
      key={it.id ?? i}
      title={`${Number(it.value).toFixed(2)}x - ${it.win ? 'win' : 'loss'}`}
      className={`relative shrink-0 px-1.5 ${i === 0 ? 'h-7 text-[12px]' : 'h-6 text-[11px]'} rounded-lg bg-dark-400 font-extrabold tabular-nums flex items-center justify-center ${it.win ? 'text-emerald-400' : 'text-red-400'}`}
    >
      {Number(it.value).toFixed(2)}x
    </span>
  );

  return (
    <div className="space-y-3 pb-4">
      <GameTopRow mode={isDemo ? 'DEMO' : 'LIVE'} shell={shell} />

      <GameShell shell={shell} Icon={FiTrendingUp} title="Limbo" scroll>
        <GameResultOverlay result={result} show={showResult && !playing && !autoRunning} onClose={closeResult} title="limbo" />

        <div className="relative">
          <GameHeaderBar
            Icon={FiTrendingUp}
            title="Limbo"
            muted={muted}
            onToggleMute={toggleMute}
            payouts={[...TARGETS.map((t) => `${t}x`), `up to ${LIMBO_MAX_TARGET}x`]}
            onRules={() => setRulesOpen((o) => !o)}
            balance={user?.balance}
            balanceTo="/wallet"
          />
          {rulesOpen && (
            <div className="absolute right-2 top-full mt-2 z-40 w-72 max-w-[calc(100vw-2rem)] rounded-xl bg-dark-400 border border-white/10 shadow-2xl p-3 text-xs text-gray-300 space-y-1.5">
              <p className="text-white font-bold text-sm">How to play</p>
              <p>1. Set your bet.</p>
              <p>2. Tap a target multiplier (or type your own, 1.01x to {LIMBO_MAX_TARGET}x): the round plays right away.</p>
              <p>3. The server draws a result multiplier. If it lands <b>at or above</b> your target, you win at your target.</p>
              <p>4. Higher targets pay more but hit less often: the win chance is shown next to the targets (e.g. 2x: {winChance(2).toFixed(2)}%).</p>
              <p>5. <b>Auto-play</b>: turn it on, tap a target to select it, choose the rounds, then press <b>Start Auto</b>.</p>
              <p className="text-gray-500">DEMO mode is practice play with the same odds when your balance is empty.</p>
              <button type="button" onClick={() => setRulesOpen(false)} className="mt-1 text-accent-300 font-semibold">Got it</button>
            </div>
          )}
        </div>

        <SplitLayout
          shell={shell}
          getFull={limboStageHeight}
          stage={(shrink) => (
            <LimboStage
              large={shell.isFullscreen}
              shrink={shrink}
              result={rolled?.result ?? null}
              rollKey={rolled?.rollKey}
              tone={rolled?.tone || 'idle'}
            />
          )}
          controls={
            <LimboControls
              amount={amount}
              setAmount={setAmount}
              balance={user?.balance}
              busy={playing || autoRunning}
              onPick={onPick}
              onStopAuto={stopAuto}
              onStartAuto={() => target && !playing && startAuto(target)}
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
              roundStatus={playing ? 'Playing' : 'Ready'}
              roundStatusBusy={playing}
              myCount={stats?.total_bets ?? 0}
              myCountLabel="rounds"
              myStats={stats ? [
                { label: 'Win rate', value: `${winRate}%` },
                { label: 'Net', value: `${parseFloat(netProfit) >= 0 ? '+' : ''}${formatCurrency(netProfit)}`, tone: parseFloat(netProfit) >= 0 ? 'text-emerald-400' : 'text-rose-400' },
              ] : []}
              myContent={<GameHistory gameType="limbo" title="Recent Rounds" refreshKey={historyKey} renderItem={renderHistoryItem} />}
            />
          }
        />
      </GameShell>
    </div>
  );
}

export default Limbo;
