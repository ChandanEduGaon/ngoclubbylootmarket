import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';

// Device-aware "get the app" info for the sidebar / footer cards.
//   Android  → download the APK
//   iOS      → explain Add to Home Screen (iOS can't install from a website)
//   Desktop  → install the site as a desktop app (PWA) via the browser prompt
// Returns null when there's nothing to offer (already installed, or a desktop
// browser that can't install), so callers simply hide the card.

const APK_URL = '/loot.apk';

// The browser fires `beforeinstallprompt` once, early. Capture it at import
// time (this module is imported by Layout, which loads with the app) and let
// hooks subscribe.
let deferredPrompt = null;
const listeners = new Set();
const notify = () => listeners.forEach((fn) => fn());

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault(); // keep it for our own Install button
    deferredPrompt = e;
    notify();
  });
  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    notify();
  });
}

function detectPlatform() {
  const ua = navigator.userAgent || '';
  if (/android/i.test(ua)) return 'android';
  // iPadOS 13+ reports as Mac; detect it by touch support.
  if (/iphone|ipad|ipod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'ios';
  if (/windows/i.test(ua)) return 'windows';
  if (/mac os|macintosh/i.test(ua)) return 'mac';
  if (/linux|cros/i.test(ua)) return 'linux';
  return 'desktop';
}

const isStandalone = () =>
  window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true;

const DESKTOP_NAMES = { windows: 'Windows', mac: 'Mac', linux: 'Linux', desktop: 'desktop' };

export default function useAppInstall() {
  const [, force] = useState(0);
  useEffect(() => {
    const fn = () => force((n) => n + 1);
    listeners.add(fn);
    return () => listeners.delete(fn);
  }, []);

  const platform = detectPlatform();

  // Running as the installed app already → nothing to offer.
  if (isStandalone()) return null;

  if (platform === 'android') {
    return {
      platform,
      title: 'NGO Club for Android',
      subtitle: 'Faster and smoother with our app',
      actionLabel: 'Download',
      href: APK_URL,
      download: 'loot.apk',
    };
  }

  if (platform === 'ios') {
    return {
      platform,
      title: 'NGO Club on iPhone',
      subtitle: 'Add it to your Home Screen',
      actionLabel: 'How to add',
      onClick: () =>
        toast('Tap the Share button in Safari, then "Add to Home Screen".', { icon: '📲', duration: 6000 }),
    };
  }

  // Desktop: only when the browser offers installation (Chrome / Edge).
  if (!deferredPrompt) return null;
  return {
    platform,
    title: `NGO Club for ${DESKTOP_NAMES[platform]}`,
    subtitle: 'Install the app for quick access',
    actionLabel: 'Install',
    onClick: async () => {
      const prompt = deferredPrompt;
      if (!prompt) return;
      prompt.prompt();
      try {
        await prompt.userChoice;
      } finally {
        deferredPrompt = null; // a prompt can only be used once
        notify();
      }
    },
  };
}
