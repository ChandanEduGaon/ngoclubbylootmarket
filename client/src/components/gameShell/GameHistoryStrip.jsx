import { useState } from 'react';

/**
 * History strip: label, horizontal scroll of recent-result pills (newest first)
 * and an `All` button. Expanded, it shows `expandedContent` (e.g. a full
 * paginated history table) or, if none is given, the pills as a wrapping grid.
 */
export default function GameHistoryStrip({ items, renderPill, expandedContent, emptyText = 'No rounds yet' }) {
  const [expanded, setExpanded] = useState(false);
  const pills = items.length ? items.map((it, i) => renderPill(it, i)) : <span className="text-[11px] text-gray-500">{emptyText}</span>;

  return (
    <div className="px-1.5 py-1">
      <div className="flex items-center gap-2">
        <span className="shrink-0 text-[10px] uppercase tracking-wider text-gray-500 font-bold">History</span>
        {expanded ? (
          <span className="flex-1" />
        ) : (
          <div className="flex-1 min-w-0 flex items-center gap-1.5 overflow-x-auto scrollbar-hide py-1 px-0.5">{pills}</div>
        )}
        <button
          onClick={() => setExpanded(e => !e)}
          className="shrink-0 h-6 px-2 rounded-md bg-dark-400 hover:bg-white/10 text-[10px] font-bold text-gray-300 hover:text-white"
        >
          {expanded ? 'Close' : 'All'}
        </button>
      </div>
      {expanded && (
        <div className="mt-2">
          {expandedContent || <div className="flex flex-wrap gap-1.5">{pills}</div>}
        </div>
      )}
    </div>
  );
}
