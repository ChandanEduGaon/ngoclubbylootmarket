import { useEffect, useRef, useState } from 'react';
import { useShrinkingStage, shrinkStyle } from './CollapsingStage';
import GameHistoryStrip from './GameHistoryStrip';

import { BrandWatermark } from '../BrandLogo';
// The standard game body (see CLAUDE.md "Game body"), used by every game except Sky Jet and the lottery:
//   desktop (lg+): stage left 70% | controls right 30% (exactly the stage's height, scrolls inside if
//                  taller), with the round history right under the controls filling what's left;
//                  the activity below at full width.
//   smaller:       stage, controls, history strip, activity, stacked.
// The stage sticks and shrinks while the page scrolls on every size, keeping its own width.
// The page passes `scroll` to GameShell.

/** Stage height classes that match `splitStageHeight`. Use both together. */
export const SPLIT_STAGE_H = 'h-60 sm:h-64 md:h-[clamp(18rem,40dvh,40rem)] lg:h-[clamp(20rem,55dvh,36rem)]';
/** Normal stage height in px for a viewport (w, vh); must match SPLIT_STAGE_H. */
export const splitStageHeight = (w, vh) => (
  w < 640 ? 240
    : w < 768 ? 256
      : w < 1024 ? Math.min(640, Math.max(288, vh * 0.4))
        : Math.min(576, Math.max(320, vh * 0.55))
);

const LG = '(min-width: 1024px)';
const HISTORY_MIN = 80; // below this the history under the controls is hidden

