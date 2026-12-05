import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { FiTrendingUp, FiArrowUp, FiArrowDown, FiClock } from '../../icons/fi';
import toast from 'react-hot-toast';
import useStore from '../../store/useStore';
import { useCurrency } from '../../contexts/CurrencyContext';
import { placeOptionsTrade, getMyOptionsTrades, getGameStats } from '../../services/api';
import socketService from '../../services/socket';
import GameResultOverlay from '../../components/GameResultOverlay';
import usePageTitle from '../../hooks/usePageTitle';
import GameHistory from '../../components/GameHistory';
import { isDemoMode } from '../../utils/demoGame';
import { useGameShell } from '../../components/gameShell/useGameShell';
import { useGameSound } from '../../components/gameShell/useGameSound';
import { GameTopRow, GameShell, GameHeaderBar } from '../../components/gameShell/GameShell';
import GameSidebar from '../../components/gameShell/GameSidebar';
import SplitLayout, { SPLIT_STAGE_H } from '../../components/gameShell/SplitLayout';
import { BetPanel, Chip, deckPanel, deckLabel, deckLabelRow } from '../../components/gameShell/DeckPanels';
import { lerp } from '../../components/gameShell/CollapsingStage';
import PriceChart from '../../components/options/PriceChart';

// Options Trade (see CLAUDE.md "Options Trade"). The server owns the price: it streams one tick
// every 250 ms over the "options" socket room, takes the entry price itself when a trade arrives and
// settles every trade on its exact expiry tick. This page only shows the feed and sends trades.
// DEMO (no balance / logged out): practice trades against the same live server price, settled
// here on the same expiry tick with the same payout; no money moves.

const FALLBACK = { payout: 1.9, durations: [3, 5, 10, 15, 30], tickMs: 250, minBet: 1, maxBet: 10000 };
const KEEP_TICKS = 2400; // 10 minutes
const SETTLED_KEEP = 12;

// Up / Down keys: semantic win colours with the shared key depth (top highlight + ledge + press)
const PRESS = 'select-none transition-[transform,box-shadow,filter] duration-100 ease-out active:translate-y-[3px] disabled:opacity-40 disabled:pointer-events-none hover:brightness-110';
const UP_KEY = `${PRESS} bg-emerald-500 text-dark-900 shadow-[inset_0_1px_0_rgba(255,255,255,0.3),0_3px_0_#047857] active:shadow-[inset_0_1px_0_rgba(255,255,255,0.2),0_0_0_#047857]`;
const DOWN_KEY = `${PRESS} bg-red-500 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.25),0_3px_0_#991b1b] active:shadow-[inset_0_1px_0_rgba(255,255,255,0.15),0_0_0_#991b1b]`;

const FULL_STAGE_H = 'h-[34dvh] sm:h-[40dvh] md:h-[48dvh] lg:h-[60dvh]';

