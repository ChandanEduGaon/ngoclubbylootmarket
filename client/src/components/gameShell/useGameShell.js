import { useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';

// Shared behavior for the game-page shell (see CLAUDE.md "Game Page Structure"):
// full screen on the game container, share link, save (bookmark) toggle.
export function useGameShell({ slug, title, shareText }) {
  const shellRef = useRef(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [saved, setSaved] = useState(() => {
    try { return JSON.parse(localStorage.getItem('saved_games') || '[]').includes(slug); } catch { return false; }
  });

  useEffect(() => {
    const onChange = () => setIsFullscreen(!!shellRef.current && document.fullscreenElement === shellRef.current);
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  const toggleFullscreen = () => {
    if (document.fullscreenElement) document.exitFullscreen?.();
    else if (shellRef.current?.requestFullscreen) shellRef.current.requestFullscreen().catch(() => toast.error('Full screen is not available'));
    else toast.error('Full screen is not supported on this device');
  };

  const shareGame = async () => {
    const url = window.location.href;
    try {
      if (navigator.share) await navigator.share({ title, text: shareText, url });
      else { await navigator.clipboard.writeText(url); toast.success('Link copied'); }
    } catch (err) {
      if (err?.name !== 'AbortError') toast.error('Could not share the link');
    }
  };

  const toggleSaved = () => {
    try {
      const list = JSON.parse(localStorage.getItem('saved_games') || '[]');
      const next = saved ? list.filter(g => g !== slug) : [...new Set([...list, slug])];
      localStorage.setItem('saved_games', JSON.stringify(next));
    } catch { /* storage unavailable */ }
    setSaved(!saved);
    toast.success(saved ? 'Removed from saved games' : 'Game saved');
  };

  return { shellRef, isFullscreen, toggleFullscreen, shareGame, saved, toggleSaved };
}
