import { Link } from "react-router-dom";
import { FiChevronLeft, FiChevronRight, FiLock } from "../icons/fi";

// Shared building blocks for the home page and the games page:
// a section header (icon, title ›, scroll arrows), a horizontal row of tiles,
// a grid of tiles, and the tall game tile itself.

export function SectionHeader({ icon, title, to, onTitleClick, scrollRef }) {
  const scroll = (dir) => {
    const el = scrollRef?.current;
    if (el) el.scrollBy({ left: dir * el.clientWidth * 0.8, behavior: "smooth" });
  };
  const titleClass = "flex items-center gap-1.5 text-white text-lg sm:text-xl font-semibold hover:text-gray-200";
  return (
    <div className="flex items-center gap-3 mb-3">
      {icon}
      {to ? (
        <Link to={to} className={titleClass}>
          {title}
          <FiChevronRight className="w-5 h-5 text-gray-400" />
        </Link>
      ) : onTitleClick ? (
        <button type="button" onClick={onTitleClick} className={titleClass}>
          {title}
          <FiChevronRight className="w-5 h-5 text-gray-400" />
        </button>
      ) : (
        <h3 className="text-white text-lg sm:text-xl font-semibold">{title}</h3>
      )}
      {scrollRef && (
        <div className="ml-auto hidden sm:flex items-center gap-1">
          <button
            onClick={() => scroll(-1)}
            aria-label="Scroll left"
            className="w-9 h-9 rounded-2xl bg-dark-400 hover:bg-white/10 text-gray-400 hover:text-white flex items-center justify-center transition-colors"
          >
            <FiChevronLeft className="w-5 h-5" />
          </button>
          <button
            onClick={() => scroll(1)}
            aria-label="Scroll right"
            className="w-9 h-9 rounded-2xl bg-dark-400 hover:bg-white/10 text-white flex items-center justify-center transition-colors"
          >
            <FiChevronRight className="w-5 h-5" />
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * Tall game tile.
 * game: { name, path?, image?, icon?, bg, tag, tagLabel?, maxWin? }
 * footer: node shown under the tile (defaults to "up to {maxWin}")
 * onClick: when given, the tile is a button instead of a link
 * locked: shows a small "Deposit" lock badge
 */
export function GameTile({ game, footer, onClick, locked = false, className = "w-[108px] sm:w-[140px] shrink-0 snap-start" }) {
  const Icon = game.icon;
  const tagLabel = game.tagLabel || (game.image ? "Lottery" : "NGO Games");
  const body = (
    <>
      <div className={`relative aspect-[168/228] rounded-[26px] overflow-hidden bg-gradient-to-b ${game.bg || "from-dark-400 to-dark-700"}`}>
        {game.image ? (
          <>
            <img
              src={game.image}
              alt={game.name || "Game"}
              loading="lazy"
              className={`absolute inset-0 w-full h-full object-cover ${game.imagePos || ""} transition-transform duration-300 group-hover:scale-105`}
            />
            {game.imageTitle ? (
              <>
                {/* Big title on top (like the instant-game cards), with a shade for contrast */}
                <div className="absolute inset-x-0 top-0 h-1/2 bg-gradient-to-b from-black/75 via-black/30 to-transparent" />
                <p className="absolute inset-x-0 top-0 pt-6 sm:pt-7 px-1.5 text-center font-['Oswald',sans-serif] text-white font-bold uppercase leading-[0.95] text-[19px] sm:text-[24px] [text-shadow:0_2px_6px_rgba(0,0,0,0.6)]">
                  {game.name}
                </p>
              </>
            ) : (
              <>
                <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-transparent" />
                {game.name && (
                  <p className="absolute inset-x-0 bottom-0 px-3 pb-3 pt-2 text-xs font-bold text-white truncate">{game.name}</p>
                )}
              </>
            )}
          </>
        ) : (
          <>
            <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_75%,rgba(255,255,255,0.25),transparent_60%)]" />
            <p className="relative pt-6 sm:pt-7 px-1.5 text-center font-['Oswald',sans-serif] text-white font-bold uppercase leading-[0.95] text-[19px] sm:text-[24px] [text-shadow:0_2px_0_rgba(0,0,0,0.25)]">
              {game.name}
            </p>
            {Icon && (
              <Icon className="absolute left-1/2 -translate-x-1/2 bottom-3 w-12 h-12 sm:w-16 sm:h-16 text-white drop-shadow-[0_8px_16px_rgba(0,0,0,0.35)] transition-transform duration-300 group-hover:scale-110 group-hover:-rotate-6" />
            )}
          </>
        )}
        <span className={`absolute top-0 left-1/2 -translate-x-1/2 px-2.5 py-1 rounded-b-md text-[9px] sm:text-[10px] font-semibold uppercase tracking-wide whitespace-nowrap text-white/90 ${game.tag || "bg-black/50"}`}>
          {tagLabel}
        </span>
        {locked && (
          <span className="absolute top-7 right-2 flex items-center gap-1 px-2 py-0.5 rounded-full bg-black/60 border border-white/10 text-[10px] font-semibold text-amber-300">
            <FiLock className="w-2.5 h-2.5" /> Deposit
          </span>
        )}
        <div className="absolute inset-0 bg-white/0 group-hover:bg-white/[0.06] transition-colors" />
      </div>
      <div className="mt-1.5 flex items-center gap-1.5 text-xs text-gray-400">
        <span className="w-1.5 h-1.5 rounded-full bg-accent shrink-0" />
        {footer ?? (
          <span>
            up to <span className="font-semibold text-white">{game.maxWin}</span>
          </span>
        )}
      </div>
    </>
  );

  if (onClick) {
    return (
      <button type="button" onClick={onClick} className={`group block text-left ${className}`}>
        {body}
      </button>
    );
  }
  return (
    <Link to={game.path} className={`group block ${className}`}>
      {body}
    </Link>
  );
}

// Horizontal, snap-scrolling row. renderTile lets callers customise each tile.
export function GameRow({ games, rowRef, renderTile }) {
  return (
    <div ref={rowRef} className="flex gap-1.5 sm:gap-2 overflow-x-auto scrollbar-hide snap-x scroll-smooth">
      {games.map((game, i) =>
        renderTile ? renderTile(game, i) : <GameTile key={game.slug || game.id || i} game={game} />,
      )}
    </div>
  );
}

// Wrapping grid version (used when a single category is open).
export function GameGrid({ children }) {
  return (
    <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-7 2xl:grid-cols-9 gap-x-2 gap-y-3">
      {children}
    </div>
  );
}
