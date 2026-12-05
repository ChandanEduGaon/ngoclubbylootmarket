import { useState, useEffect, useCallback, useRef } from 'react';
import { GiPerspectiveDiceSixFacesRandom } from 'react-icons/gi';
import toast from 'react-hot-toast';
import useStore from '../../store/useStore';
import { useCurrency } from '../../contexts/CurrencyContext';
import { playDiceRoll, getGameStats, getGameHistory } from '../../services/api';
import GameResultOverlay from '../../components/GameResultOverlay';
import usePageTitle from '../../hooks/usePageTitle';
import GameHistory from '../../components/GameHistory';
import { isDemoMode, demoDiceRoll } from '../../utils/demoGame';
import { useGameShell } from '../../components/gameShell/useGameShell';
import { useGameSound } from '../../components/gameShell/useGameSound';
import { GameTopRow, GameShell, GameHeaderBar } from '../../components/gameShell/GameShell';
import GameSidebar from '../../components/gameShell/GameSidebar';
import SplitLayout from '../../components/gameShell/SplitLayout';
import DiceStage, { diceStageHeight } from '../../components/dice/DiceStage';
import DiceControls from '../../components/dice/DiceControls';

// Layout follows the shared game-page structure (see CLAUDE.md).
// This page owns game state and the API call; every child is display / input only.

const MULTIPLIER = 5.7;
const TOSS_MS = 1300; // die tumble (DiceScene runs 1.2s), lands on the server result
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

