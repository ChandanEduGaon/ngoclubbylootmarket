import { useEffect, useState } from 'react';
import { getGameHistory } from '../../services/api';
import useStore from '../../store/useStore';

// Horizontal ticker of recent outcomes (newest first), color-coded by side and
// win/loss, with an expand button for the full grid. Seeds from saved history,
// then prepends this session's tosses.
export default function CoinHistoryStrip({ session, demo, refreshKey }) {
  const { user } = useStore();
  const [saved, setSaved] = useState([]);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    getGameHistory(1, 30, 'coin_flip')
      .then(res => {
        if (cancelled) return;
        const bets = res.data.data?.bets || [];
        setSaved(bets.map(b => ({ side: b.result, win: !!b.is_win })));
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [user, refreshKey]);

  // demo rounds are never saved, so show this session's tosses in demo mode
  const items = (demo || !user ? session : saved).slice(0, 30);

  const pill = (it, i) => (
    <span
      key={i}
      title={`${it.side} - ${it.win ? 'win' : 'loss'}`}
      className={`relative shrink-0 ${i === 0 ? 'w-7 h-7 text-[11px]' : 'w-6 h-6 text-[10px]'} rounded-full bg-dark-400 font-extrabold flex items-center justify-center ${it.win ? 'text-emerald-400' : 'text-red-400'}`}
    >
      {it.side === 'heads' ? 'H' : 'T'}
    </span>
  );

  return (
    <div className="px-1.5 py-1">
      <div className="flex items-center gap-2">
        <span className="shrink-0 text-[10px] uppercase tracking-wider text-gray-500 font-bold">History</span>
        {expanded ? (
          <span className="flex-1" />
        ) : (
          <div className="flex-1 min-w-0 flex items-center gap-1.5 overflow-x-auto scrollbar-hide py-1 px-0.5">
            {items.length ? items.map(pill) : <span className="text-[11px] text-gray-500">No rounds yet</span>}
          </div>
        )}
        <button
          onClick={() => setExpanded(e => !e)}
          className="shrink-0 h-6 px-2 rounded-md bg-dark-400 hover:bg-white/10 text-[10px] font-bold text-gray-300 hover:text-white"
        >
          {expanded ? 'Close' : 'All'}
        </button>
      </div>
      {expanded && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {items.length ? items.map(pill) : <span className="text-[11px] text-gray-500">No rounds yet</span>}
        </div>
      )}
    </div>
  );
}
