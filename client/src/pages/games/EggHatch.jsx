import { useState, useEffect, useCallback, useRef } from 'react';
import { FiGift } from '../../icons/fi';
import toast from 'react-hot-toast';
import useStore from '../../store/useStore';
import { useCurrency } from '../../contexts/CurrencyContext';
import { playEggHatch, getGameStats, getGameHistory } from '../../services/api';
import GameResultOverlay from '../../components/GameResultOverlay';
import usePageTitle from '../../hooks/usePageTitle';
import GameHistory from '../../components/GameHistory';
import { isDemoMode, demoEggHatch } from '../../utils/demoGame';
import { useGameShell } from '../../components/gameShell/useGameShell';
import { useGameSound } from '../../components/gameShell/useGameSound';
import { GameTopRow, GameShell, GameHeaderBar } from '../../components/gameShell/GameShell';
import GameSidebar from '../../components/gameShell/GameSidebar';
import SplitLayout from '../../components/gameShell/SplitLayout';
import { BetPanel, AutoPanel, Chip, deckPanel } from '../../components/gameShell/DeckPanels';
import EggStage, { eggStageHeight, EGG_COUNT } from '../../components/egg/EggStage';

// Layout follows the shared game-page structure (see CLAUDE.md).
// This page owns game state and the API call; every child is display / input only.

const sleep = (ms) => new Promise(r => setTimeout(r, ms));
// What an egg can hold (same set as the server); shown as a payout legend.
const EGG_VALUES = ['0x', '0.5x', '1x', '1.5x', '3x', '5x', '15x'];
const freshEggs = () => Array.from({ length: EGG_COUNT }, () => ({ cracked: false, value: null }));

// Auto-play egg order: which egg each auto round cracks. The server decides what an egg holds,
// so the order only changes which egg is played, never the odds.
const AUTO_ORDERS = [
  { id: 'seq', label: '1→6', hint: 'Crack eggs in order, 1 to 6, then repeat' },
  { id: 'odd', label: 'Odd', hint: 'Crack eggs 1, 3, 5 in turn' },
  { id: 'even', label: 'Even', hint: 'Crack eggs 2, 4, 6 in turn' },
  { id: 'random', label: 'Rand', hint: 'Crack a random egg each round' },
];
function eggForRound(order, k, selected) {
  switch (order) {
    case 'seq': return ((selected ?? 0) + k) % EGG_COUNT; // from the selected egg (or egg 1)
    case 'odd': return [0, 2, 4][k % 3];
    case 'even': return [1, 3, 5][k % 3];
    case 'random': return Math.floor(Math.random() * EGG_COUNT);
    default: return ((selected ?? 0) + k) % EGG_COUNT;
  }
}

