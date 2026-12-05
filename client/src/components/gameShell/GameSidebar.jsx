import { useEffect, useMemo, useState } from 'react';
import socketService from '../../services/socket';

import { BrandWatermark } from '../BrandLogo';
const TABS = [
  { id: 'all', label: 'All' },
  { id: 'my', label: 'My' },
  { id: 'top', label: 'Top' },
];
const WIN_TYPES = ['win', 'game_win'];
const MAX_ROWS = 40;

const mask = (name = 'player') => (name.length <= 2 ? name + '***' : name.slice(0, 2) + '***' + name.slice(-1));
const hue = (s = '') => [...s].reduce((a, c) => a + c.charCodeAt(0), 0) % 360;
const FADE = 'pb-8 [mask-image:linear-gradient(to_bottom,#000_75%,transparent)] [-webkit-mask-image:linear-gradient(to_bottom,#000_75%,transparent)]';

function Row({ item, formatCurrency }) {
  return (
    <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-dark-400 border border-white/[0.06]">
      <div className="flex items-center gap-2.5 min-w-0">
        <span
          className="w-7 h-7 rounded-full shrink-0 flex items-center justify-center text-xs font-bold text-white ring-1 ring-white/15"
          style={{ background: `hsl(${hue(item.username)} 55% 45%)` }}
        >
          {(item.username || '?')[0].toUpperCase()}
        </span>
        <span className="text-[13px] font-medium text-gray-100 truncate">{mask(item.username)}</span>
      </div>
      <span className={`text-[13px] font-semibold tabular-nums shrink-0 ${item.isWin ? 'text-emerald-400' : 'text-rose-400'}`}>
        {item.isWin ? '+' : '-'}{formatCurrency(parseFloat(item.amount) || 0)}
      </span>
    </div>
  );
}

/**
 * Left sidebar: All / My / Top tabs, summary strip, feed.
 * All + Top come from the live activity socket; My is supplied by the game.
 *   myCount   number shown in the summary strip on the My tab
 *   myCountLabel  e.g. 'bets placed'
 *   myStats   [{ label, value, tone }] tiles shown above the My list
 *   myContent the game's own list of the player's bets
 * Optional, for games with their own live round board (e.g. Sky Jet):
 *   board  { all, top, allCount, topCount, countLabel, headings }
 *          all/top replace the activity-feed lists; headings replaces the
 *          Player | Result row (pass a node, or null to hide it)
 */
// fill: on md+ the sidebar fills its grid cell (full height of the main column)
// and the feed scrolls inside it. The page must give the cell md:relative.
export default function GameSidebar({ fill = false, formatCurrency, roundStatus, roundStatusBusy = false, myCount = 0, myCountLabel = 'bets placed', myStats = [], myContent, board = null }) {
  const [tab, setTab] = useState('all');
  const [open, setOpen] = useState(false);
  const [live, setLive] = useState([]);

  useEffect(() => {
    const unsub = socketService.onActivityNew?.((a) => {
      setLive(prev => [{ id: a.id ?? `${Date.now()}-${Math.random()}`, username: a.username, amount: a.amount, isWin: WIN_TYPES.includes(a.type) }, ...prev].slice(0, MAX_ROWS));
    });
    return () => unsub?.();
  }, []);

  const top = useMemo(() => live.filter(i => i.isWin).sort((a, b) => (parseFloat(b.amount) || 0) - (parseFloat(a.amount) || 0)).slice(0, 8), [live]);
  const rows = tab === 'top' ? top : live;
  const count = tab === 'my' ? myCount : board ? (tab === 'top' ? board.topCount : board.allCount) ?? 0 : rows.length;
  const countLabel = tab === 'my' ? myCountLabel : board?.countLabel || 'live entries';
  const hasRows = board ? count > 0 : rows.length > 0;

  return (
    <aside className={`overflow-hidden flex flex-col ${fill ? 'md:absolute md:inset-0' : ''}`}>
      <button onClick={() => setOpen(o => !o)} className="md:hidden flex items-center justify-between px-3 py-2 text-sm font-semibold text-gray-100">
        <span>Activity &amp; history</span>
        <span className={`transition-transform ${open ? 'rotate-180' : ''}`}>▾</span>
      </button>

      <div className={`${open ? 'flex' : 'hidden'} md:flex flex-col gap-2.5 p-2.5 antialiased ${fill ? 'md:flex-1 md:min-h-0' : ''}`}>
        <div className="grid grid-cols-3 p-1 rounded-full bg-dark-700 border border-white/10">
          {TABS.map(t => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`py-1.5 rounded-full text-xs font-semibold tracking-wide transition-colors ${tab === t.id ? 'bg-accent text-dark-900' : 'text-gray-300 hover:text-white'}`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex items-center justify-between text-xs">
          <span className="text-gray-300 font-medium"><b className="text-white font-bold tabular-nums">{count}</b> {countLabel}</span>
          <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${roundStatusBusy ? 'bg-amber-500/15 text-amber-200 border-amber-400/40' : 'bg-accent-500/15 text-accent-100 border-accent-400/40'}`}>
            {roundStatus}
          </span>
        </div>

        {tab !== 'my' && hasRows && (board && board.headings !== undefined ? board.headings : (
          <div className="flex items-center justify-between px-3 text-[11px] font-semibold uppercase tracking-wider text-gray-400">
            <span>Player</span>
            <span>{tab === 'top' ? 'Win' : 'Result'}</span>
          </div>
        ))}

        {tab === 'my' && myStats.length > 0 && (
          <div className={`grid gap-2 text-center ${myStats.length === 3 ? 'grid-cols-3' : 'grid-cols-2'}`}>
            {myStats.map(s => (
              <div key={s.label} className="rounded-lg bg-dark-400 border border-white/[0.06] py-1.5 px-1 min-w-0">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-gray-400 truncate">{s.label}</p>
                <p className={`text-sm font-bold tabular-nums truncate ${s.tone || 'text-white'}`}>{s.value}</p>
              </div>
            ))}
          </div>
        )}

        {tab === 'my' ? (
          <div className={`max-h-72 overflow-y-auto pr-0.5 ${fill ? 'md:max-h-none md:flex-1 md:min-h-0' : 'md:max-h-[26rem]'} ${FADE}`}>{myContent}</div>
        ) : (
          <div className={`space-y-1.5 max-h-72 overflow-y-auto pr-0.5 ${fill ? 'md:max-h-none md:flex-1 md:min-h-0' : 'md:max-h-[26rem]'} ${FADE}`}>
            {board ? (tab === 'top' ? board.top : board.all) : rows.length === 0 ? (
              <p className="relative isolate text-center text-[13px] font-medium text-gray-400 py-10"><BrandWatermark />{tab === 'top' ? 'No big wins seen yet' : 'Waiting for live activity...'}</p>
            ) : (
              rows.map(item => <Row key={item.id} item={item} formatCurrency={formatCurrency} />)
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
