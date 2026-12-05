import { useState, useEffect, useCallback, useRef } from 'react';
import { GiCartwheel } from 'react-icons/gi';
import toast from 'react-hot-toast';
import useStore from '../../store/useStore';
import { useCurrency } from '../../contexts/CurrencyContext';
import { playLuckySpin, getGameStats, getGameHistory } from '../../services/api';
import GameResultOverlay from '../../components/GameResultOverlay';
import usePageTitle from '../../hooks/usePageTitle';
import GameHistory from '../../components/GameHistory';
import { isDemoMode, demoLuckySpin } from '../../utils/demoGame';
import { useGameShell } from '../../components/gameShell/useGameShell';
import { useGameSound } from '../../components/gameShell/useGameSound';
import { GameTopRow, GameShell, GameHeaderBar } from '../../components/gameShell/GameShell';
import GameSidebar from '../../components/gameShell/GameSidebar';
import SplitLayout from '../../components/gameShell/SplitLayout';
import SpinStage, { spinStageHeight, spinTarget, SEGMENTS, SPIN_SECONDS } from '../../components/spin/SpinStage';
import SpinControls from '../../components/spin/SpinControls';

// Layout follows the shared game-page structure (see CLAUDE.md).
// This page owns game state and the API call; every child is display / input only.

const MIN_BET = 5;
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

