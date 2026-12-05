import { useCallback, useEffect, useRef, useState } from 'react';
import { playSound, preloadSounds } from '../../sound/engine';

// The one sound hook for games (see CLAUDE.md "Game sounds").
//
//   const { muted, toggleMute, play } = useGameSound({ storageKey: 'spin_muted', containerRef: shell.shellRef });
//   <GameHeaderBar muted={muted} onToggleMute={toggleMute} … />
//   play('click');                      // any sound from sound/library.js, silent while muted
//
// Click on every control: pressing any button / link / switch / tab inside the game container
// (containerRef) plays the one `click` sound. Only controls inside that container click, never the
// rest of the site. Disabled controls and a muted game are silent.
//
// Robustness:
// - Listeners sit on the document (capture phase); the container is checked at event time, so a
//   container that mounts late still works and a handler that stops propagation can't swallow it.
//   Full screen works too.
// - The click plays on press (pointerdown) for an instant response. Mouse, touch and pen each give
//   exactly one click; browsers without pointer events fall back to touch + mouse, with the mouse
//   events a touch emulates ignored. Keyboard: Enter / Space (not auto-repeat).
// - The sound engine queues a click that comes before audio is allowed and plays it as soon as it
//   is, so the first tap on a phone is not lost.
// - Every handler is wrapped, so sound can never break the game's own input.
const CONTROL = [
  'button', 'a[href]', 'summary',
  '[role="button"]', '[role="switch"]', '[role="tab"]', '[role="checkbox"]', '[role="radio"]',
  '[role="menuitem"]', '[role="option"]',
  'input[type="checkbox"]', 'input[type="radio"]', 'input[type="button"]', 'input[type="submit"]',
].join(', ');

const isDisabled = (el) => !!(
  el.disabled
  || el.getAttribute('aria-disabled') === 'true'
  || el.closest('fieldset:disabled')
);

export function useGameSound({ storageKey, containerRef } = {}) {
  const [muted, setMuted] = useState(() => {
    try { return !!storageKey && localStorage.getItem(storageKey) === '1'; } catch { return false; }
  });
  const mutedRef = useRef(muted);
  mutedRef.current = muted;

  const toggleMute = useCallback(() => setMuted((m) => {
    try { if (storageKey) localStorage.setItem(storageKey, m ? '0' : '1'); } catch { /* storage off */ }
    return !m;
  }), [storageKey]);

  // Safe from anywhere (timers, sockets, async loops): reads the latest muted state.
  const play = useCallback((name, opts) => { if (!mutedRef.current) playSound(name, opts); }, []);

  // render sounds ahead of time so the first click is instant
  useEffect(() => { preloadSounds(); }, []);

  useEffect(() => {
    if (typeof document === 'undefined' || !containerRef) return undefined;
    let lastTouch = 0;

    const clickFor = (target) => {
      if (mutedRef.current) return;
      const root = containerRef.current;
      if (!root || !(target instanceof Element)) return;
      const el = target.closest(CONTROL);
      if (!el || !root.contains(el) || isDisabled(el)) return;
      playSound('click');
    };
    const safe = (fn) => (e) => { try { fn(e); } catch { /* never break the game */ } };

    const onPointerDown = safe((e) => { if (!(e.button > 0)) clickFor(e.target); });
    const onTouchStart = safe((e) => { lastTouch = Date.now(); clickFor(e.target); });
    const onMouseDown = safe((e) => { if (!(e.button > 0) && Date.now() - lastTouch > 800) clickFor(e.target); });
    const onKeyDown = safe((e) => {
      if ((e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar') && !e.repeat && !e.altKey && !e.ctrlKey && !e.metaKey) {
        clickFor(e.target);
      }
    });

    const opts = { capture: true, passive: true };
    const list = [['keydown', onKeyDown]];
    if (typeof window !== 'undefined' && 'PointerEvent' in window) list.push(['pointerdown', onPointerDown]);
    else list.push(['touchstart', onTouchStart], ['mousedown', onMouseDown]);
    for (const [type, fn] of list) document.addEventListener(type, fn, opts);
    return () => { for (const [type, fn] of list) document.removeEventListener(type, fn, opts); };
  }, [containerRef]);

  return { muted, toggleMute, play };
}

export default useGameSound;