function EggHatch() {
  usePageTitle('Egg Hatch');

  const { user, checkAuth } = useStore();
  const { formatCurrency } = useCurrency();
  const isDemo = isDemoMode(user);

  const shell = useGameShell({ slug: 'egg-hatch', title: 'Egg Hatch', shareText: 'Pick an egg: each hides a multiplier up to 15x!' });
  // sound: one click on every control in the game container (ZzFX), with a mute toggle
  const { muted, toggleMute } = useGameSound({ storageKey: 'egg_muted', containerRef: shell.shellRef });
  const [rulesOpen, setRulesOpen] = useState(false);

  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const [eggs, setEggs] = useState(freshEggs);
  const [picked, setPicked] = useState(null);
  const [result, setResult] = useState(null);
  const [showResult, setShowResult] = useState(false);
  const [stats, setStats] = useState(null);
  const [historyKey, setHistoryKey] = useState(0);

  const [session, setSession] = useState([]);       // this session's hatches, newest first
  const [savedRounds, setSavedRounds] = useState([]);
  const netRef = useRef(0);

  // auto-play
  const [autoEnabled, setAutoEnabled] = useState(false);
  const [autoRounds, setAutoRounds] = useState(10);
  const [autoOrder, setAutoOrder] = useState('seq'); // which egg each auto round cracks: see AUTO_ORDERS
  const [stopProfit, setStopProfit] = useState('');
  const [autoRunning, setAutoRunning] = useState(false);
  const [autoLeft, setAutoLeft] = useState(0);
  const auto = useRef({ running: false, left: 0 });


  useEffect(() => () => { auto.current.running = false; }, []);

  const loadData = useCallback(async () => {
    if (!user) return;
    try {
      const statsRes = await getGameStats();
      setStats((statsRes.data.data || []).find(s => s.game_type === 'egg_hatch') || null);
    } catch {
      // stats are optional
    }
  }, [user]);

  useEffect(() => { loadData(); }, [loadData]);

  // seed the history strip from saved hatches
  useEffect(() => {
    if (!user) return undefined;
    let cancelled = false;
    getGameHistory(1, 30, 'egg_hatch')
      .then(res => {
        if (cancelled) return;
        const bets = res.data.data?.bets || [];
        setSavedRounds(bets.map(b => ({ id: b.id, label: b.result || `${parseFloat(b.multiplier) || 0}x`, win: !!b.is_win })));
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [user, historyKey]);

  // One hatch of egg `i`. Returns true when it completed so auto-play knows whether to continue.
  const playRound = async (i) => {
    const betAmount = parseFloat(amount);
    if (!betAmount || betAmount <= 0) { toast.error('Enter a valid bet amount'); return false; }

    setBusy(true);
    setEggs(freshEggs());
    setPicked(i);
    setResult(null);

    try {
      const res = isDemoMode(user)
        ? demoEggHatch(betAmount)
        : await playEggHatch(betAmount);
      const data = res.data.data;

      // The server decided the multiplier; the egg only reveals it.
      setEggs(prev => prev.map((e, k) => (k === i ? { cracked: true, value: parseFloat(data.multiplier) || 0 } : e)));
      await sleep(900);

      const delta = data.isWin ? (parseFloat(data.winAmount) || 0) - betAmount : -betAmount;
      netRef.current += delta;
      setSession(s => [{ id: `s${Date.now()}`, label: data.result || `${data.multiplier}x`, win: !!data.isWin }, ...s].slice(0, 30));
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
      setEggs(freshEggs());
      setPicked(null);
      return false;
    } finally {
      setBusy(false);
    }
  };

  // i = the selected egg (the starting point for "in order"); may be null.
  const startAuto = async (i) => {
    let k = 0;
    const rounds = autoRounds || Infinity;
    auto.current = { running: true, left: rounds };
    setAutoRunning(true);
    setAutoLeft(autoRounds);
    const stopAt = parseFloat(stopProfit) || 0;
    const startNet = netRef.current;

    while (auto.current.running) {
      const ok = await playRound(eggForRound(autoOrder, k++, i));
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

  // Tap-to-bet: tapping an egg hatches it right away at the current bet
  // (or starts auto-play on that egg when Auto is on).
  const onPick = (i) => {
    if (busy || autoRunning) return;
    if (autoEnabled) setPicked(i); // with Auto on, a tap only selects; Start Auto runs it
    else playRound(i);
  };

  const closeResult = useCallback(() => {
    setShowResult(false);
    setEggs(freshEggs());
    setPicked(null);
  }, []);

  const winRate = stats && stats.total_bets ? ((stats.wins / stats.total_bets) * 100).toFixed(1) : '0.0';
  const netProfit = stats ? (parseFloat(stats.total_won) - parseFloat(stats.total_wagered)).toFixed(2) : '0.00';
  const stripItems = (isDemo || !user ? session : savedRounds).slice(0, 30);
  const deckBusy = busy || autoRunning;

  // Round pill: multiplier hatched, text green on a win / red on a loss (no dot, no border). Newest is drawn larger.
  const renderPill = (it, i) => (
    <span
      key={it.id ?? i}
      title={`Hatched ${it.label} - ${it.win ? 'win' : 'loss'}`}
      className={`relative shrink-0 rounded-full bg-dark-400 font-bold tabular-nums ${i === 0 ? 'px-3 py-1 text-[13px]' : 'px-2.5 py-0.5 text-xs'} ${it.win ? 'text-emerald-400' : 'text-red-400'}`}
    >
      {it.label}
    </span>
  );

  const renderHistoryItem = useCallback((bet) => (
    <div key={bet.id} className="flex items-center justify-between px-3 py-2">
      <div className="min-w-0">
        <p className="text-[13px] font-medium text-gray-100 truncate">
          {formatCurrency(parseFloat(bet.bet_amount))} · hatched {bet.result}
        </p>
        <p className="text-[11px] text-gray-400 truncate">{new Date(bet.created_at).toLocaleString()}</p>
      </div>
      <span className={`text-[13px] font-semibold tabular-nums shrink-0 ${bet.is_win ? 'text-emerald-400' : 'text-rose-400'}`}>
        {bet.is_win ? `+${formatCurrency(parseFloat(bet.win_amount))}` : `-${formatCurrency(parseFloat(bet.bet_amount))}`}
      </span>
    </div>
  ), [formatCurrency]);

  return (
    <div className="space-y-3 pb-4">
      <GameTopRow mode={isDemo ? 'DEMO' : 'LIVE'} shell={shell} />

      <GameShell shell={shell} Icon={FiGift} title="Egg Hatch" scroll>
        {/* popup lives inside the container so it still shows in full screen; anchors to the stage */}
        <GameResultOverlay
          result={result}
          show={showResult && !busy && !autoRunning}
          onClose={closeResult}
          title="egg"
        />

        <div className="relative">
          <GameHeaderBar
            Icon={FiGift}
            title="Egg Hatch"
            muted={muted}
            onToggleMute={toggleMute}
            payouts={EGG_VALUES}
            onRules={() => setRulesOpen(o => !o)}
            balance={user?.balance}
            balanceTo="/wallet"
          />
          {rulesOpen && (
            <div className="absolute right-2 top-full mt-2 z-40 w-72 max-w-[calc(100vw-2rem)] rounded-xl bg-dark-400 border border-white/10 shadow-2xl p-3 text-xs text-gray-300 space-y-1.5">
              <p className="text-white font-bold text-sm">How to play</p>
              <p>1. Set your bet.</p>
              <p>2. Tap any egg: it hatches right away.</p>
              <p>3. The egg reveals a multiplier from 0x up to <b className="text-emerald-400">15x</b>; you win bet × that multiplier.</p>
              <p>4. <b>Auto-play</b>: turn it on, choose the rounds and the egg order (1→6, odd, even or random), then press <b>Start Auto</b>. An optional profit stop ends it early.</p>
              <p>5. Every result is decided by the server; the egg only shows it.</p>
              <p className="text-gray-500">DEMO mode is practice play when your balance is empty.</p>
              <button type="button" onClick={() => setRulesOpen(false)} className="mt-1 text-accent-300 font-semibold">Got it</button>
            </div>
          )}
        </div>

        <SplitLayout
          shell={shell}
          getFull={eggStageHeight}
          stage={(shrink) => (
            <EggStage
              large={shell.isFullscreen}
              shrink={shrink}
              eggs={eggs}
              picked={picked}
              busy={deckBusy}
              onPick={onPick}
              autoEnabled={autoEnabled}
            />
          )}
          controls={
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-1 gap-2">
              <BetPanel amount={amount} setAmount={setAmount} balance={user?.balance} busy={deckBusy} />
              <div className={deckPanel}>
                <AutoPanel
                  autoEnabled={autoEnabled}
                  setAutoEnabled={setAutoEnabled}
                  autoRounds={autoRounds}
                  setAutoRounds={setAutoRounds}
                  stopProfit={stopProfit}
                  setStopProfit={setStopProfit}
                  autoRunning={autoRunning}
                  autoLeft={autoLeft}
                  onStopAuto={stopAuto}
                  onStartAuto={() => !busy && startAuto(picked)}
                  busy={busy}
                >
                  <div>
                    <p className="text-[11px] text-gray-400 mb-1.5">Egg order</p>
                    <div className="grid grid-cols-4 gap-1.5">
                      {AUTO_ORDERS.map(o => (
                        <Chip key={o.id} disabled={autoRunning} active={autoOrder === o.id} onClick={() => setAutoOrder(o.id)} title={o.hint} aria-label={o.hint}>
                          {o.label}
                        </Chip>
                      ))}
                    </div>
                  </div>
                </AutoPanel>
              </div>
            </div>
          }
          historyItems={stripItems}
          renderPill={renderPill}
          activity={
            <GameSidebar
              formatCurrency={formatCurrency}
              roundStatus={busy ? 'Hatching' : 'Ready'}
              roundStatusBusy={busy}
              myCount={stats?.total_bets ?? 0}
              myCountLabel="hatches"
              myStats={stats ? [
                { label: 'Win rate', value: `${winRate}%` },
                { label: 'Net', value: `${parseFloat(netProfit) >= 0 ? '+' : ''}${formatCurrency(netProfit)}`, tone: parseFloat(netProfit) >= 0 ? 'text-emerald-400' : 'text-rose-400' },
              ] : []}
              myContent={<GameHistory gameType="egg_hatch" title="Recent Hatches" refreshKey={historyKey} renderItem={renderHistoryItem} />}
            />
          }
        />
      </GameShell>

    </div>
  );
}

export default EggHatch;
