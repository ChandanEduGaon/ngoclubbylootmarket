import { Link } from 'react-router-dom';
import { FiArrowLeft, FiShare2, FiBookmark, FiMaximize, FiMinimize } from '../../icons/fi';
import { HiWallet, HiSpeakerWave, HiSpeakerXMark, HiQuestionMarkCircle } from 'react-icons/hi2';
import { useCurrency } from '../../contexts/CurrencyContext';
import PayoutTags from './PayoutTag';
import GameLoader from './GameLoader';
import BrandLogo from '../BrandLogo';

// Shared building blocks of the game-page structure described in CLAUDE.md.

/** Row above the game container (website theme): Back + mode text | share, save, full screen. */
export function GameTopRow({ mode, shell }) {
  const actions = [
    { label: 'Share game', Icon: FiShare2, onClick: shell.shareGame, active: false },
    { label: shell.saved ? 'Remove from saved games' : 'Save game', Icon: FiBookmark, onClick: shell.toggleSaved, active: shell.saved },
    { label: shell.isFullscreen ? 'Exit full screen' : 'Full screen', Icon: shell.isFullscreen ? FiMinimize : FiMaximize, onClick: shell.toggleFullscreen, active: shell.isFullscreen },
  ];
  return (
    <div className="flex items-center justify-between gap-2 max-md:hidden">
      <div className="flex items-center gap-3 min-w-0">
        <Link to="/games" className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md bg-white/10 hover:bg-white/15 border border-white/10 text-sm font-medium text-gray-100 hover:text-white transition-colors">
          <FiArrowLeft className="w-4 h-4" />
          Back
        </Link>
        <span className="text-sm font-bold tracking-wider text-gray-200">{mode}</span>
      </div>
      <div className="flex items-center gap-1.5 shrink-0">
        {actions.map(({ label, Icon, onClick, active }) => (
          <button
            key={label}
            onClick={onClick}
            aria-label={label}
            title={label}
            className={`w-8 h-8 rounded-lg border flex items-center justify-center transition-colors ${
              active ? 'bg-accent/20 border-accent/40 text-accent' : 'bg-dark-700/60 border-white/10 text-gray-400 hover:text-white hover:border-white/20'
            }`}
          >
            <Icon className="w-4 h-4" />
          </button>
        ))}
      </div>
    </div>
  );
}

/**
 * The game container: one shared background and the full-screen target.
 * Children are the header bar + body. The result popup anchors to the stage
 * (put data-game-console on the stage, not here). Icon + title are shown
 * by the in-container loading screen while the page loads.
 */
// scroll: the page scrolls on desktop too (no one-screen height, no overflow-hidden, so a sticky stage works there).
export function GameShell({ shell, Icon, title, scroll = false, children }) {
  const fit = scroll ? '' : 'lg:overflow-hidden lg:flex lg:flex-col lg:[&:not(:fullscreen)]:h-[calc(100dvh-10rem)] lg:min-h-[34rem]';
  return (
    <div
      ref={shell.shellRef}
      data-game-shell
      className={`relative rounded-2xl overflow-clip ${fit} bg-dark-500 border border-white/[0.06] p-2 sm:p-3 [&:fullscreen]:overflow-y-auto [&:fullscreen]:rounded-none [&:fullscreen]:border-0 [&:fullscreen]:w-screen [&:fullscreen]:h-[100dvh] [&:fullscreen]:p-2 sm:[&:fullscreen]:p-4`}
    >
      <div aria-hidden className="pointer-events-none absolute inset-0">
        {/* glossy solid: flat base, soft sheen from the top, thin highlight line */}
        <div className="absolute inset-x-0 top-0 h-48 bg-gradient-to-b from-white/[0.06] to-transparent" />
        <div className="absolute inset-x-0 top-0 h-px bg-white/10" />
      </div>
      <div className="relative space-y-2 lg:flex-1 lg:min-h-0 lg:flex lg:flex-col">
        {shell.isFullscreen && (
          <div className="flex items-center justify-between gap-3 px-1.5 pb-2 mb-1 border-b border-white/10">
            <div className="flex items-center gap-2">
              <BrandLogo size={32} />
              <span className="text-lg sm:text-xl font-black tracking-tight text-white leading-none">
                NGO<span className="font-light text-gray-400 ml-0.5">Club</span>
              </span>
            </div>
            <button
              onClick={shell.toggleFullscreen}
              aria-label="Exit full screen"
              title="Exit full screen"
              className="w-9 h-9 rounded-lg bg-white/10 hover:bg-white/15 border border-white/10 text-gray-100 flex items-center justify-center transition-colors"
            >
              <FiMinimize className="w-4 h-4" />
            </button>
          </div>
        )}
        {children}
      </div>
      {/* Page loading: covers this container only (not the main app loader) */}
      <GameLoader Icon={Icon} title={title} />
    </div>
  );
}

/**
 * Header tools (top right of the game header): sound toggle | Rules | wallet
 * balance, as plain icon buttons with thin dividers (no surrounding bar).
 * Shared by every game.
 */