function OptionsTrade() {
  usePageTitle('Options Trade');

  const { user, updateBalance, checkAuth } = useStore();
  const { formatCurrency } = useCurrency();
  const isDemo = isDemoMode(user);
  const demoRef = useRef(isDemo);
  demoRef.current = isDemo;

  const shell = useGameShell({ slug: 'options-trade', title: 'Options Trade', shareText: 'Predict the live price: Up or Down in seconds!' });
  const { muted, toggleMute } = useGameSound({ storageKey: 'options_muted', containerRef: shell.shellRef });
  const [rulesOpen, setRulesOpen] = useState(false);

  const [cfg, setCfg] = useState(FALLBACK);
  const [connected, setConnected] = useState(false);
  const [amount, setAmount] = useState('');
  const [duration, setDuration] = useState(5);
  const [placing, setPlacing] = useState(false);
  const [open, setOpen] = useState([]);       // open trades (live + demo)
  const [settled, setSettled] = useState([]); // recently settled, newest first (chart tags + pills)
  const [saved, setSaved] = useState([]);     // saved trades for the history strip
  const [result, setResult] = useState(null);
  const [showResult, setShowResult] = useState(false);
  const [historyKey, setHistoryKey] = useState(0);
  const [stats, setStats] = useState(null);
  const [, setClock] = useState(0);

  // live price store, read by the chart every frame (no React re-render per tick)
  const feed = useRef({ ticks: [], offset: 0, recvAt: 0, prevP: null });
  const settledIds = useRef(new Set()); // a late trade response must not re-add a settled trade
  const openRef = useRef(open);
  openRef.current = open;
  const cfgRef = useRef(cfg);
  cfgRef.current = cfg;

  const lastTick = () => feed.current.ticks[feed.current.ticks.length - 1] || null;

  // a trade finished (from the server, or a demo trade settled here)
  const onTradeSettled = useCallback((trade) => {
    settledIds.current.add(trade.id);
    const done = { ...trade, settledAt: Date.now() };
    setOpen((prev) => prev.filter((t) => t.id !== trade.id));
    setSettled((prev) => [done, ...prev.filter((t) => t.id !== trade.id)].slice(0, SETTLED_KEEP));
    if (trade.status === 'tie') {
      toast(`Tie at ${Number(trade.exitPrice).toFixed(2)}: stake returned`, { icon: '↔' });
      return;
    }
    setResult({
      isWin: trade.status === 'won',
      winAmount: trade.winAmount,
      betAmount: trade.amount,
      multiplier: trade.payout,
      result: `${Number(trade.entryPrice).toFixed(2)} → ${Number(trade.exitPrice).toFixed(2)}`,
      prediction: trade.direction,
      isDemo: !!trade.demo,
    });
    setShowResult(true);
    if (!trade.demo) setHistoryKey((k) => k + 1);
  }, []);

  // demo trades settle on the same exact expiry tick as the server would use
  const settleDemo = useCallback((tick) => {
    const ticks = feed.current.ticks;
    for (const t of openRef.current) {
      if (!t.demo || t.expirySeq > tick.seq) continue;
      const exit = ticks.find((x) => x.seq === t.expirySeq) || tick;
      const status = exit.p === t.entryPrice ? 'tie'
        : (t.direction === 'up' ? exit.p > t.entryPrice : exit.p < t.entryPrice) ? 'won' : 'lost';
      const winAmount = status === 'won' ? Math.floor(t.amount * t.payout * 100 + 1e-7) / 100 : status === 'tie' ? t.amount : 0;
      onTradeSettled({ ...t, status, exitPrice: exit.p, winAmount });
    }
  }, [onTradeSettled]);

  // socket: join the price room, keep the feed, follow my trades
  useEffect(() => {
    const onState = (s) => {
      const f = feed.current;
      f.ticks = (s.ticks || []).slice(-KEEP_TICKS);
      f.offset = (s.serverNow || Date.now()) - Date.now();
      f.prevP = null;
      f.recvAt = performance.now();
      setCfg({ payout: s.payout, durations: s.durations, tickMs: s.tickMs, minBet: s.minBet, maxBet: s.maxBet });
      setConnected(!!s.running);
      // server open trades replace the live ones; demo trades stay
      setOpen((prev) => [...prev.filter((t) => t.demo), ...(s.open || []).filter((t) => !settledIds.current.has(t.id))]);
    };
    const onTick = (t) => {
      const f = feed.current;
      const last = f.ticks[f.ticks.length - 1];
      if (last && t.seq <= last.seq) return;
      f.prevP = last ? last.p : null;
      f.ticks.push(t);
      if (f.ticks.length > KEEP_TICKS) f.ticks.splice(0, f.ticks.length - KEEP_TICKS);
      f.recvAt = performance.now();
      // keep the clock in step: the newest tick can't be in the future
      const drift = t.t - (Date.now() + f.offset);
      if (drift > 0) f.offset += drift;
      settleDemo(t);
    };
    const onSettled = (d) => { if (d?.trade) onTradeSettled(d.trade); };
    const onBalance = (d) => { if (d?.balance != null) updateBalance(d.balance); };
    const onConnect = () => socketService.emit('options:join');

    const offs = [
      socketService.on('options:state', onState),
      socketService.on('options:tick', onTick),
      socketService.on('options:settled', onSettled),
      socketService.on('balance:update', onBalance),
      socketService.on('connect', onConnect),
    ];
    socketService.emit('options:join');
    return () => {
      offs.forEach((off) => off?.());
      socketService.emit('options:leave');
    };
  }, [updateBalance, settleDemo, onTradeSettled]);

  // countdowns in the open-trade list
  useEffect(() => {
    if (!open.length) return undefined;
    const id = setInterval(() => setClock((c) => c + 1), 200);
    return () => clearInterval(id);
  }, [open.length]);

  // saved trades (history strip) + stats
  useEffect(() => {
    if (!user || isDemo) return undefined;
    let cancelled = false;
    getMyOptionsTrades(30)
      .then((res) => { if (!cancelled) setSaved(res.data.data || []); })
      .catch(() => {});
    getGameStats()
      .then((res) => { if (!cancelled) setStats((res.data.data || []).find((s) => s.game_type === 'options') || null); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [user, isDemo, historyKey]);

  const trade = async (direction) => {
    if (placing) return;
    const stake = parseFloat(amount);
    if (!stake || stake <= 0) { toast.error('Enter a trade amount'); return; }
    if (stake < cfg.minBet) { toast.error(`Minimum trade is ${formatCurrency(cfg.minBet)}`); return; }
    if (stake > cfg.maxBet) { toast.error(`Maximum trade is ${formatCurrency(cfg.maxBet)}`); return; }
    const tick = lastTick();
    if (!tick || !connected) { toast.error('Waiting for the live price'); return; }

    if (demoRef.current) {
      const now = tick.t;
      setOpen((prev) => [...prev, {
        id: `d${Date.now()}${Math.random().toString(36).slice(2, 6)}`,
        demo: true, direction, amount: stake, duration, payout: cfg.payout,
        entrySeq: tick.seq, expirySeq: tick.seq + (duration * 1000) / cfg.tickMs,
        entryPrice: tick.p, entryAt: now, expiryAt: now + duration * 1000, status: 'open',
      }]);
      return;
    }

    setPlacing(true);
    try {
      const res = await placeOptionsTrade({ direction, amount: stake, duration });
      const d = res.data.data;
      if (!settledIds.current.has(d.trade.id)) setOpen((prev) => (prev.some((t) => t.id === d.trade.id) ? prev : [...prev, d.trade]));
      if (d.newBalance != null) updateBalance(d.newBalance);
    } catch (error) {
      toast.error(error.response?.data?.message || 'Could not place the trade');
      checkAuth();
    } finally {
      setPlacing(false);
    }
  };

  const closeResult = useCallback(() => setShowResult(false), []);

  const stake = parseFloat(amount) || 0;
  const potential = Math.floor(stake * cfg.payout * 100 + 1e-7) / 100;
  const last = lastTick();
  const lastP = last?.p;
  const serverNow = Date.now() + feed.current.offset;

  // history pills: this session's settled trades first, then saved ones
  const pills = useMemo(() => {
    const seen = new Set();
    const list = [];
    for (const t of settled) { if (!seen.has(t.id)) { seen.add(t.id); list.push({ id: t.id, dir: t.direction, status: t.status }); } }
    if (!isDemo) {
      for (const t of saved) {
        if (seen.has(t.id) || t.status === 'open' || t.status === 'refunded') continue;
        seen.add(t.id);
        list.push({ id: t.id, dir: t.direction, status: t.status });
      }
    }
    return list.slice(0, 30);
  }, [settled, saved, isDemo]);

  const renderPill = (it, i) => (
    <span
      key={it.id ?? i}
      title={`${it.dir === 'up' ? 'Up' : 'Down'} · ${it.status}`}
      className={`relative shrink-0 ${i === 0 ? 'w-7 h-7' : 'w-6 h-6'} rounded-lg bg-dark-400 flex items-center justify-center ${
        it.status === 'won' ? 'text-emerald-400' : it.status === 'tie' ? 'text-gray-300' : 'text-red-400'
      }`}
    >
      {it.dir === 'up' ? <FiArrowUp className="w-3.5 h-3.5" /> : <FiArrowDown className="w-3.5 h-3.5" />}
    </span>
  );

  const renderHistoryItem = useCallback((bet) => {
    let d = bet.details;
    try { d = typeof d === 'string' ? JSON.parse(d) : d; } catch { d = {}; }
    const up = (d?.direction || bet.result) === 'up';
    return (
      <div key={bet.id} className="flex items-center justify-between px-3 py-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className={`w-7 h-7 shrink-0 rounded-lg flex items-center justify-center ${bet.is_win ? 'bg-emerald-500/20 text-emerald-300' : 'bg-red-500/20 text-red-300'}`}>
            {up ? <FiArrowUp className="w-3.5 h-3.5" /> : <FiArrowDown className="w-3.5 h-3.5" />}
          </div>
          <div className="min-w-0">
            <p className="text-[13px] font-medium text-gray-100 truncate">
              {formatCurrency(parseFloat(bet.bet_amount))} {up ? 'Up' : 'Down'}{d?.duration ? ` · ${d.duration}s` : ''}
            </p>
            <p className="text-[11px] text-gray-400 truncate tabular-nums">
              {d?.entryPrice != null ? `${Number(d.entryPrice).toFixed(2)} → ${Number(d.exitPrice).toFixed(2)}` : new Date(bet.created_at).toLocaleString()}
            </p>
          </div>
        </div>
        <span className={`text-[13px] font-semibold tabular-nums shrink-0 ${bet.is_win ? 'text-emerald-400' : 'text-rose-400'}`}>
          {bet.is_win ? `+${formatCurrency(parseFloat(bet.win_amount))}` : `-${formatCurrency(parseFloat(bet.bet_amount))}`}
        </span>
      </div>
    );
  }, [formatCurrency]);

  const winRate = stats && stats.total_bets ? ((stats.wins / stats.total_bets) * 100).toFixed(1) : '0.0';
  const netProfit = stats ? (parseFloat(stats.total_won) - parseFloat(stats.total_wagered)).toFixed(2) : '0.00';
  const busy = placing;

  const controls = (
    <div className="grid md:grid-cols-2 lg:grid-cols-1 gap-2">
      <BetPanel amount={amount} setAmount={setAmount} balance={user?.balance} busy={busy} />

      <div className={`${deckPanel} space-y-2.5`}>
        <div>
          <div className={deckLabelRow}>
            <p className={`${deckLabel} inline-flex items-center gap-1.5`}><FiClock className="w-3.5 h-3.5" />Duration</p>
            <p className="text-[11px] text-gray-400">Payout <b className="text-gray-100 font-bold tabular-nums">{cfg.payout}x</b></p>
          </div>
          <div className="grid grid-cols-5 gap-1.5">
            {cfg.durations.map((s) => (
              <Chip key={s} active={duration === s} onClick={() => setDuration(s)} aria-label={`${s} seconds`}>{s}s</Chip>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={() => trade('up')} disabled={busy || !connected} aria-label={`Trade Up for ${duration} seconds`}
            className={`h-14 rounded-xl text-base font-extrabold tracking-wide inline-flex items-center justify-center gap-2 ${UP_KEY}`}>
            <FiArrowUp className="w-5 h-5" />Up
          </button>
          <button type="button" onClick={() => trade('down')} disabled={busy || !connected} aria-label={`Trade Down for ${duration} seconds`}
            className={`h-14 rounded-xl text-base font-extrabold tracking-wide inline-flex items-center justify-center gap-2 ${DOWN_KEY}`}>
            <FiArrowDown className="w-5 h-5" />Down
          </button>
        </div>
        <p className="text-center text-[11px] text-gray-400">
          {connected
            ? <>Win <b className="text-emerald-400 tabular-nums">{formatCurrency(potential)}</b> if you're right in {duration}s</>
            : 'Connecting to the live price…'}
        </p>

        {open.length > 0 && (
          <div>
            <p className={`${deckLabel} mb-1.5`}>Open trades · {open.length}</p>
            <div className="space-y-1.5 max-h-48 overflow-y-auto pr-0.5">
              {[...open].sort((a, b) => a.expiryAt - b.expiryAt).map((t) => {
                const up = t.direction === 'up';
                const left = Math.max(0, (t.expiryAt - serverNow) / 1000);
                const frac = Math.min(1, Math.max(0, 1 - left / t.duration));
                const winning = lastP != null && (up ? lastP > t.entryPrice : lastP < t.entryPrice);
                return (
                  <div key={t.id} className="relative overflow-hidden rounded-lg bg-dark-400 border border-white/[0.06] px-2.5 py-1.5">
                    <div className={`absolute left-0 bottom-0 h-0.5 ${up ? 'bg-emerald-400' : 'bg-red-400'}`} style={{ width: `${frac * 100}%` }} />
                    <div className="flex items-center justify-between gap-2 text-[12px]">
                      <span className={`inline-flex items-center gap-1 font-bold ${up ? 'text-emerald-400' : 'text-red-400'}`}>
                        {up ? <FiArrowUp className="w-3.5 h-3.5" /> : <FiArrowDown className="w-3.5 h-3.5" />}
                        <span className="text-gray-100 tabular-nums">{formatCurrency(t.amount)}</span>
                      </span>
                      <span className="text-gray-400 tabular-nums">@ {Number(t.entryPrice).toFixed(2)}</span>
                      <span className={`font-bold tabular-nums ${winning ? 'text-emerald-400' : 'text-red-400'}`}>{left.toFixed(1)}s</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="space-y-3 pb-4">
      <GameTopRow mode={isDemo ? 'DEMO' : 'LIVE'} shell={shell} />

      <GameShell shell={shell} Icon={FiTrendingUp} title="Options Trade" scroll>
        <GameResultOverlay result={result} show={showResult} onClose={closeResult} title="options" />

        <div className="relative">
          <GameHeaderBar
            Icon={FiTrendingUp}
            title="Options Trade"
            muted={muted}
            onToggleMute={toggleMute}
            payouts={[`${cfg.payout}x`]}
            onRules={() => setRulesOpen((o) => !o)}
            balance={user?.balance}
            balanceTo="/wallet"
          />
          {rulesOpen && (
            <div className="absolute right-2 top-full mt-2 z-40 w-72 max-w-[calc(100vw-2rem)] rounded-xl bg-dark-400 border border-white/10 shadow-2xl p-3 text-xs text-gray-300 space-y-1.5">
              <p className="text-white font-bold text-sm">How to play</p>
              <p>1. Set your amount and pick a duration: {cfg.durations.map((s) => `${s}s`).join(', ')}.</p>
              <p>2. Tap <b className="text-emerald-400">Up</b> if you think the price will be higher when the time runs out, or <b className="text-red-400">Down</b> if lower. The trade opens right away at the live price.</p>
              <p>3. Right: you get <b className="text-emerald-400">{cfg.payout}x</b> your amount. Wrong: you lose it. Exactly the same price: your amount is returned.</p>
              <p>4. You can hold several trades at once. The chart shows each entry, its countdown and its expiry.</p>
              <p>5. The price comes from the server and every trade is settled by the server on its exact expiry tick.</p>
              <p className="text-gray-500">DEMO mode (empty balance) is practice play on the same live price.</p>
              <button type="button" onClick={() => setRulesOpen(false)} className="mt-1 text-accent-300 font-semibold">Got it</button>
            </div>
          )}
        </div>

        <SplitLayout
          shell={shell}
          stage={(shrink) => {
            const shrinking = !!shrink?.active;
            const sp = shrinking ? shrink.progress : 0;
            return (
              <div
                data-game-console
                style={sp > 0 ? { borderRadius: Math.round(lerp(16, 14, sp)) } : undefined}
                className={`relative rounded-2xl overflow-hidden border border-white/10 shrink-0 ${shrinking ? 'h-full' : ''}`}
              >
                <div className={`relative bg-dark-600 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] ${shrinking ? 'h-full' : shell.isFullscreen ? FULL_STAGE_H : SPLIT_STAGE_H}`}>
                  <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-1/2 bg-gradient-to-b from-white/[0.04] to-transparent" />
                  <PriceChart
                    feed={feed}
                    trades={open}
                    settled={settled}
                    compact={sp}
                    formatAmount={(n) => formatCurrency(n)}
                  />
                </div>
              </div>
            );
          }}
          controls={controls}
          historyItems={pills}
          renderPill={renderPill}
          historyUnit="trades"
          activity={
            <GameSidebar
              formatCurrency={formatCurrency}
              roundStatus={open.length ? `${open.length} open` : connected ? 'Live' : 'Connecting'}
              roundStatusBusy={open.length > 0}
              myCount={stats?.total_bets ?? 0}
              myCountLabel="trades"
              myStats={stats ? [
                { label: 'Win rate', value: `${winRate}%` },
                { label: 'Net', value: `${parseFloat(netProfit) >= 0 ? '+' : ''}${formatCurrency(netProfit)}`, tone: parseFloat(netProfit) >= 0 ? 'text-emerald-400' : 'text-rose-400' },
              ] : []}
              myContent={<GameHistory gameType="options" title="Recent Trades" refreshKey={historyKey} renderItem={renderHistoryItem} />}
            />
          }
        />
      </GameShell>
    </div>
  );
}

export default OptionsTrade;
