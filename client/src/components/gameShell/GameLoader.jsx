import { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { GiTwoCoins } from 'react-icons/gi';
import { useRouteLoading } from '../../contexts/RouteLoadingContext';

// After this long, add a hint so the player knows the game didn't freeze.
const SLOW_AFTER_MS = 3000;

/**
 * Loading screen for a game page. It covers only its positioned parent (the
 * game container), so the site header, top action row and cross-promo stay
 * in place. Game routes publish RouteLoadingContext mode 'game' instead of
 * using the main app loader, and this overlay shows while that is loading.
 *
 * Props:
 *   Icon, title: the game's icon and name (optional).
 *   show: force it on/off; defaults to the route loading state.
 */
export default function GameLoader({ Icon = GiTwoCoins, title, show }) {
  const route = useRouteLoading();
  const visible = show ?? (route.show && route.mode === 'game');
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    if (!visible) { setSlow(false); return undefined; }
    const t = setTimeout(() => setSlow(true), SLOW_AFTER_MS);
    return () => clearTimeout(t);
  }, [visible]);

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          key="game-loader"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, transition: { duration: 0.25 } }}
          transition={{ duration: 0.15 }}
          role="status"
          aria-live="polite"
          aria-label={title ? `Loading ${title}` : 'Loading game'}
          className="absolute inset-0 z-40 rounded-[inherit] overflow-hidden bg-dark-500 flex items-center justify-center pointer-events-auto"
        >
          {/* glossy solid: flat base, soft top sheen, 1px highlight line */}
          <div aria-hidden className="absolute inset-x-0 top-0 h-48 bg-gradient-to-b from-white/[0.06] to-transparent" />
          <div aria-hidden className="absolute inset-x-0 top-0 h-px bg-white/10" />

          <motion.div
            initial={{ y: 8, scale: 0.96, opacity: 0 }}
            animate={{ y: 0, scale: 1, opacity: 1 }}
            exit={{ y: -6, scale: 0.98, opacity: 0 }}
            transition={{ duration: 0.3, ease: 'easeOut' }}
            className="relative flex flex-col items-center gap-5 px-6 text-center"
          >
            {/* Icon tile inside a spinning progress ring */}
            <div className="relative w-28 h-28 flex items-center justify-center">
              <svg viewBox="0 0 112 112" className="absolute inset-0 w-full h-full" aria-hidden>
                <circle cx="56" cy="56" r="52" fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="3" />
              </svg>
              <motion.svg
                viewBox="0 0 112 112"
                className="absolute inset-0 w-full h-full"
                aria-hidden
                animate={{ rotate: 360 }}
                transition={{ duration: 1.1, repeat: Infinity, ease: 'linear' }}
              >
                <defs>
                  <linearGradient id="gameLoaderArc" x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0%" stopColor="#86efac" />
                    <stop offset="100%" stopColor="#16a34a" />
                  </linearGradient>
                </defs>
                <circle cx="56" cy="56" r="52" fill="none" stroke="url(#gameLoaderArc)" strokeWidth="3" strokeLinecap="round" strokeDasharray="90 237" />
              </motion.svg>
              <motion.div
                animate={{ scale: [1, 1.05, 1] }}
                transition={{ duration: 1.6, repeat: Infinity, ease: 'easeInOut' }}
                className="relative w-[4.5rem] h-[4.5rem] rounded-2xl bg-dark-400 border border-white/10 overflow-hidden flex items-center justify-center shadow-[0_8px_24px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.12)]"
              >
                <div aria-hidden className="absolute inset-x-0 top-0 h-1/2 bg-gradient-to-b from-white/[0.10] to-transparent" />
                <Icon className="relative w-9 h-9 text-accent-300" />
              </motion.div>
            </div>

            <div className="space-y-1">
              {title && (
                <p className="text-lg sm:text-xl font-extrabold tracking-tight text-white">{title}</p>
              )}
              <p className="text-[13px] font-medium text-gray-300">
                {slow ? 'Still loading, the network is slow…' : 'Loading game…'}
              </p>
            </div>

            {/* Indeterminate progress bar */}
            <div className="relative w-44 h-1.5 rounded-full bg-white/[0.08] overflow-hidden">
              <motion.div
                className="absolute inset-y-0 w-1/3 rounded-full bg-gradient-to-r from-accent-600 to-accent-300"
                animate={{ left: ['-35%', '100%'] }}
                transition={{ duration: 1.2, repeat: Infinity, ease: 'easeInOut' }}
              />
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
