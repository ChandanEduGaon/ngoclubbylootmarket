import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import socketService from '../services/socket';
import { liveTableApi } from '../services/api';
import { isDemoMode } from '../utils/demoGame';

/**
 * Client side of a Live Casino table (roulette, Big Six…), run by the server's live-table engine
 * (server/src/services/liveTableService.js). Shared by every live table page:
 *   1. joins the "<key>" socket room (betting / spin / settled / cancelled events + table snapshots)
 *      and keeps the round, history and board in step with the server clock;
 *   2. sends chips over REST: taps show at once and go out in small batches (one request per burst
 *      of taps, flushed early just before the lock); the server's answer is the player's layout;
 *   3. per-tap Undo, Clear, Rebet and 2×;
 *   4. DEMO (logged out / empty balance): practice chips on the same live round, settled in the
 *      page against the server's result with the same payouts (evaluateBets). No money moves.
 *
 * The page owns the stage (it gets `spin`, `phase`, `rested`) and the betting layout (it calls
 * addChips({ key: amount })).
 */

export const FLUSH_MS = 220; // wait this long after a tap before sending the batch
export const CLIENT_LOCK_MS = 400; // the table locks this long before the server does (network margin)
const LOCK_FLUSH_MS = 900; // send immediately when betting closes in less than this

const totalOf = (bets) => Math.round(Object.values(bets).reduce((s, v) => s + v, 0) * 100) / 100;
export const addBets = (a, b) => {
  const out = { ...a };
  for (const [k, v] of Object.entries(b)) out[k] = Math.round(((out[k] || 0) + v) * 100) / 100;
  return out;
};
const sumActions = (actions) => actions.reduce((acc, a) => addBets(acc, a), {});

const resultPopup = (totalBet, totalReturn) => (totalReturn > totalBet
  ? { isWin: true, winAmount: totalReturn, betAmount: totalBet, multiplier: totalReturn / totalBet }
  : { isWin: false, betAmount: totalBet - totalReturn });