export function HeaderTools({ muted, onToggleMute, onRules, rulesOpen = false, balance, balanceTo }) {
  const { formatCurrency } = useCurrency();
  const seg = 'h-8 rounded-lg flex items-center justify-center gap-1.5 text-gray-300 hover:text-white hover:bg-white/[0.07] transition-colors';
  const divider = <span aria-hidden className="w-px h-5 bg-white/10 shrink-0" />;
  const wallet = (
    <>
      <HiWallet className="w-4 h-4 text-accent-200" />
      <span className="text-[13px] font-bold text-white tabular-nums">{formatCurrency(parseFloat(balance) || 0)}</span>
    </>
  );
  return (
    <div className="relative flex items-center gap-0.5">
      {/* sound toggle only for games that play sounds */}
      {onToggleMute && (
        <>
          <button
            onClick={onToggleMute}
            aria-label={muted ? 'Unmute sound effects' : 'Mute sound effects'}
            title={muted ? 'Sound off' : 'Sound on'}
            className={`${seg} w-8`}
          >
            {muted ? <HiSpeakerXMark className="w-4 h-4 text-gray-500" /> : <HiSpeakerWave className="w-4 h-4" />}
          </button>
          {divider}
        </>
      )}
      <button
        onClick={onRules}
        aria-expanded={rulesOpen}
        className={`${seg} px-2 text-xs font-semibold ${rulesOpen ? 'bg-white/[0.07] text-white' : ''}`}
      >
        <HiQuestionMarkCircle className="w-4 h-4" />
        <span className="hidden sm:inline">Rules</span>
      </button>
      {divider}
      {balanceTo ? (
        <Link to={balanceTo} title="Open wallet" aria-label="Wallet balance" className={`${seg} px-2`}>{wallet}</Link>
      ) : (
        <div title="Wallet balance" className="h-8 px-2 flex items-center gap-1.5">{wallet}</div>
      )}
    </div>
  );
}

/** Game header bar: icon + title | header tools. */
// payouts: the game's payout values, shown as small tags right after the title.
export function GameHeaderBar({ Icon, title, payouts, muted, onToggleMute, onRules, balance, balanceTo }) {
  return (
    <div data-game-header className="relative flex items-center justify-between gap-2 px-1.5 py-1">
      <div className="flex items-center gap-2 min-w-0">
        {Icon && <Icon className="w-6 h-6 text-yellow-400 shrink-0 drop-shadow-[0_0_8px_rgba(250,204,21,0.6)]" />}
        <h1 className="shrink-0 text-base sm:text-lg font-bold text-white">{title}</h1>
        <PayoutTags items={payouts} />
      </div>
      <HeaderTools muted={muted} onToggleMute={onToggleMute} onRules={onRules} balance={balance} balanceTo={balanceTo} />
    </div>
  );
}

/** Primary CTA row: payout tile + full-width button. theme 'game' inside the container, 'site' outside. */
export function GameCta({ label, disabled, onClick, payoutLabel = 'You win', payout, danger = false, theme = 'game', className = '' }) {
  const site = theme === 'site';
  return (
    <div className={`flex items-center gap-2 ${className}`}>
      <div className={`shrink-0 text-center rounded-lg border border-white/10 px-2.5 py-1 min-w-[4.5rem] ${site ? 'bg-dark-700/60' : 'bg-dark-400'}`}>
        <p className="text-[8px] uppercase tracking-wider text-gray-500 leading-none">{payoutLabel}</p>
        <p className={`text-xs font-bold tabular-nums truncate ${site ? 'text-accent' : 'text-emerald-400'}`}>{payout}</p>
      </div>
      <button
        onClick={onClick}
        disabled={disabled}
        className={`flex-1 py-2.5 rounded-xl font-extrabold text-sm sm:text-base tracking-wide transition-all active:scale-[0.98] ${
          disabled
            ? `${site ? 'bg-dark-700/60' : 'bg-dark-400'} border border-white/10 text-gray-500 cursor-not-allowed`
            : danger
              ? 'bg-gradient-to-r from-rose-600 to-red-500 text-white'
              : site
                ? 'bg-accent text-dark-900 hover:bg-accent-400'
                : 'bg-accent text-dark-900 shadow-[0_6px_22px_rgba(34,197,94,0.3)] hover:bg-accent-400'
        }`}
      >
        {label}
      </button>
    </div>
  );
}

/** Solid HUD panel used in the stage's top corners. */
export function HudPanel({ label, value, tone = 'text-white', align = 'left' }) {
  return (
    <div className={`rounded-lg bg-dark-600 border border-white/10 px-3 py-1.5 shadow-[0_2px_0_rgba(0,0,0,0.35)] ${align === 'right' ? 'text-right' : ''}`}>
      <p className="text-[9px] font-semibold tracking-[0.2em] text-gray-400 leading-none font-['Orbitron',sans-serif]">{label}</p>
      <p className={`text-lg sm:text-xl font-extrabold leading-tight tabular-nums font-['Orbitron',sans-serif] ${tone}`}>{value}</p>
    </div>
  );
}