export default function SplitLayout({
  shell,
  getFull = splitStageHeight,
  stage,            // (shrink) => the stage node (it carries data-game-console)
  controls,         // the control deck
  historyItems = [],
  renderPill,
  historyUnit = 'rounds',
  activity,         // full-width node below (GameSidebar, round bets…)
  stageShare = 70,  // desktop stage width in % (controls take the rest), e.g. 40 for card games
  // Full screen on desktop: three columns, stage | controls | history (e.g. card games).
  threeColFullscreen = false,
  fillControls = false, // desktop: the controls fill their whole column (e.g. a card grid that fits the space left)
  historyPanel,     // optional extra history under the pills in that third column (e.g. the full round table)
  aboveStage,       // optional node above the stage, in the stage column only (e.g. lane / timer tabs)
  afterControls,    // optional full-width node right after the stage | controls block (e.g. a wide card grid)
  historyExpanded,  // optional content for the history strip's All view (e.g. a full round table)
  // Optional: the page drives the shrinking itself (when it needs shrink values outside the stage).
  // Pass both: its ref goes on this layout's stage wrapper, and the page calls
  // useShrinkingStage(stageRef, getFull, !shell.isFullscreen, undefined, { allSizes: true }).
  stageRef: stageRefProp,
  shrink: shrinkProp,
}) {
  const ownRef = useRef(null);
  const stageRef = stageRefProp || ownRef;
  const deckRef = useRef(null);
  const aboveRef = useRef(null);
  const ownShrink = useShrinkingStage(ownRef, getFull, !shrinkProp && !shell.isFullscreen, undefined, { allSizes: true });
  const shrink = shrinkProp || ownShrink;

  const [isLg, setIsLg] = useState(() => window.matchMedia(LG).matches);
  useEffect(() => {
    const mq = window.matchMedia(LG);
    const on = () => setIsLg(mq.matches);
    mq.addEventListener?.('change', on);
    return () => mq.removeEventListener?.('change', on);
  }, []);

  // Heights of the stage (its normal height) and the deck, to keep the two columns level.
  const [deckH, setDeckH] = useState(0);
  const [stageH, setStageH] = useState(0);
  const [aboveH, setAboveH] = useState(0);
  useEffect(() => {
    const ro = new ResizeObserver(() => {
      setDeckH(deckRef.current?.offsetHeight || 0);
      setStageH(stageRef.current?.offsetHeight || 0);
      setAboveH(aboveRef.current ? aboveRef.current.offsetHeight + 8 : 0);
    });
    if (aboveRef.current) ro.observe(aboveRef.current);
    if (deckRef.current) ro.observe(deckRef.current);
    if (stageRef.current) ro.observe(stageRef.current);
    return () => ro.disconnect();
  }, []);
  const stageFull = shrink.active ? shrink.full : stageH;
  // on desktop the controls column runs from the top of aboveStage to the bottom of the stage
  const columnH = stageFull ? stageFull + aboveH : 0;
  // History under the controls only takes the height left beside the stage, so it never makes the
  // container taller; hidden when too little is left (e.g. auto settings open).
  const historyH = isLg && stageFull ? Math.max(0, columnH - deckH - 8) : 0;
  const three = threeColFullscreen && shell.isFullscreen && isLg;

  const fillDeck = fillControls && isLg;
  const showHistory = !three && !fillDeck && historyH >= HISTORY_MIN;

  // desktop column widths: stage | controls (| history in three-column full screen)
  const [sW, cW, hW] = three ? [34, 44, 22] : [stageShare, 100 - stageShare, 0];
  const gap = three ? 5.33 : 4; // keeps 8px between columns
  const stageWidth = isLg ? `calc(${sW}% - ${gap}px)` : undefined;

  const historyBody = historyItems.length ? (
    <div className="flex-1 min-h-0 flex flex-wrap content-start gap-1.5 overflow-y-auto scrollbar-hide py-1 px-0.5 pb-6 [mask-image:linear-gradient(to_bottom,#000_80%,transparent)] [-webkit-mask-image:linear-gradient(to_bottom,#000_80%,transparent)]">
      {historyItems.map(renderPill)}
    </div>
  ) : (
    <div className="relative isolate flex-1 min-h-0 flex items-center justify-center rounded-xl border border-dashed border-white/[0.08]">
      <BrandWatermark />
      <p className="text-[13px] font-medium text-gray-400">No rounds yet</p>
    </div>
  );
  const historyHead = (
    <div className="flex items-center justify-between text-xs">
      <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-gray-400">History</span>
      <span className="text-gray-300 font-medium"><b className="text-white font-bold tabular-nums">{historyItems.length}</b> {historyUnit}</span>
    </div>
  );

  return (
    // the stage's sticky range: it stays pinned over everything below while it scrolls
    <div className="relative">
      {aboveStage && (
        <div ref={aboveRef} className="mb-2" style={{ width: stageWidth }}>{aboveStage}</div>
      )}
      <div aria-hidden className="h-0" />{/* marks the stage's natural top for useShrinkingStage */}
      <div
        ref={stageRef}
        style={{ ...shrinkStyle(shrink), width: stageWidth }}
        className="relative"
      >
        {stage(shrink)}
      </div>

      {/* controls: beside the stage on desktop (30%, exactly its height), below it on smaller screens */}
      <div
        className="mt-2 lg:mt-0 lg:absolute lg:top-0 lg:right-0 lg:flex lg:flex-col lg:overflow-y-auto scrollbar-hide"
        style={isLg ? {
          width: `calc(${cW}% - ${gap}px)`,
          ...(three ? { right: `calc(${hW}% + ${8 - gap}px)` } : {}),
          ...(columnH ? { height: columnH } : {}),
        } : undefined}
      >
        <div ref={deckRef} className={fillDeck ? 'flex-1 min-h-0 flex flex-col' : 'shrink-0'}>{controls}</div>

        {/* desktop: round history right after the controls, filling the space left */}
        <section
          className={`hidden ${showHistory ? 'lg:flex' : ''} lg:flex-col gap-2 mt-2 p-1.5 sm:p-2 min-h-0`}
          style={historyH ? { height: historyH } : undefined}
          aria-label="Round history"
        >
          {historyHead}
          {historyBody}
        </section>
      </div>

      {/* three-column full screen: the round history is its own column on the right */}
      {three && (
        <section
          className="absolute top-0 right-0 flex flex-col gap-2 p-1.5 sm:p-2 min-h-0"
          style={{ width: `calc(${hW}% - ${gap}px)`, ...(columnH ? { height: columnH } : {}) }}
          aria-label="Round history"
        >
          {historyHead}
          {historyPanel ? (
            <>
              <div className="flex flex-col min-h-0 max-h-[35%]">{historyBody}</div>
              <div className="flex-1 min-h-0 overflow-y-auto scrollbar-hide rounded-xl">{historyPanel}</div>
            </>
          ) : historyBody}
        </section>
      )}

      {afterControls && <div className="mt-2">{afterControls}</div>}

      {/* below: history strip (smaller screens only), then the activity at full width */}
      <div className="mt-2 space-y-2">
        <div className="lg:hidden">
          <GameHistoryStrip items={historyItems} renderPill={renderPill} expandedContent={historyExpanded} />
        </div>
        {activity}
      </div>
    </div>
  );
}