function LuckySpin() {
  usePageTitle('Lucky Spin');

  const { user, checkAuth } = useStore();
  const { formatCurrency } = useCurrency();
  const isDemo = isDemoMode(user);

  const shell = useGameShell({ slug: 'lucky-spin', title: 'Lucky Spin', shareText: 'Spin the wheel and win up to 10x!' });
  // sound: one click on every control in the game container (ZzFX), with a mute toggle
  const { muted, toggleMute, play } = useGameSound({ storageKey: 'spin_muted', containerRef: shell.shellRef });

  const [rulesOpen, setRulesOpen] = useState(false);

  const [amount, setAmount] = useState('');
  const [spinning, setSpinning] = useState(false);
  const [rotation, setRotation] = useState(0);
  const rotationRef = useRef(0);
  const [result, setResult] = useState(null);
  const [showResult, setShowResult] = useState(false);
  const [stats, setStats] = useState(null);
  const [historyKey, setHistoryKey] = useState(0);

  const [session, setSession] = useState([]);       // this session's spins, newest first
  const [savedRounds, setSavedRounds] = useState([]);
  const netRef = useRef(0);

  // auto-spin
  const [autoEnabled, setAutoEnabled] = useState(false);
  const [autoRounds, setAutoRounds] = useState(10);
  const [stopProfit, setStopProfit] = useState('');
  const [autoRunning, setAutoRunning] = useState(false);
  const [autoLeft, setAutoLeft] = useState(0);
  const auto = useRef({ running: false, left: 0 });

  useEffect(() => () => { auto.current.running = false; }, []);

  const loadData = useCallback(async () => {
    if (!user) return;
    try {
      const statsRes = await getGameStats();
      setStats((statsRes.data.data || []).find(s => s.game_type === 'lucky_spin') || null);
    } catch {
      // stats are optional
    }
  }, [user]);

  useEffect(() => { loadData(); }, [loadData]);

  // seed the history from saved spins
  useEffect(() => {
    if (!user) return undefined;
    let cancelled = false;
    getGameHistory(1, 30, 'lucky_spin')
      .then(res => {
        if (cancelled) return;
        const bets = res.data.data?.bets || [];
        setSavedRounds(bets.map(b => ({ id: b.id, label: b.result || '0x', win: !!b.is_win })));
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [user, historyKey]);

  // One spin. Returns true when it completed so auto-spin knows whether to continue.
  const playRound = async () => {
    const betAmount = parseFloat(amount);
    if (!betAmount || betAmount < MIN_BET) { toast.error(`Minimum bet is ${formatCurrency(MIN_BET)}`); return false; }

    setSpinning(true);
    setResult(null);

    try {
      const res = isDemoMode(user)
        ? demoLuckySpin(betAmount)
        : await playLuckySpin(betAmount);
      const data = res.data.data;

      // The server picked the segment; the wheel only shows it.
      const next = spinTarget(rotationRef.current, data.segmentIndex);
      rotationRef.current = next;
      setRotation(next);
      await sleep(SPIN_SECONDS * 1000 + 200);

      const delta = data.isWin ? (parseFloat(data.winAmount) || 0) - betAmount : -betAmount;
      netRef.current += delta;
      setSession(s => [{ id: `s${Date.now()}`, label: data.result || '0x', win: !!data.isWin }, ...s].slice(0, 30));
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
      setSpinning(false);
    }
  };

  const startAuto = async () => {
    const rounds = autoRounds || Infinity;
    auto.current = { running: true, left: rounds };
    setAutoRunning(true);
    setAutoLeft(autoRounds);
    const stopAt = parseFloat(stopProfit) || 0;
    const startNet = netRef.current;

    while (auto.current.running) {
      const ok = await playRound();
      if (!ok || !auto.current.running) break;
      auto.current.left -= 1;
      setAutoLeft(Number.isFinite(auto.current.left) ? auto.current.left : 0);
      if (auto.current.left <= 0) break;
      if (stopAt > 0 && netRef.current - startNet >= stopAt) { toast.success('Profit target reached'); break; }
      await sleep(900);
    }
    auto.current.running = false;
    setAutoRunning(false);
  };

  const stopAuto = () => { auto.current.running = false; };

  // One tap spins at the current bet (or starts auto-spin when Auto is on).
  const onSpin = () => {
    if (spinning || autoRunning) return;
    if (autoEnabled) startAuto();
    else playRound();
  };

  const closeResult = useCallback(() => setShowResult(false), []);

  const winRate = stats && stats.total_bets ? ((stats.wins / stats.total_bets) * 100).toFixed(1) : '0.0';
  const netProfit = stats ? (parseFloat(stats.total_won) - parseFloat(stats.total_wagered)).toFixed(2) : '0.00';
  const stripItems = (isDemo || !user ? session : savedRounds).slice(0, 30);

  const renderHistoryItem = useCallback((bet) => (
    <div key={bet.id} className="flex items-center justify-between px-3 py-2">
      <div className="min-w-0">
        <p className="text-[13px] font-medium text-gray-100 truncate">
          {formatCurrency(parseFloat(bet.bet_amount))} · landed {bet.result}
        </p>
        <p className="text-[11px] text-gray-400 truncate">{new Date(bet.created_at).toLocaleString()}</p>
      </div>
      <span className={`text-[13px] font-semibold tabular-nums shrink-0 ${bet.is_win ? 'text-emerald-400' : 'text-rose-400'}`}>
        {bet.is_win ? `+${formatCurrency(parseFloat(bet.win_amount))}` : `-${formatCurrency(parseFloat(bet.bet_amount))}`}
      </span>
    </div>
  ), [formatCurrency]);

  // Round pill: the segment landed, text green on a win / red on a loss (no dot, no border).
  const renderPill = (it, i) => (
    <span
      key={it.id ?? i}
      title={`Landed ${it.label} - ${it.win ? 'win' : 'loss'}`}
      className={`relative shrink-0 rounded-full bg-dark-400 font-bold tabular-nums ${i === 0 ? 'px-3 py-1 text-[13px]' : 'px-2.5 py-0.5 text-xs'} ${it.win ? 'text-emerald-400' : 'text-red-400'}`}
    >
      {it.label}
    </span>
  );

  return (
    <div className="space-y-3 pb-4">
      <GameTopRow mode={isDemo ? 'DEMO' : 'LIVE'} shell={shell} />

      <GameShell shell={shell} Icon={GiCartwheel} title="Lucky Spin" scroll>
        {/* popup lives inside the container so it still shows in full screen; anchors to the stage */}
        <GameResultOverlay
          result={result}
          show={showResult && !spinning && !autoRunning}
          onClose={closeResult}
          title="spin"
        />

        <div className="relative">
          <GameHeaderBar
            Icon={GiCartwheel}
            title="Lucky Spin"
            payouts={SEGMENTS.map(s => ({ label: s.label, color: s.color }))}
            muted={muted}
            onToggleMute={toggleMute}
            onRules={() => setRulesOpen(o => !o)}
            balance={user?.balance}
            balanceTo="/wallet"
          />
          {rulesOpen && (
            <div className="absolute right-2 top-full mt-2 z-40 w-72 max-w-[calc(100vw-2rem)] rounded-xl bg-dark-400 border border-white/10 shadow-2xl p-3 text-xs text-gray-300 space-y-1.5">
              <p className="text-white font-bold text-sm">How to play</p>
              <p>1. Set your bet (minimum {formatCurrency(MIN_BET)}).</p>
              <p>2. Tap <b>Spin</b> (or the wheel itself).</p>
              <p>3. The segment under the pointer sets your win: from 0x up to <b className="text-emerald-400">10x</b> your bet.</p>
              <p>4. <b>Auto-spin</b>: turn it on, choose the rounds, then press <b>Start Auto</b>. An optional profit stop ends it early.</p>
              <p>5. Every result is decided by the server; the wheel only shows it.</p>
              <p className="text-gray-500">DEMO mode is practice play when your balance is empty.</p>
              <button type="button" onClick={() => setRulesOpen(false)} className="mt-1 text-accent-300 font-semibold">Got it</button>
            </div>
          )}
        </div>

        <SplitLayout
          shell={shell}
          getFull={spinStageHeight}
          stage={(shrink) => (
            <SpinStage
              large={shell.isFullscreen}
              shrink={shrink}
              rotation={rotation}
              spinning={spinning}
              onSpin={onSpin}
              canSpin={!spinning && !autoRunning}
              onSegmentTick={() => play('wheelTick')}
            />
          )}
          controls={
            <SpinControls
              amount={amount}
              setAmount={setAmount}
              balance={user?.balance}
              busy={spinning || autoRunning}
              onSpin={onSpin}
              onStopAuto={stopAuto}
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
              roundStatus={spinning ? 'Spinning' : 'Ready'}
              roundStatusBusy={spinning}
              myCount={stats?.total_bets ?? 0}
              myCountLabel="spins"
              myStats={stats ? [
                { label: 'Win rate', value: `${winRate}%` },
                { label: 'Net', value: `${parseFloat(netProfit) >= 0 ? '+' : ''}${formatCurrency(netProfit)}`, tone: parseFloat(netProfit) >= 0 ? 'text-emerald-400' : 'text-rose-400' },
              ] : []}
              myContent={<GameHistory gameType="lucky_spin" title="Recent Spins" refreshKey={historyKey} renderItem={renderHistoryItem} />}
            />
          }
        />
      </GameShell>
    </div>
  );
}

export default LuckySpin;
