import { memo, useCallback, useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { FiMinus, FiPlus, FiShield, FiX, FiUsers, FiClock } from '../../icons/fi';
import usePageTitle from '../../hooks/usePageTitle';
import useStore from '../../store/useStore';
import { useCurrency } from '../../contexts/CurrencyContext';
import socketService from '../../services/socket';
import { placeCrashBet, cancelCrashBet, crashCashout, getCrashMyBets, getCrashRound } from '../../services/api';
import { timeForMultiplier, crashColor } from '../../utils/crashMath';
import CrashCanvas from '../../components/crash/CrashCanvas';
import GameResultOverlay from '../../components/GameResultOverlay';
import { GiJetFighter } from 'react-icons/gi';
import { GameTopRow, GameShell, GameHeaderBar } from '../../components/gameShell/GameShell';
import GameSidebar from '../../components/gameShell/GameSidebar';
import GameHistoryStrip from '../../components/gameShell/GameHistoryStrip';
import { useGameShell } from '../../components/gameShell/useGameShell';
import { useGameSound } from '../../components/gameShell/useGameSound';
import { useShrinkingStage, shrinkStyle, lerp } from '../../components/gameShell/CollapsingStage';

import { BrandWatermark } from '../../components/BrandLogo';
/**
 * Sky Jet — crash game. The server owns every number (crash point, multiplier
 * curve, cash-out value). This page only:
 *   1. joins the "crash" socket room and receives 3 events per round
 *      (betting / start / crash) plus throttled bet-list snapshots;
 *   2. draws the curve locally from the server's start time + clock offset
 *      (CrashCanvas, one rAF loop, no per-frame React renders);
 *   3. sends bet / cancel / cash-out over REST.
 */

const BETTING_MS = 7000;
const QUICK = [10, 50, 100, 500];

const AUTO_PRESETS = [1.5, 2, 5, 10];

// Stage height in px on phones/tablets; must match the stage's height classes.
const crashStageHeight = (w, vh) => (w < 640 ? 208 : w < 768 ? 256 : Math.min(640, Math.max(288, vh * 0.4)));

/** Compact on/off switch (real checkbox underneath for keyboard + screen readers). */
function Toggle({ checked, onChange, label }) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-3 select-none">
      <span className="text-xs font-medium text-gray-300">{label}</span>
      <input type="checkbox" className="peer sr-only" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span
        aria-hidden="true"
        className={`relative h-5 w-9 shrink-0 rounded-full transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-accent/40 ${checked ? 'bg-accent' : 'bg-white/15'}`}
      >
        <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform ${checked ? 'translate-x-[18px]' : 'translate-x-0.5'}`} />
      </span>
    </label>
  );
}

// memo: re-renders only when this panel's own props change (not on every bets-list snapshot).
const BetPanel = memo(function BetPanel({ slot, engine, phase, bet, limits, bettingSignal, onBet, onCancel, onCashout, formatCurrency }) {
  const [amount, setAmount] = useState(10);
  const [mode, setMode] = useState('manual'); // 'manual' | 'auto'
  const [autoOn, setAutoOn] = useState(true);
  const [autoValue, setAutoValue] = useState('2.00');
  const [autoBet, setAutoBet] = useState(false);
  const [queued, setQueued] = useState(false);
  const [busy, setBusy] = useState(false);
  const liveRef = useRef(null);

  const clampAmount = (v) => Math.min(limits.maxBet, Math.max(limits.minBet, Math.round((Number(v) || 0) * 100) / 100));
  const autoTarget = mode === 'auto' && autoOn ? parseFloat(autoValue) || null : null;

  const submitBet = useCallback(async () => {
    setBusy(true);
    try {
      await onBet(slot, clampAmount(amount), autoTarget);
    } finally {
      setBusy(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slot, amount, autoTarget, onBet]);

  // New betting window: place a queued bet, or the repeat bet in auto mode.
  useEffect(() => {
    if (!bettingSignal) return;
    if (queued || (mode === 'auto' && autoBet)) {
      setQueued(false);
      submitBet();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bettingSignal]);

  // Live cash-out amount, written straight to the DOM by the canvas frame loop.
  const active = bet && bet.status === 'active' && phase === 'running';
  useEffect(() => {
    if (!active) return undefined;
    const set = engine.current.onFrame;
    const fn = (m) => {
      if (liveRef.current) liveRef.current.textContent = formatCurrency(Math.floor(bet.amount * m * 100) / 100);
    };
    set.add(fn);
    return () => set.delete(fn);
  }, [active, bet, engine, formatCurrency]);

  let button;
  if (bet && bet.status === 'active' && phase === 'betting') {
    button = (
      <button disabled={busy} onClick={async () => { setBusy(true); try { await onCancel(slot, bet.id); } finally { setBusy(false); } }}
        className="flex h-full min-h-[52px] w-full flex-col items-center justify-center rounded-2xl bg-red-500 font-bold text-white transition hover:brightness-110 disabled:opacity-60">
        <span className="text-base leading-tight">Cancel</span>
        <span className="text-xs font-medium opacity-80">Waiting for takeoff</span>
      </button>
    );
  } else if (bet && bet.status === 'active' && phase === 'running') {
    button = (
      <button disabled={busy} onClick={async () => { setBusy(true); try { await onCashout(slot, bet.id); } finally { setBusy(false); } }}
        className="flex h-full min-h-[52px] w-full flex-col items-center justify-center rounded-2xl bg-amber-400 font-bold text-dark-900 transition hover:brightness-105 disabled:opacity-70">
        <span className="text-base leading-tight">Cash out</span>
        <span ref={liveRef} className="text-sm tabular-nums">{formatCurrency(bet.amount)}</span>
      </button>
    );
  } else if (bet && bet.status === 'cashed') {
    button = (
      <div className="flex h-full min-h-[52px] w-full flex-col items-center justify-center rounded-2xl border border-accent/40 bg-accent/10 font-bold text-accent">
        <span className="text-sm">Cashed out {bet.multiplier?.toFixed(2)}x</span>
        <span className="text-base tabular-nums">+{formatCurrency(bet.winAmount)}</span>
      </div>
    );
  } else if (queued) {
    button = (
      <button onClick={() => setQueued(false)}
        className="flex h-full min-h-[52px] w-full flex-col items-center justify-center rounded-2xl bg-dark-400 font-bold text-white hover:bg-white/10">
        <span className="text-sm">Waiting for next round</span>
        <span className="text-xs font-medium text-gray-400">Tap to cancel</span>
      </button>
    );
  } else {
    const canNow = phase === 'betting';
    button = (
      <button disabled={busy} onClick={() => (canNow ? submitBet() : setQueued(true))}
        className="flex h-full min-h-[52px] w-full flex-col items-center justify-center rounded-2xl bg-accent font-bold text-dark-900 transition hover:brightness-110 disabled:opacity-60">
        <span className="text-base leading-tight">Bet</span>
        <span className="text-sm tabular-nums">{formatCurrency(clampAmount(amount))}</span>
        {!canNow && <span className="text-[11px] font-medium opacity-70">next round</span>}
      </button>
    );
  }

  const locked = !!bet && bet.status === 'active';

  return (
    <div className="rounded-3xl border border-white/[0.06] bg-dark-600/70 p-2.5 sm:p-3">
      <div className="mx-auto mb-2 grid w-36 grid-cols-2 gap-1 rounded-xl bg-dark-800 p-0.5">
        {['manual', 'auto'].map((m) => (
          <button key={m} type="button" onClick={() => setMode(m)} disabled={locked}
            className={`h-6 rounded-lg text-[11px] font-semibold capitalize transition-colors ${mode === m ? 'bg-dark-400 text-white' : 'text-gray-500 hover:text-gray-300'}`}>
            {m === 'manual' ? 'Bet' : 'Auto'}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)] gap-2">
        <div className={locked ? 'pointer-events-none opacity-50' : ''}>
          <div className="flex h-9 items-center rounded-xl bg-dark-800 px-0.5">
            <button type="button" aria-label="Decrease" onClick={() => setAmount((a) => clampAmount(a - 10))}
              className="flex h-7 w-7 items-center justify-center rounded-lg text-gray-300 hover:bg-white/10"><FiMinus className="h-4 w-4" /></button>
            <input type="number" inputMode="decimal" min="0" value={amount} placeholder="0" aria-label="Bet amount"
              onChange={(e) => setAmount(e.target.value)} onBlur={() => setAmount(clampAmount(amount))}
              className="w-full min-w-0 bg-transparent text-center text-sm font-bold text-white outline-none tabular-nums" />
            <button type="button" aria-label="Increase" onClick={() => setAmount((a) => clampAmount(Number(a) + 10))}
              className="flex h-7 w-7 items-center justify-center rounded-lg text-gray-300 hover:bg-white/10"><FiPlus className="h-4 w-4" /></button>
          </div>
          <div className="mt-1.5 grid grid-cols-2 gap-1">
            {QUICK.map((q) => (
              <button key={q} type="button" onClick={() => setAmount(clampAmount(q))}
                className="h-6 rounded-lg bg-dark-800 text-[11px] font-semibold text-gray-300 hover:bg-white/10 hover:text-white">{q}</button>
            ))}
          </div>
        </div>
        <div>{button}</div>
      </div>

      {mode === 'auto' && (
        <div className={`mt-2 space-y-2 rounded-2xl bg-dark-800/70 p-2.5 ${locked ? 'pointer-events-none opacity-50' : ''}`}>
          <Toggle label="Auto bet every round" checked={autoBet} onChange={setAutoBet} />
          <div className="h-px bg-white/[0.06]" />
          <Toggle label="Auto cash out" checked={autoOn} onChange={setAutoOn} />
          <div className={`flex items-center gap-2 transition-opacity ${autoOn ? '' : 'pointer-events-none opacity-40'}`}>
            {/* Target multiplier stepper */}
            <div className="flex h-8 flex-1 items-center rounded-xl border border-white/10 bg-dark-600 px-0.5 focus-within:border-accent/60 focus-within:ring-2 focus-within:ring-accent/20">
              <button type="button" aria-label="Lower target" disabled={!autoOn}
                onClick={() => setAutoValue((v) => ((v) => Math.min(limits.maxMultiplier, Math.max(limits.minAuto, Math.round(v * 100) / 100)))((parseFloat(v) || 2) - 0.1).toFixed(2))}
                className="flex h-7 w-7 items-center justify-center rounded-lg text-gray-300 hover:bg-white/10"><FiMinus className="h-3.5 w-3.5" /></button>
              <input type="number" step="0.01" min={limits.minAuto} max={limits.maxMultiplier} value={autoValue} disabled={!autoOn}
                onChange={(e) => setAutoValue(e.target.value)}
                onBlur={() => setAutoValue(((v) => Math.min(limits.maxMultiplier, Math.max(limits.minAuto, Math.round(v * 100) / 100)))(parseFloat(autoValue) || 2).toFixed(2))}
                aria-label="Auto cash-out multiplier"
                className="w-full min-w-0 bg-transparent text-center text-sm font-bold text-white outline-none tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none" />
              <span className="pr-1 text-xs font-bold text-gray-400">x</span>
              <button type="button" aria-label="Raise target" disabled={!autoOn}
                onClick={() => setAutoValue((v) => ((v) => Math.min(limits.maxMultiplier, Math.max(limits.minAuto, Math.round(v * 100) / 100)))((parseFloat(v) || 2) + 0.1).toFixed(2))}
                className="flex h-7 w-7 items-center justify-center rounded-lg text-gray-300 hover:bg-white/10"><FiPlus className="h-3.5 w-3.5" /></button>
            </div>
            {/* Quick targets */}
            <div className="flex gap-1">
              {AUTO_PRESETS.map((v) => {
                const on = parseFloat(autoValue) === v;
                return (
                  <button key={v} type="button" disabled={!autoOn} onClick={() => setAutoValue(v.toFixed(2))}
                    className={`h-8 rounded-lg px-2 text-[11px] font-bold tabular-nums transition-colors ${on ? 'bg-accent text-dark-900' : 'bg-dark-600 text-gray-300 hover:bg-white/10 hover:text-white'}`}>
                    {v}x
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
});

function FairnessModal({ roundId, currentHash, onClose }) {
  const [data, setData] = useState(null);
  useEffect(() => {
    if (!roundId) return;
    getCrashRound(roundId).then((r) => setData(r.data.data)).catch(() => toast.error('Could not load round'));
  }, [roundId]);
  return (
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/70 sm:items-center sm:p-4" onClick={onClose}>
      <div className="w-full max-w-md rounded-t-3xl border border-white/10 bg-dark-600 p-5 sm:rounded-3xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 rounded-2xl bg-dark-800 p-3 text-xs leading-relaxed text-gray-300">
          <p className="mb-1 font-semibold text-white">How to play</p>
          <p>1. Place a bet while the round is betting (one or both panels).</p>
          <p>2. The jet takes off and the multiplier climbs. Cash out before it flies away to win bet × multiplier.</p>
          <p>3. Auto: set an auto cash-out target, or auto bet every round.</p>
        </div>
        <div className="mb-4 flex items-center justify-between">
          <h2 className="flex items-center gap-2 text-lg font-bold text-white"><FiShield className="h-5 w-5 text-accent" /> Provably fair</h2>
          <button onClick={onClose} aria-label="Close" className="rounded-xl p-2 text-gray-400 hover:bg-white/5 hover:text-white"><FiX className="h-5 w-5" /></button>
        </div>
        {roundId && (
          <div className="space-y-2 text-xs">
            <p className="text-gray-400">Round <span className="font-mono font-semibold text-white">{data ? (data.periodId || roundId) : roundId}</span></p>
            {!data ? <p className="text-gray-500">Loading…</p> : (
              <>
                <Row label="Crash point" value={data.crashPoint != null ? `${data.crashPoint.toFixed(2)}x` : '—'} />
                <Row label="Seed hash (published before betting)" value={data.seedHash} mono />
                <Row label="Server seed (revealed after crash)" value={data.serverSeed || '—'} mono />
              </>
            )}
          </div>
        )}
        <div className="mt-4 rounded-2xl bg-dark-800 p-3 text-xs leading-relaxed text-gray-400">
          <p className="mb-1 font-semibold text-gray-200">How to verify</p>
          <p>1. SHA-256(server seed) must equal the seed hash shown before the round.</p>
          <p>2. h = HMAC-SHA256(key: server seed, message: "round:&lt;round id&gt;", the round id as shown above, e.g. "round:20261205120001"); X = first 13 hex digits of h ÷ 2^52.</p>
          <p>3. Crash point = floor(97 ÷ (1 − X)) ÷ 100, minimum 1.00x, maximum 1000x.</p>
        </div>
        {currentHash && (
          <p className="mt-3 break-all text-[11px] text-gray-500">Current round hash: <span className="font-mono text-gray-400">{currentHash}</span></p>
        )}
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

export default function Crash() {
  usePageTitle('Sky Jet');
  const { user, isAuthenticated, updateBalance, openAuth } = useStore();
  // Shared page shell (see CLAUDE.md "Game Page Structure")
  const shell = useGameShell({ slug: 'crash', title: 'Sky Jet', shareText: 'Cash out before the jet flies away on Sky Jet!' });
  // sound: one click on every control in the game container (ZzFX), with a mute toggle
  const { muted, toggleMute } = useGameSound({ storageKey: 'skyjet_muted', containerRef: shell.shellRef });
  const stageRef = useRef(null); // shrinks + sticks on phones/tablets while scrolling
  const shrink = useShrinkingStage(stageRef, crashStageHeight, !shell.isFullscreen);
  const { formatCurrency } = useCurrency();

  // Mutable round data read by the canvas loop (no re-render per frame).
  const engine = useRef({ phase: 'idle', offset: 0, rate: 0.00006, bettingMs: BETTING_MS, onFrame: new Set() });

  const [phase, setPhase] = useState('idle');
  const [roundId, setRoundId] = useState(null);
  const [periodId, setPeriodId] = useState(null); // the round id players see
  const [seedHash, setSeedHash] = useState('');
  const [history, setHistory] = useState([]);
  const [board, setBoard] = useState({ bets: [], count: 0, totalWager: 0, totalWin: 0 });
  const [myBets, setMyBets] = useState({}); // slot → bet
  const [limits, setLimits] = useState({ minBet: 1, maxBet: 10000, minAuto: 1.01, maxMultiplier: 1000 });
  const [bettingSignal, setBettingSignal] = useState(0);
  const [mine, setMine] = useState([]);
  const [fairRound, setFairRound] = useState(null);
  const myBetsRef = useRef(myBets);
  myBetsRef.current = myBets;

  // Win / loss shown inside the flight view (GameResultOverlay, contained mode).
  const [roundResult, setRoundResult] = useState(null);
  const shownWinsRef = useRef(new Set());
  const showWin = useCallback((bet) => {
    if (!bet || shownWinsRef.current.has(bet.id)) return;
    shownWinsRef.current.add(bet.id);
    setRoundResult({
      isWin: true,
      winAmount: bet.winAmount,
      betAmount: bet.amount,
      multiplier: Number(bet.multiplier).toFixed(2),
    });
  }, []);

  const syncClock = (serverNow) => {
    if (serverNow) engine.current.offset = serverNow - Date.now();
  };

  // ── socket wiring: join the room, 3 events per round + throttled snapshots ──
  useEffect(() => {
    const e = engine.current;

    const onState = (s) => {
      syncClock(s.serverNow);
      setHistory(s.history || []);
      setBoard(s.bets || { bets: [] });
      if (s.limits) setLimits(s.limits);
      const r = s.round;
      if (r) {
        e.rate = r.rate || e.rate;
        e.bettingEndsAt = r.bettingEndsAt;
        e.startedAt = r.startedAt;
        e.crashPoint = r.crashPoint;
        e.crashElapsed = r.crashPoint ? timeForMultiplier(r.crashPoint, e.rate) : 0;
        e.phase = r.status === 'cancelled' ? 'idle' : r.status;
        setPhase(e.phase);
        setRoundId(r.roundId);
        setPeriodId(r.periodId || null);
        setSeedHash(r.seedHash);
      }
      const bySlot = {};
      for (const b of s.myBets || []) bySlot[b.slot] = b;
      setMyBets(bySlot);
    };
    const onBetting = (d) => {
      syncClock(d.serverNow);
      Object.assign(e, { phase: 'betting', bettingEndsAt: d.bettingEndsAt, startedAt: null, crashPoint: null });
      setPhase('betting');
      setRoundId(d.roundId);
      setPeriodId(d.periodId || null);
      setSeedHash(d.seedHash);
      setMyBets({});
      setBettingSignal((n) => n + 1);
    };
    const onStart = (d) => {
      syncClock(d.serverNow);
      Object.assign(e, { phase: 'running', startedAt: d.startedAt, rate: d.rate || e.rate });
      setPhase('running');
    };
    const onCrash = (d) => {
      syncClock(d.serverNow);
      const lost = Object.values(myBetsRef.current).filter((b) => b.status === 'active');
      if (lost.length) {
        setRoundResult({
          isWin: false,
          betAmount: lost.reduce((s, b) => s + b.amount, 0),
          result: `Flew away at ${Number(d.crashPoint).toFixed(2)}x`,
        });
      }
      Object.assign(e, { phase: 'crashed', crashPoint: d.crashPoint, crashElapsed: timeForMultiplier(d.crashPoint, e.rate) });
      setPhase('crashed');
      setHistory((h) => [{ roundId: d.roundId, periodId: d.periodId, crashPoint: d.crashPoint }, ...h].slice(0, 30));
      setMyBets((prev) => {
        const next = { ...prev };
        for (const k of Object.keys(next)) if (next[k].status === 'active') next[k] = { ...next[k], status: 'lost' };
        return next;
      });
    };
    // Throttled bet-list snapshot. Also used to learn the outcome of the
    // player's own bets (e.g. auto cash-outs) without any extra request.
    const onBets = (snap) => {
      setBoard(snap);
      const ids = new Map((snap.bets || []).map((b) => [b.id, b]));
      for (const mb of Object.values(myBetsRef.current)) {
        const pub = ids.get(mb.id);
        if (pub && pub.status === 'cashed' && mb.status !== 'cashed') {
          showWin({ ...mb, multiplier: pub.multiplier, winAmount: pub.win });
        }
      }
      setMyBets((prev) => {
        let changed = false;
        const next = { ...prev };
        for (const k of Object.keys(next)) {
          const pub = ids.get(next[k].id);
          if (pub && pub.status === 'cashed' && next[k].status !== 'cashed') {
            next[k] = { ...next[k], status: 'cashed', multiplier: pub.multiplier, winAmount: pub.win };
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    };
    const onCashed = (d) => {
      const mb = Object.values(myBetsRef.current).find((b) => b.id === d.betId);
      if (mb) showWin({ ...mb, multiplier: d.multiplier, winAmount: d.winAmount });
      setMyBets((prev) => (prev[d.slot] && prev[d.slot].id === d.betId
        ? { ...prev, [d.slot]: { ...prev[d.slot], status: 'cashed', multiplier: d.multiplier, winAmount: d.winAmount } }
        : prev));
    };
    // Use the balance the server pushes — no extra /auth/me request.
    const onBalance = (d) => { if (d?.balance != null) updateBalance(d.balance); };
    // Rooms are lost on reconnect: rejoin (the server replies with a fresh snapshot).
    const onConnect = () => socketService.emit('crash:join');

    const offs = [
      socketService.on('crash:state', onState),
      socketService.on('crash:betting', onBetting),
      socketService.on('crash:start', onStart),
      socketService.on('crash:crash', onCrash),
      socketService.on('crash:bets', onBets),
      socketService.on('crash:cashed', onCashed),
      socketService.on('balance:update', onBalance),
      socketService.on('connect', onConnect),
    ];
    socketService.emit('crash:join');

    return () => {
      offs.forEach((off) => off?.());
      socketService.emit('crash:leave');
      e.onFrame.clear();
    };
  }, [updateBalance, showWin]);

  // "My" tab (sidebar): load once, then refresh after each crash.
  useEffect(() => {
    if (!isAuthenticated) return;
    if (phase !== 'crashed' && mine.length) return;
    getCrashMyBets(30).then((r) => setMine(r.data.data || [])).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, isAuthenticated]);

  // ── player actions (REST; the server validates everything) ──
  const onBet = useCallback(async (slot, amount, autoCashout) => {
    if (!isAuthenticated) { openAuth('login'); return; }
    try {
      const res = await placeCrashBet({ amount, autoCashout, slot });
      const { bet, newBalance } = res.data.data;
      setMyBets((prev) => ({ ...prev, [slot]: bet }));
      if (newBalance != null) updateBalance(newBalance);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Bet failed');
    }
  }, [isAuthenticated, openAuth, updateBalance]);

  const onCancel = useCallback(async (slot, betId) => {
    try {
      const res = await cancelCrashBet(betId);
      setMyBets((prev) => { const n = { ...prev }; delete n[slot]; return n; });
      if (res.data.data?.newBalance != null) updateBalance(res.data.data.newBalance);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not cancel');
    }
  }, [updateBalance]);

  const onCashout = useCallback(async (slot, betId) => {
    try {
      const res = await crashCashout(betId);
      const { bet, newBalance } = res.data.data;
      setMyBets((prev) => ({ ...prev, [slot]: bet }));
      if (newBalance != null) updateBalance(newBalance);
      showWin(bet);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Cash-out failed');
    }
  }, [showWin, updateBalance]);

  const panelProps = { engine, phase, limits, bettingSignal, onBet, onCancel, onCashout, formatCurrency };
  const won = board.bets.filter((b) => b.status === 'cashed').length;

  // ── shell values ──
  const phaseText = phase === 'betting' ? 'Betting' : phase === 'running' ? 'In flight' : phase === 'crashed' ? 'Flew away' : 'Waiting';
  // phones/tablets: shrinking sticky stage (sp 0 = full, 1 = compact strip)
  const sp = shrink.active ? shrink.progress : 0;
  const stageRadius = sp > 0 ? { borderRadius: Math.round(lerp(24, 14, sp)) } : undefined;
  const openRules = () => setFairRound(history[0]?.roundId || 'current');

  // sidebar lists (Player | Bet | X | Win)
  const cols = 'grid grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_3.5rem_minmax(0,1fr)] items-center gap-2';
  const headings = (left) => (
    <div className={`${cols} px-3 text-[11px] font-semibold uppercase tracking-wider text-gray-400`}>
      <span>{left}</span><span className="text-right">Bet</span><span className="text-right">X</span><span className="text-right">Win</span>
    </div>
  );
  const rowCls = (status) => `${cols} rounded-lg px-3 py-2 text-[13px] border ${
    status === 'cashed' ? 'bg-accent/10 border-accent/20' : status === 'lost' ? 'bg-dark-400 border-white/[0.06] opacity-50' : 'bg-dark-400 border-white/[0.06]'
  }`;
  const betRow = (b) => (
    <div key={b.id} className={rowCls(b.status)}>
      <span className="truncate font-medium text-gray-100">{b.name}</span>
      <span className="text-right tabular-nums text-gray-200">{formatCurrency(b.amount)}</span>
      <span className={`text-right font-semibold tabular-nums ${b.multiplier ? crashColor(b.multiplier) : 'text-gray-500'}`}>{b.multiplier ? `${b.multiplier.toFixed(2)}x` : '—'}</span>
      <span className="text-right font-semibold tabular-nums text-white">{b.win ? formatCurrency(b.win) : ''}</span>
    </div>
  );
  const emptyRow = (text) => <p className="relative isolate py-10 text-center text-[13px] font-medium text-gray-400"><BrandWatermark />{text}</p>;
  const topBets = board.bets.filter((b) => b.status === 'cashed').sort((a, b) => (b.win || 0) - (a.win || 0)).slice(0, 10);

  const settled = mine.filter((b) => b.status !== 'refunded');
  const myWins = settled.filter((b) => b.status === 'cashed').length;
  const myNet = settled.reduce((s, b) => s + (b.status === 'cashed' ? Number(b.winAmount || 0) : 0) - Number(b.amount || 0), 0);
  const myList = !isAuthenticated ? emptyRow('Sign in to see your history') : mine.length === 0 ? emptyRow('No finished bets yet') : (
    <div className="space-y-1.5">
      {headings('Round')}
      {mine.map((b) => (
        <div key={b.id} className={rowCls(b.status === 'cashed' ? 'cashed' : 'open')}>
          <button type="button" onClick={() => setFairRound(b.roundId)} className="flex items-center gap-1 truncate text-left font-medium text-gray-100 hover:text-white">
            <FiClock className="h-3 w-3 shrink-0 text-gray-400" />{b.periodId || `#${b.roundId}`}
          </button>
          <span className="text-right tabular-nums text-gray-200">{formatCurrency(b.amount)}</span>
          <span className={`text-right font-semibold tabular-nums ${b.status === 'cashed' ? crashColor(b.multiplier) : 'text-rose-400'}`}>
            {b.status === 'cashed' ? `${b.multiplier.toFixed(2)}x` : b.status === 'refunded' ? '↺' : `${b.crashPoint.toFixed(2)}x`}
          </span>
          <span className="text-right font-semibold tabular-nums text-white">{b.status === 'cashed' ? formatCurrency(b.winAmount) : b.status === 'refunded' ? 'Refund' : '—'}</span>
        </div>
      ))}
    </div>
  );

  return (
    <div className="space-y-3 pb-4">
      <GameTopRow mode="LIVE" shell={shell} />

      <GameShell shell={shell} Icon={GiJetFighter} title="Sky Jet">
        <GameHeaderBar
          Icon={GiJetFighter}
          title="Sky Jet"
          muted={muted}
          onToggleMute={toggleMute}
          onRules={openRules}
          balance={user?.balance}
          balanceTo="/wallet"
        />

        <div className="grid grid-cols-1 md:grid-cols-[minmax(230px,28%)_1fr] gap-2 items-start md:items-stretch lg:flex-1 lg:min-h-0 lg:grid-rows-[minmax(0,1fr)]">
          {/* sidebar cell stretches to the main column; the sidebar fills it */}
          <div className="order-2 md:order-1 md:relative">
            <GameSidebar
              fill
              formatCurrency={formatCurrency}
              roundStatus={phaseText}
              roundStatusBusy={phase !== 'betting'}
              board={{
                all: board.bets.length === 0 ? emptyRow('No bets this round yet') : board.bets.map(betRow),
                top: topBets.length === 0 ? emptyRow('No cash-outs yet this round') : topBets.map(betRow),
                allCount: board.count,
                topCount: topBets.length,
                countLabel: `players · ${won} cashed out`,
                headings: headings('Player'),
              }}
              myCount={mine.length}
              myCountLabel="finished bets"
              myStats={settled.length ? [
                { label: 'Win rate', value: `${((myWins / settled.length) * 100).toFixed(0)}%` },
                { label: 'Net', value: `${myNet >= 0 ? '+' : '-'}${formatCurrency(Math.abs(myNet))}`, tone: myNet >= 0 ? 'text-emerald-400' : 'text-rose-400' },
              ] : []}
              myContent={myList}
            />
          </div>

          <div className="order-1 md:order-2 space-y-2 min-w-0 lg:flex lg:flex-col lg:min-h-0 lg:overflow-y-auto scrollbar-hide">
            {/* History strip: recent crash points (tap one to verify that round) */}
            <GameHistoryStrip
              items={history}
              renderPill={(h) => (
                <button
                  key={h.roundId}
                  type="button"
                  onClick={() => setFairRound(h.roundId)}
                  title={`Round ${h.periodId || `#${h.roundId}`} — verify`}
                  className={`shrink-0 rounded-full bg-dark-400 px-2.5 py-0.5 text-xs font-bold tabular-nums hover:bg-white/10 ${crashColor(h.crashPoint)}`}
                >
                  {h.crashPoint.toFixed(2)}x
                </button>
              )}
            />

            {/* Stage: the flight view (shrinks + sticks on phones/tablets) */}
            <div
              ref={stageRef}
              data-game-console
              style={{ ...shrinkStyle(shrink), ...stageRadius }}
              className={`relative overflow-hidden rounded-3xl border border-white/[0.06] bg-dark-800 shrink-0 ${shrink.active ? '' : 'h-52 sm:h-64 md:h-[clamp(18rem,40dvh,40rem)]'} lg:h-auto lg:flex-1 lg:min-h-[13rem]`}
            >
              <CrashCanvas engine={engine} overlayScale={lerp(1, 0.42, sp)} />
              <div className="absolute bottom-3 right-3 flex items-center gap-1.5 rounded-full bg-black/40 px-2.5 py-1 text-xs font-semibold text-gray-200" style={sp > 0 ? { bottom: Math.round(lerp(12, 24, sp)) } : undefined}>
                <FiUsers className="h-3.5 w-3.5" /> {board.count}
              </div>
              {roundId && sp < 0.6 && (
                <div className="absolute left-3 top-3 rounded-full bg-black/40 px-2.5 py-1 text-[11px] text-gray-400" style={{ opacity: 1 - sp / 0.6 }}>
                  Round {periodId || `#${roundId}`}
                </div>
              )}
            </div>

            {/* Control deck: the two bet panels (design unchanged) */}
            <div className="grid gap-2 md:grid-cols-2">
              <BetPanel slot={0} bet={myBets[0]} {...panelProps} />
              <BetPanel slot={1} bet={myBets[1]} {...panelProps} />
            </div>
          </div>
        </div>

        {/* Win/loss popup: anchors to the stage (data-game-console) */}
        <GameResultOverlay
          result={roundResult}
          show={!!roundResult}
          onClose={() => setRoundResult(null)}
          title="Sky Jet"
          autoCloseMs={2500}
        />

        {/* Rules + provably fair (inside the container so it shows in full screen) */}
        {fairRound && (
          <FairnessModal
            roundId={fairRound === 'current' ? null : fairRound}
            currentHash={seedHash}
            onClose={() => setFairRound(null)}
          />
        )}
      </GameShell>

      <p className="flex items-center justify-center gap-1.5 text-[11px] text-gray-500">
        <FiShield className="h-3.5 w-3.5 text-accent" /> Provably fair · every round verifiable
      </p>
    </div>
  );
}