function DiceRoll() {
  usePageTitle('Dice Roll');

  const { user, checkAuth } = useStore();
  const { formatCurrency } = useCurrency();
  const isDemo = isDemoMode(user);

  const shell = useGameShell({ slug: 'dice-roll', title: 'Dice Roll', shareText: `Pick a number, roll the dice and win ${MULTIPLIER}x!` });
  // sound: one click on every control in the game container (ZzFX), with a mute toggle
  const { muted, toggleMute } = useGameSound({ storageKey: 'dice_muted', containerRef: shell.shellRef });
  const [rulesOpen, setRulesOpen] = useState(false);

  const [amount, setAmount] = useState('');
  const [prediction, setPrediction] = useState(null);
  const [rolling, setRolling] = useState(false);
  const [tossing, setTossing] = useState(false); // die is tumbling in 3D
  const [dieValue, setDieValue] = useState(1);
  const [result, setResult] = useState(null);
  const [showResult, setShowResult] = useState(false);
  const [stats, setStats] = useState(null);
  const [historyKey, setHistoryKey] = useState(0);

  // this session's rounds (newest first) + saved rounds for the history strip
  const [session, setSession] = useState([]);
  const [savedRounds, setSavedRounds] = useState([]);
  const netRef = useRef(0);

  // auto-roll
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
      setStats((statsRes.data.data || []).find(s => s.game_type === 'dice_roll') || null);
    } catch {
      // stats are optional
    }
  }, [user]);

  useEffect(() => { loadData(); }, [loadData]);
  useEffect(() => () => { auto.current.running = false; }, []);

  // seed the history strip from saved rounds
  useEffect(() => {
    if (!user) return undefined;
    let cancelled = false;
    getGameHistory(1, 30, 'dice_roll')
      .then(res => {
        if (cancelled) return;
        const bets = res.data.data?.bets || [];
        setSavedRounds(bets.map(b => ({ id: b.id, value: parseInt(b.result, 10), win: !!b.is_win })));
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [user, historyKey]);

  // One round on `pick`. Returns true when it completed so auto-roll knows whether to continue.
  const playRound = async (pick = prediction) => {
    if (!pick) { toast.error('Pick a number'); return false; }
    const betAmount = parseFloat(amount);
    if (!betAmount || betAmount <= 0) { toast.error('Enter a valid bet amount'); return false; }

    setRolling(true);
    setResult(null);

    try {
      const res = isDemoMode(user)
        ? demoDiceRoll(betAmount, pick)
        : await playDiceRoll(betAmount, pick);
      const data = res.data.data;
      const value = parseInt(data.result, 10);

      // tumble lands on the server result
      setDieValue(value);
      setTossing(true);
      await sleep(TOSS_MS);
      setTossing(false);

      const delta = data.isWin ? (parseFloat(data.winAmount) || 0) - betAmount : -betAmount;
      netRef.current += delta;
      setSession(s => [{ id: `s${Date.now()}`, value, win: !!data.isWin }, ...s].slice(0, 30));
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
      setTossing(false);
      setRolling(false);
    }
  };

  const startAuto = async (pick) => {
    const rounds = autoRounds || Infinity;
    auto.current = { running: true, left: rounds };
    setAutoRunning(true);
    setAutoLeft(autoRounds);
    const target = parseFloat(stopProfit) || 0;
    const startNet = netRef.current;

    while (auto.current.running) {
      const ok = await playRound(pick);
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

  // Tap-to-bet: tapping a number rolls right away at the current bet
  // (or starts auto-roll on that number when Auto is on). No extra Roll step.
  const onPick = (n) => {
    if (rolling || autoRunning) return;
    setPrediction(n);
    if (!autoEnabled) playRound(n); // with Auto on, a tap only selects; Start Auto runs it
  };

  const closeResult = useCallback(() => setShowResult(false), []);

  const winRate = stats && stats.total_bets ? ((stats.wins / stats.total_bets) * 100).toFixed(1) : '0.0';
  const netProfit = stats ? (parseFloat(stats.total_won) - parseFloat(stats.total_wagered)).toFixed(2) : '0.00';


  const stripItems = (isDemo || !user ? session : savedRounds).slice(0, 30);

  const renderHistoryItem = useCallback((bet) => {
    const details = typeof bet.details === 'string' ? JSON.parse(bet.details) : bet.details;
    return (
      <div key={bet.id} className="flex items-center justify-between px-3 py-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className={`w-7 h-7 shrink-0 rounded-lg flex items-center justify-center text-[12px] font-bold ${
            bet.is_win ? 'bg-emerald-500/20 text-emerald-300' : 'bg-red-500/20 text-red-300'
          }`}>
            {bet.result}
          </div>
          <div className="min-w-0">
            <p className="text-[13px] font-medium text-gray-100 truncate">
              {formatCurrency(parseFloat(bet.bet_amount))} on {details?.prediction}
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

  // Round pill: result text in green (win) or red (loss); no dot, no border. Newest is larger.
  const renderPill = (it, i) => (
    <span
      key={it.id ?? i}
      title={`Rolled ${it.value} - ${it.win ? 'win' : 'loss'}`}
      className={`relative shrink-0 ${i === 0 ? 'w-7 h-7 text-[12px]' : 'w-6 h-6 text-[11px]'} rounded-lg bg-dark-400 font-extrabold tabular-nums flex items-center justify-center ${it.win ? 'text-emerald-400' : 'text-red-400'}`}
    >
      {it.value}
    </span>
  );

  return (
    <div className="space-y-3 pb-4">
      <GameTopRow mode={isDemo ? 'DEMO' : 'LIVE'} shell={shell} />

      <GameShell shell={shell} Icon={GiPerspectiveDiceSixFacesRandom} title="Dice Roll" scroll>
        {/* popup lives inside the container so it still shows in full screen; anchors to the stage */}
        <GameResultOverlay
          result={result}
          show={showResult && !rolling && !autoRunning}
          onClose={closeResult}
          title="dice"
        />

        <div className="relative">
          <GameHeaderBar
            Icon={GiPerspectiveDiceSixFacesRandom}
            title="Dice Roll"
            muted={muted}
            onToggleMute={toggleMute}
            payouts={[`${MULTIPLIER}x`]}
            onRules={() => setRulesOpen(o => !o)}
            balance={user?.balance}
            balanceTo="/wallet"
          />
          {rulesOpen && (
            <div className="absolute right-2 top-full mt-2 z-40 w-72 max-w-[calc(100vw-2rem)] rounded-xl bg-dark-400 border border-white/10 shadow-2xl p-3 text-xs text-gray-300 space-y-1.5">
              <p className="text-white font-bold text-sm">How to play</p>
              <p>1. Set your bet.</p>
              <p>2. Tap a number from <b>1</b> to <b>6</b>: the die rolls right away.</p>
              <p>3. If the die lands on your number you win <b className="text-emerald-400">{MULTIPLIER}x</b> your bet.</p>
              <p>4. <b>Auto-roll</b>: turn it on, tap a number to select it, choose the rounds, then press <b>Start Auto</b>. An optional profit stop ends it early.</p>
              <p>5. Every result is decided by the server; the die animation only shows it.</p>
              <p className="text-gray-500">DEMO mode is practice play when your balance is empty.</p>
              <button type="button" onClick={() => setRulesOpen(false)} className="mt-1 text-accent-300 font-semibold">Got it</button>
            </div>
          )}
        </div>

        <SplitLayout
          shell={shell}
          getFull={diceStageHeight}
          stage={(shrink) => (
            <DiceStage
              large={shell.isFullscreen}
              shrink={shrink}
              dieValue={dieValue}
              tossing={tossing}
              rolling={rolling}
              result={result}
            />
          )}
          controls={
            <DiceControls
              amount={amount}
              setAmount={setAmount}
              balance={user?.balance}
              busy={rolling || autoRunning}
             
              prediction={prediction}
              onPick={onPick}
              onStopAuto={stopAuto}
              onStartAuto={() => prediction && !rolling && startAuto(prediction)}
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
              roundStatus={rolling ? 'Rolling' : 'Ready'}
              roundStatusBusy={rolling}
              myCount={stats?.total_bets ?? 0}
              myCountLabel="rolls"
              myStats={stats ? [
                { label: 'Win rate', value: `${winRate}%` },
                { label: 'Net', value: `${parseFloat(netProfit) >= 0 ? '+' : ''}${formatCurrency(netProfit)}`, tone: parseFloat(netProfit) >= 0 ? 'text-emerald-400' : 'text-rose-400' },
              ] : []}
              myContent={<GameHistory gameType="dice_roll" title="Recent Rolls" refreshKey={historyKey} renderItem={renderHistoryItem} />}
            />
          }
        />
      </GameShell>

    </div>
  );
}

export default DiceRoll;
