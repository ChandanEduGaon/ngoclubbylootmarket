import { useEffect, useState, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { FiBell, FiCheck, FiCheckCircle, FiGlobe, FiUser, FiInfo, FiX } from '../icons/fi';
import toast from 'react-hot-toast';
import { getNotifications, markNotificationRead, markAllNotificationsRead } from '../services/api';
import socketService from '../services/socket';
import { rewriteAmounts } from '../utils/formatAmount';

import { BrandWatermark } from './BrandLogo';
// Off-canvas notifications panel, slides in from the right (opened by the
// header bell). Same data/actions as the /notifications page.

const TYPE_CONFIG = {
  personal: { icon: FiUser, color: 'text-blue-400', bg: 'bg-blue-500/15', label: 'Personal' },
  global: { icon: FiGlobe, color: 'text-accent', bg: 'bg-accent/15', label: 'Global' },
  update: { icon: FiInfo, color: 'text-amber-400', bg: 'bg-amber-500/15', label: 'Update' },
};

const formatTime = (dateStr) => {
  const diff = Date.now() - new Date(dateStr).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(dateStr).toLocaleDateString();
};

/**
 * open: boolean; onClose(); onUnreadChange(count) keeps the header badge in sync.
 */
export default function NotificationsDrawer({ open, onClose, onUnreadChange }) {
  const [items, setItems] = useState([]);
  const [unread, setUnread] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(false);

  const setUnreadBoth = useCallback((n) => {
    setUnread(n);
    onUnreadChange?.(n);
  }, [onUnreadChange]);

  const load = useCallback(async (p) => {
    setLoading(true);
    try {
      const res = await getNotifications(p);
      const data = res.data.data || {};
      setItems((prev) => (p === 1 ? data.notifications || [] : [...prev, ...(data.notifications || [])]));
      setUnreadBoth(data.unread || 0);
      setTotalPages(data.totalPages || 1);
      setPage(p);
    } catch {
      toast.error('Failed to load notifications');
    } finally {
      setLoading(false);
    }
  }, [setUnreadBoth]);

  // Fresh first page every time the panel opens.
  useEffect(() => { if (open) load(1); }, [open, load]);

  // Live notifications while open.
  useEffect(() => {
    if (!open) return undefined;
    const unsub = socketService.onNotification?.((n) => setItems((prev) => [n, ...prev]));
    return () => unsub?.();
  }, [open]);

  // Escape to close + lock page scroll while open.
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);

  const markRead = async (id) => {
    try {
      await markNotificationRead(id);
      setItems((prev) => prev.map((n) => (n.id === id ? { ...n, is_read: true } : n)));
      setUnreadBoth(Math.max(0, unread - 1));
    } catch { /* ignore */ }
  };

  const markAll = async () => {
    try {
      await markAllNotificationsRead();
      setItems((prev) => prev.map((n) => ({ ...n, is_read: true })));
      setUnreadBoth(0);
      toast.success('All marked as read');
    } catch { /* ignore */ }
  };

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            key="backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[70] bg-black/60"
            onClick={onClose}
          />
          <motion.aside
            key="panel"
            role="dialog"
            aria-modal="true"
            aria-label="Notifications"
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ type: 'spring', damping: 32, stiffness: 320 }}
            className="fixed right-0 top-0 z-[71] flex h-full w-full max-w-[400px] flex-col border-l border-white/[0.06] bg-dark-600 pt-safe pb-safe shadow-[-16px_0_40px_-12px_rgba(0,0,0,0.6)]"
          >
            {/* Header */}
            <div className="flex items-center gap-3 border-b border-white/[0.06] px-4 py-3.5">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-500/15">
                <FiBell className="h-[18px] w-[18px] text-blue-400" />
              </span>
              <div className="min-w-0 flex-1">
                <h2 className="text-base font-bold text-white">Notifications</h2>
                <p className="text-xs text-gray-400">{unread > 0 ? `${unread} unread` : 'All caught up'}</p>
              </div>
              {unread > 0 && (
                <button
                  onClick={markAll}
                  className="flex h-8 items-center gap-1.5 rounded-xl bg-accent/10 px-2.5 text-xs font-semibold text-accent hover:bg-accent/20"
                >
                  <FiCheckCircle className="h-3.5 w-3.5" /> Mark all read
                </button>
              )}
              <button
                onClick={onClose}
                aria-label="Close notifications"
                className="flex h-9 w-9 items-center justify-center rounded-xl text-gray-400 hover:bg-white/5 hover:text-white"
              >
                <FiX className="h-5 w-5" />
              </button>
            </div>

            {/* List */}
            <div className="flex-1 overflow-y-auto px-3 py-3">
              {loading && items.length === 0 ? (
                <div className="flex justify-center py-16">
                  <div className="h-8 w-8 animate-spin rounded-full border-2 border-accent border-t-transparent" />
                </div>
              ) : items.length === 0 ? (
                <div className="relative isolate py-20 text-center">
                  <BrandWatermark />
                  <span className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-white/5">
                    <FiBell className="h-7 w-7 text-gray-600" />
                  </span>
                  <p className="font-semibold text-white">No notifications yet</p>
                  <p className="mt-1 text-sm text-gray-500">We'll let you know when something happens.</p>
                </div>
              ) : (
                <div className="space-y-2">
                  {items.map((n) => {
                    const config = TYPE_CONFIG[n.type] || TYPE_CONFIG.personal;
                    const Icon = config.icon;
                    return (
                      <div
                        key={n.id}
                        onClick={() => !n.is_read && markRead(n.id)}
                        className={`flex cursor-pointer items-start gap-3 rounded-2xl border p-3 transition-colors ${
                          n.is_read ? 'border-transparent bg-white/[0.02]' : 'border-white/10 bg-white/[0.05] hover:border-white/20'
                        }`}
                      >
                        <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${config.bg}`}>
                          <Icon className={`h-4 w-4 ${config.color}`} />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <p className={`truncate text-sm font-semibold ${n.is_read ? 'text-gray-400' : 'text-white'}`}>
                              {rewriteAmounts(n.title)}
                            </p>
                            {!n.is_read && <span className="h-2 w-2 shrink-0 rounded-full bg-blue-400" />}
                          </div>
                          <p className={`mt-0.5 text-xs leading-relaxed ${n.is_read ? 'text-gray-500' : 'text-gray-300'}`}>
                            {rewriteAmounts(n.message)}
                          </p>
                          <div className="mt-1.5 flex items-center gap-2">
                            <span className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${config.bg} ${config.color}`}>
                              {config.label}
                            </span>
                            {n.created_at && <span className="text-[10px] text-gray-500">{formatTime(n.created_at)}</span>}
                          </div>
                        </div>
                        {!n.is_read && (
                          <button
                            onClick={(e) => { e.stopPropagation(); markRead(n.id); }}
                            title="Mark as read"
                            className="shrink-0 rounded-lg p-1.5 text-gray-500 hover:bg-accent/10 hover:text-accent"
                          >
                            <FiCheck className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    );
                  })}

                  {page < totalPages && (
                    <button
                      onClick={() => load(page + 1)}
                      disabled={loading}
                      className="mt-1 flex h-10 w-full items-center justify-center rounded-2xl bg-white/5 text-sm font-semibold text-gray-300 hover:bg-white/10 hover:text-white disabled:opacity-50"
                    >
                      {loading ? 'Loading…' : 'Load more'}
                    </button>
                  )}
                </div>
              )}
            </div>
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}