export default function useLiveTable({ key, evaluateBets, defaultLimits, user, isAuthenticated, updateBalance, formatCurrency }) {
  const api = useMemo(() => liveTableApi(key), [key]);

  // ── server round state ──
  const [ready, setReady] = useState(false);
  // { roundId, periodId, status, bettingEndsAt, spinStartedAt, settleAt, result, animSeed, prevResult, seedHash }
  const [round, setRound] = useState(null);
  const [history, setHistory] = useState([]);
  const [board, setBoard] = useState({ players: [], count: 0, totalWager: 0 });
  const [limits, setLimits] = useState(defaultLimits);
  const offsetRef = useRef(0); // serverNow − Date.now()
  const roundRef = useRef(null);
  roundRef.current = round;

  // ── my chips ──
  const [confirmed, setConfirmed] = useState({}); // server's layout for this round
  const [inflight, setInflight] = useState({}); // batch being sent
  const [pendingActions, setPendingActions] = useState([]); // taps not sent yet: [{ key: amount }]
  const [demoActions, setDemoActions] = useState([]); // demo: every tap this round
  const [sentActions, setSentActions] = useState([]); // confirmed taps this round, for per-tap Undo
  const [busy, setBusy] = useState(false); // undo / clear request
  const [lastRound, setLastRound] = useState({}); // for Rebet
  const s = useRef({});
  s.current = { confirmed, inflight, pendingActions, demoActions, sentActions, busy };
  const flushTimer = useRef(null);
  const sendingRef = useRef(false);

  // ── result ──
  const [restedId, setRestedId] = useState(null); // round whose animation has come to rest
  const [roundResult, setRoundResult] = useState(null); // win / loss popup
  const [mine, setMine] = useState([]);
  const [now, setNow] = useState(Date.now());

  // DEMO = logged out or empty balance, but a player who has live chips on this round stays live
  // (staking the whole balance must not flip the page to practice mode mid-round).
  const hasLiveChips = Object.keys(confirmed).length > 0 || Object.keys(inflight).length > 0 || pendingActions.length > 0;
  const isDemo = isDemoMode(user) && !hasLiveChips;
  const demoRef = useRef(isDemo);
  demoRef.current = isDemo;
  const pending = useMemo(() => sumActions(pendingActions), [pendingActions]);
  const demoBets = useMemo(() => sumActions(demoActions), [demoActions]);
  const shownBets = useMemo(
    () => (isDemo ? demoBets : addBets(addBets(confirmed, inflight), pending)),
    [isDemo, demoBets, confirmed, inflight, pending],
  );
  const myTotal = totalOf(shownBets);

  const phase = round?.status === 'spinning' ? 'spinning' : round?.status === 'settled' ? 'settled' : round && round.status !== 'cancelled' ? 'betting' : 'idle';
  const serverNow = now + offsetRef.current;
  const leftMs = round && phase === 'betting' ? Math.max(0, round.bettingEndsAt - serverNow) : 0;
  const locked = phase !== 'betting' || leftMs <= CLIENT_LOCK_MS;
  const rested = !!round && restedId === round.roundId;

  // countdown clock (4 ticks/s is enough for a seconds display)
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, []);

  const resetRoundChips = useCallback(() => {
    clearTimeout(flushTimer.current);
    setConfirmed({});
    setInflight({});
    setPendingActions([]);
    setDemoActions([]);
    setSentActions([]);
  }, []);

  const evalRef = useRef(evaluateBets);
  evalRef.current = evaluateBets;

  // ── socket wiring ──
  useEffect(() => {
    const ev = (name) => `${key}:${name}`;
    const sync = (serverNowMs) => { if (serverNowMs) offsetRef.current = serverNowMs - Date.now(); };

    const onState = (st) => {
      sync(st.serverNow);
      setHistory(st.history || []);
      setBoard(st.board || { players: [] });
      if (st.limits) setLimits(st.limits);
      const r = st.round;
      if (r) {
        setRound(r);
        if (r.status === 'settled') setRestedId(r.roundId);
      }
      if (st.mine && (!r || st.mine.roundId === r.roundId)) setConfirmed(st.mine.bets || {});
      setReady(true);
    };
    const onBetting = (d) => {
      sync(d.serverNow);
      setRound((prev) => ({
        roundId: d.roundId, periodId: d.periodId, status: 'betting', seedHash: d.seedHash, bettingEndsAt: d.bettingEndsAt,
        spinStartedAt: null, settleAt: null, result: null, animSeed: null,
        // where the wheel rests now: the previous round's result
        prevResult: prev?.result ?? prev?.prevResult ?? null,
      }));
      resetRoundChips();
    };
    const onSpin = (d) => {
      sync(d.serverNow);
      const st = s.current;
      // remember this round's layout for Rebet; chips not yet confirmed missed the lock
      const placed = demoRef.current ? sumActions(st.demoActions) : st.confirmed;
      if (Object.keys(placed).length) setLastRound(placed);
      if (!demoRef.current && (st.pendingActions.length || Object.keys(st.inflight).length) && !sendingRef.current) {
        toast.error('Some chips missed the close of betting');
        setPendingActions([]);
      }
      setRound((prev) => ({
        ...(prev || {}), roundId: d.roundId, periodId: d.periodId ?? prev?.periodId, status: 'spinning', result: d.result, animSeed: d.animSeed,
        prevResult: d.prevResult ?? null, spinStartedAt: d.spinStartedAt, settleAt: d.settleAt,
      }));
    };
    const onSettled = (d) => {
      sync(d.serverNow);
      setRound((prev) => (prev && prev.roundId === d.roundId ? { ...prev, status: 'settled', result: d.result } : prev));
      setRestedId(d.roundId); // in case the tab was hidden and the animation did not finish
      setHistory((h) => (h[0]?.roundId === d.roundId ? h : [{ roundId: d.roundId, periodId: d.periodId, result: d.result }, ...h].slice(0, 40)));
      // demo chips settle here against the server's result, with the same payouts
      if (demoRef.current) {
        const bets = sumActions(s.current.demoActions);
        if (Object.keys(bets).length) {
          const out = evalRef.current(bets, d.result);
          setRoundResult(resultPopup(out.totalBet, out.totalReturn));
        }
      }
    };
    const onCancelled = (d) => {
      sync(d.serverNow);
      if (roundRef.current?.roundId !== d.roundId) return;
      const had = Object.keys(s.current.confirmed).length > 0;
      setRound((prev) => ({ ...prev, status: 'cancelled' }));
      resetRoundChips();
      if (had) toast('This round was cancelled: your bets were refunded');
    };
    const onPayout = (d) => setRoundResult(resultPopup(d.totalBet, d.totalReturn));
    const onMine = (d) => {
      if (roundRef.current && d.roundId === roundRef.current.roundId && !sendingRef.current) setConfirmed(d.bets || {});
    };
    const onBets = (snap) => setBoard(snap);
    const onBalance = (d) => { if (d?.balance != null) updateBalance(d.balance); };
    const onConnect = () => socketService.emit(ev('join'));

    const offs = [
      socketService.on(ev('state'), onState),
      socketService.on(ev('betting'), onBetting),
      socketService.on(ev('spin'), onSpin),
      socketService.on(ev('settled'), onSettled),
      socketService.on(ev('payout'), onPayout),
      socketService.on(ev('cancelled'), onCancelled),
      socketService.on(ev('mine'), onMine),
      socketService.on(ev('bets'), onBets),
      socketService.on('balance:update', onBalance),
      socketService.on('connect', onConnect),
    ];
    socketService.emit(ev('join'));
    return () => {
      offs.forEach((off) => off?.());
      socketService.emit(ev('leave'));
      clearTimeout(flushTimer.current);
    };
  }, [key, updateBalance, resetRoundChips]);

  // "My" tab: load, then refresh after each settled round
  useEffect(() => {
    if (!isAuthenticated) return;
    if (phase !== 'settled' && mine.length) return;
    api.myRounds(30).then((r) => setMine(r.data.data || [])).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, isAuthenticated, api]);

  // ── sending chips (live) ──
  const flush = useCallback(async () => {
    clearTimeout(flushTimer.current);
    if (sendingRef.current) return;
    const st = s.current;
    const r = roundRef.current;
    if (!st.pendingActions.length || !r) return;
    const taps = st.pendingActions;
    const batch = sumActions(taps);
    sendingRef.current = true;
    setPendingActions([]);
    setInflight(batch);
    try {
      const res = await api.place(r.roundId, batch);
      const d = res.data.data;
      if (roundRef.current?.roundId === d.roundId) {
        setConfirmed(d.bets || {});
        setSentActions((a) => [...a, ...taps]);
      }
      if (d.newBalance != null) updateBalance(d.newBalance);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Bet failed');
    } finally {
      setInflight({});
      sendingRef.current = false;
      // taps made while this batch was on its way go next
      if (s.current.pendingActions.length) flushTimer.current = setTimeout(() => flush(), 0);
    }
  }, [api, updateBalance]);

  // betting about to close: send what is waiting right away
  useEffect(() => {
    if (phase === 'betting' && leftMs > 0 && leftMs < LOCK_FLUSH_MS && pendingActions.length) flush();
  }, [phase, leftMs, pendingActions.length, flush]);

  /** Adds a chip map (one tap, or a whole Rebet / Double) to the table. */
  const addChips = useCallback((map) => {
    if (locked) return;
    const extra = totalOf(map);
    const current = shownBets;
    if (totalOf(current) + extra > limits.maxTotal) { toast.error(`Table limit is ${formatCurrency(limits.maxTotal)} per round`); return; }
    for (const [k, v] of Object.entries(map)) {
      if ((current[k] || 0) + v > limits.maxPerPosition) { toast.error(`Position limit is ${formatCurrency(limits.maxPerPosition)}`); return; }
    }
    if (demoRef.current) {
      setDemoActions((a) => [...a, map]);
      return;
    }
    const waiting = totalOf(addBets(s.current.inflight, sumActions(s.current.pendingActions)));
    if (parseFloat(user?.balance || 0) < waiting + extra) { toast.error('Insufficient balance'); return; }
    setPendingActions((a) => [...a, map]);
    clearTimeout(flushTimer.current);
    flushTimer.current = setTimeout(() => flush(), FLUSH_MS);
  }, [locked, shownBets, limits, formatCurrency, user, flush]);

  const undo = useCallback(async () => {
    if (locked) return;
    if (demoRef.current) { setDemoActions((a) => a.slice(0, -1)); return; }
    if (s.current.pendingActions.length) { setPendingActions((a) => a.slice(0, -1)); return; }
    const last = s.current.sentActions[s.current.sentActions.length - 1];
    const r = roundRef.current;
    if (!last || sendingRef.current || s.current.busy || !r) return;
    setBusy(true);
    try {
      const res = await api.undo(r.roundId, last);
      const d = res.data.data;
      setConfirmed(d.bets || {});
      setSentActions((a) => a.slice(0, -1));
      if (d.newBalance != null) updateBalance(d.newBalance);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not undo');
    } finally {
      setBusy(false);
    }
  }, [locked, api, updateBalance]);

  const clearAll = useCallback(async () => {
    if (locked) return;
    if (demoRef.current) { setDemoActions([]); return; }
    clearTimeout(flushTimer.current);
    setPendingActions([]);
    const r = roundRef.current;
    if (!Object.keys(s.current.confirmed).length || s.current.busy || !r) return;
    if (sendingRef.current) { toast('Wait a moment, chips are being placed'); return; }
    setBusy(true);
    try {
      const res = await api.clear(r.roundId);
      const d = res.data.data;
      setConfirmed(d.bets || {});
      setSentActions([]);
      if (d.newBalance != null) updateBalance(d.newBalance);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not clear');
    } finally {
      setBusy(false);
    }
  }, [locked, api, updateBalance]);

  const rebet = useCallback(() => { if (Object.keys(lastRound).length) addChips(lastRound); }, [lastRound, addChips]);
  const double = useCallback(() => { if (myTotal > 0) addChips(shownBets); }, [myTotal, shownBets, addChips]);

  // the spin the stage replays (null while betting)
  const spin = useMemo(() => {
    if (!round || round.result == null || !round.spinStartedAt || round.status === 'betting') return null;
    return {
      id: round.roundId, result: round.result, animSeed: round.animSeed, prevResult: round.prevResult ?? null,
      startedAtLocal: round.spinStartedAt - offsetRef.current,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [round?.roundId, round?.result, round?.spinStartedAt, round?.status]);

  const canUndo = !locked && !busy && (isDemo ? demoActions.length > 0 : pendingActions.length > 0 || sentActions.length > 0);
  const canClear = !locked && myTotal > 0 && !busy;

  return {
    api, ready, round, history, board, limits, phase, leftMs, locked, rested, setRestedId, spin,
    isDemo, shownBets, myTotal, lastRound, addChips, undo, clearAll, rebet, double, canUndo, canClear,
    roundResult, setRoundResult, mine,
  };
}
