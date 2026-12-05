import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import toast from 'react-hot-toast';
import useStore from '../../store/useStore';
import { useCurrency } from '../../contexts/CurrencyContext';
import { playCoinFlip, getGameStats, getGameHistory } from '../../services/api';
import GameResultOverlay from '../../components/GameResultOverlay';
import usePageTitle from '../../hooks/usePageTitle';
import { isDemoMode, demoCoinFlip } from '../../utils/demoGame';
import { GiTwoCoins } from 'react-icons/gi';
import GameSidebar from '../../components/gameShell/GameSidebar';
import GameHistory from '../../components/GameHistory';
import CoinStage, { coinStageHeight } from '../../components/coin/CoinStage';
import { useGameShell } from '../../components/gameShell/useGameShell';
import { useGameSound } from '../../components/gameShell/useGameSound';
import { GameTopRow, GameShell, GameHeaderBar } from '../../components/gameShell/GameShell';
import SplitLayout from '../../components/gameShell/SplitLayout';
import { CoinControls } from '../../components/coin/CoinControls';

// Layout follows the project's standard game body (see CLAUDE.md): stage | controls, history below.
// This page owns game state and the API call; every child is display / input only.

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

function CoinFlip() {
  usePageTitle('Coin Flip');

  const { user, checkAuth } = useStore();
  const { formatCurrency } = useCurrency();

  const [amount, setAmount] = useState('');
  const [prediction, setPrediction] = useState(null);
  const [flipping, setFlipping] = useState(false);
  const [result, setResult] = useState(null);
  const [showResult, setShowResult] = useState(false);
  const [stats, setStats] = useState(null);
  const [historyKey, setHistoryKey] = useState(0);

  // 3D stage state
  const [angle, setAngle] = useState(0);        // accumulated coin rotation (deg)
  const [tossing, setTossing] = useState(false); // coin is in the air
  const [landed, setLanded] = useState(null);    // 'heads' | 'tails' after landing
  const [session, setSession] = useState([]);    // this session's rounds, newest first
  const [net, setNet] = useState(0);

  // auto-flip
  const [autoEnabled, setAutoEnabled] = useState(false);
  const [autoRounds, setAutoRounds] = useState(10);
  const [stopProfit, setStopProfit] = useState('');
  const [autoRunning, setAutoRunning] = useState(false);
  const [autoLeft, setAutoLeft] = useState(0);
  const auto = useRef({ running: false, left: 0 });
  const netRef = useRef(0);

  const isDemo = isDemoMode(user);

  const shell = useGameShell({ slug: 'coin-flip', title: 'Coin Flip', shareText: 'Call heads or tails and win 1.95x!' });
  // sound: one click on every control in the game container (ZzFX), with a mute toggle
  const { muted, toggleMute } = useGameSound({ storageKey: 'coin_muted', containerRef: shell.shellRef });
  const [rulesOpen, setRulesOpen] = useState(false);

  // saved rounds for the history (demo rounds are never saved, so demo shows this session's tosses)
  const [savedRounds, setSavedRounds] = useState([]);
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    getGameHistory(1, 30, 'coin_flip')
      .then(res => {
        if (cancelled) return;
        const bets = res.data.data?.bets || [];
        setSavedRounds(bets.map(bet => ({ id: bet.id, side: bet.result, win: !!bet.is_win })));
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [user, historyKey]);

  useEffect(() => { loadStats(); }, [user]);
  useEffect(() => () => { auto.current.running = false; }, []);

  const loadStats = async () => {
    if (!user) return;
    try {
      const statsRes = await getGameStats();
      setStats((statsRes.data.data || []).find(s => s.game_type === 'coin_flip') || null);
    } catch {
      // stats are optional
    }
  };

  // One round on `side`. Returns true when it completed so auto-flip knows whether to continue.
  const playRound = async (side = prediction) => {
    if (!side) { toast.error('Pick heads or tails'); return false; }
    const betAmount = parseFloat(amount);
    if (!betAmount || betAmount <= 0) { toast.error('Enter a valid bet amount'); return false; }

    setFlipping(true);
    setResult(null);
    setLanded(null);

    try {
      const res = isDemoMode(user)
        ? demoCoinFlip(betAmount, side)
        : await playCoinFlip(betAmount, side);
      const data = res.data.data;

      // Toss: land on the real result (heads = 0deg, tails = 180deg) after 6 full flips
      setTossing(true);
      setAngle(a => Math.ceil(a / 360) * 360 + 360 * 6 + (data.result === 'tails' ? 180 : 0));
      await sleep(1700);
      setTossing(false);

      const delta = data.isWin ? (parseFloat(data.winAmount) || 0) - betAmount : -betAmount;
      netRef.current += delta;
      setNet(netRef.current);
      setLanded(data.result);
      setSession(s => [{ side: data.result, win: !!data.isWin }, ...s].slice(0, 30));
      setResult(data);
      setShowResult(!auto.current.running);

      if (!data.isDemo) {
        checkAuth();
        loadStats();
        setHistoryKey(k => k + 1);
      }
      return true;
    } catch (error) {
      toast.error(error.response?.data?.message || 'Failed to play');
      return false;
    } finally {
      setTossing(false);
      setFlipping(false);
    }
  };

  const startAuto = async (side) => {
    const rounds = autoRounds || Infinity;
    auto.current = { running: true, left: rounds };
    setAutoRunning(true);
    setAutoLeft(autoRounds);
    const target = parseFloat(stopProfit) || 0;
    const startNet = netRef.current;

    while (auto.current.running) {
      const ok = await playRound(side);
      if (!ok || !auto.current.running) break;
      auto.current.left -= 1;
      setAutoLeft(Number.isFinite(auto.current.left) ? auto.current.left : 0);
      if (auto.current.left <= 0) break;
      if (target > 0 && netRef.current - startNet >= target) { toast.success('Profit target reached'); break; }
      await sleep(900);
    }
    auto.current.running = false;
    setAutoRunning(false);
  };

  const stopAuto = () => { auto.current.running = false; };
  // Tap-to-bet: tapping Heads/Tails flips right away at the current bet
  // (or starts auto-flip on that side when Auto is on).
  const onPick = (side) => {
    if (flipping || autoRunning) return;
    setPrediction(side);
    if (!autoEnabled) playRound(side); // with Auto on, a tap only selects; Start Auto runs it
  };

  const closeResult = useCallback(() => setShowResult(false), []);

  const winRate = stats && stats.total_bets ? ((stats.wins / stats.total_bets) * 100).toFixed(1) : '0.0';
  const netProfit = stats ? (parseFloat(stats.total_won) - parseFloat(stats.total_wagered)).toFixed(2) : '0.00';

  let winStreak = 0;
  for (const s of session) { if (s.win) winStreak++; else break; }


  const stripItems = (isDemo || !user ? session : savedRounds).slice(0, 30);

  // Round pill: H / T, text green on a win / red on a loss (no dot, no border). Newest is larger.
  const renderPill = (it, i) => (
    <span
      key={it.id ?? i}
      title={`${it.side} - ${it.win ? 'win' : 'loss'}`}
      className={`relative shrink-0 ${i === 0 ? 'w-7 h-7 text-[11px]' : 'w-6 h-6 text-[10px]'} rounded-full bg-dark-400 font-extrabold flex items-center justify-center ${it.win ? 'text-emerald-400' : 'text-red-400'}`}
    >
      {it.side === 'heads' ? 'H' : 'T'}
    </span>
  );

  const renderHistoryItem = useCallback((bet) => (
    <div key={bet.id} className="flex items-center justify-between px-3 py-2">
      <div className="flex items-center gap-2 min-w-0">
        <div className={`w-7 h-7 shrink-0 rounded-full flex items-center justify-center text-[11px] font-bold ${
          bet.is_win ? 'bg-emerald-500/20 text-emerald-300' : 'bg-red-500/20 text-red-300'
        }`}>
          {bet.result === 'heads' ? 'H' : 'T'}
        </div>
        <div className="min-w-0">
          <p className="text-[13px] font-medium text-gray-100 truncate">
            {formatCurrency(parseFloat(bet.bet_amount))} on{' '}
            <span className="capitalize">{(typeof bet.details === 'string' ? JSON.parse(bet.details) : bet.details)?.prediction}</span>
          </p>
          <p className="text-[11px] text-gray-400 truncate">{new Date(bet.created_at).toLocaleString()}</p>
        </div>
      </div>
      <span className={`text-[13px] font-semibold tabular-nums shrink-0 ${bet.is_win ? 'text-emerald-400' : 'text-rose-400'}`}>
        {bet.is_win ? `+${formatCurrency(parseFloat(bet.win_amount))}` : `-${formatCurrency(parseFloat(bet.bet_amount))}`}
      </span>
    </div>
  ), [formatCurrency]);

  return (
    <div className="space-y-3 pb-4">
      <GameTopRow mode={isDemo ? 'DEMO' : 'LIVE'} shell={shell} />

      <GameShell shell={shell} Icon={GiTwoCoins} title="Coin Flip" scroll>
        {/* popup lives inside the container so it still shows in full screen; anchors to the stage */}
        <GameResultOverlay
          result={result}
          show={showResult && !flipping && !autoRunning}
          onClose={closeResult}
          title="coin"
        />

        <div className="relative">
          <GameHeaderBar
            Icon={GiTwoCoins}
            title="Coin Flip"
            muted={muted}
            onToggleMute={toggleMute}
            payouts={['1.95x']}
            onRules={() => setRulesOpen(o => !o)}
            balance={user?.balance}
            balanceTo="/wallet"
          />
          {rulesOpen && (
            <div className="absolute right-2 top-full mt-2 z-40 w-72 max-w-[calc(100vw-2rem)] rounded-xl bg-dark-400 border border-white/10 shadow-2xl p-3 text-xs text-gray-300 space-y-1.5">
              <p className="text-white font-bold text-sm">How to play</p>
              <p>1. Set your bet.</p>
              <p>2. Tap <b>Heads</b> or <b>Tails</b>: the coin flips right away.</p>
              <p>3. Call it right and you win <b className="text-emerald-400">1.95x</b> your bet. Each flip is a 50% chance.</p>
              <p>4. <b>Auto-flip</b>: turn it on, tap a side to select it, choose the rounds, then press <b>Start Auto</b>. An optional profit stop ends it early.</p>
              <p>5. Every result is decided by the server; the coin animation only shows it.</p>
              <p className="text-gray-500">DEMO mode is practice play when your balance is empty.</p>
              <button type="button" onClick={() => setRulesOpen(false)} className="mt-1 text-accent-300 font-semibold">Got it</button>
            </div>
          )}
        </div>

        <SplitLayout
          shell={shell}
          getFull={coinStageHeight}
          stage={(shrink) => (
            <CoinStage
              large={shell.isFullscreen}
              shrink={shrink}
              angle={angle}
              tossing={tossing}
              flipping={flipping}
              landed={landed}
              result={result}
              winStreak={winStreak}
              net={net}
              formatCurrency={formatCurrency}
            />
          )}
          controls={
            <CoinControls
              amount={amount}
              setAmount={setAmount}
              balance={user?.balance}
              busy={flipping || autoRunning}
             
              prediction={prediction}
              onPick={onPick}
              onStopAuto={stopAuto}
              onStartAuto={() => prediction && !flipping && startAuto(prediction)}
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
              roundStatus={flipping ? 'Tossing' : 'Ready'}
              roundStatusBusy={flipping}
              myCount={stats?.total_bets ?? 0}
              myCountLabel="bets placed"
              myStats={stats ? [
                { label: 'Win rate', value: `${winRate}%` },
                { label: 'Net', value: `${parseFloat(netProfit) >= 0 ? '+' : ''}${formatCurrency(netProfit)}`, tone: parseFloat(netProfit) >= 0 ? 'text-emerald-400' : 'text-rose-400' },
              ] : []}
              myContent={<GameHistory gameType="coin_flip" title="Recent Flips" refreshKey={historyKey} renderItem={renderHistoryItem} />}
            />
          }
        />
      </GameShell>
    </div>
  );
}

export default CoinFlip;
