import axios from 'axios';
import { inc as loadInc, dec as loadDec } from '../utils/loadingTracker';

const API_URL = import.meta.env.VITE_API_URL || '/api';

const api = axios.create({
  baseURL: API_URL,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Add token + bump the global in-flight counter. The counter is read by
// RouteLoader so the branded overlay stays up while pages fetch data.
// Set `config.silent = true` on background polling calls (e.g. unread
// counts, heartbeat) to skip the counter and avoid keeping the overlay
// permanently visible.
api.interceptors.request.use((config) => {
  const token = localStorage.getItem('token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  if (!config.silent) loadInc();
  return config;
});

// Decrement on both success and error so failures don't pin the overlay.
api.interceptors.response.use(
  (response) => {
    if (!response.config?.silent) loadDec();
    return response;
  },
  (error) => {
    if (!error.config?.silent) loadDec();
    const isAuthRoute = error.config?.url?.startsWith('/auth/');
    if (error.response?.status === 401 && localStorage.getItem('token') && !isAuthRoute) {
      localStorage.removeItem('token');
      window.location.href = '/login';
    }
    return Promise.reject(error);
  }
);

// Auth
export const login = ({ email, phone, password }) => api.post('/auth/login', { email, phone, password });
export const register = ({ username, email, phone, password, referralCode }) =>
  api.post('/auth/register', { username, email, phone, password, referral_code: referralCode });
export const getMe = () => api.get('/auth/me');

// Lottery
export const getCurrentDraw = () => api.get('/lottery/draw');
export const getUpcomingSession = () => api.get('/lottery/upcoming-session');
export const getNumbers = ({ limit = 20, offset = 0, search = '' } = {}) =>
  api.get(`/lottery/numbers?limit=${limit}&offset=${offset}&search=${encodeURIComponent(search)}`);
export const getNumberDetails = (number) => api.get(`/lottery/numbers/${number}`);
export const buyNumber = (number) => api.post(`/lottery/numbers/${number}/buy`);
export const voteForNumber = (number) => api.post(`/lottery/numbers/${number}/vote`, { action: 'vote' });
export const unvoteForNumber = (number) => api.post(`/lottery/numbers/${number}/vote`, { action: 'unvote' });
export const createOffer = (number, amount) => api.post(`/lottery/numbers/${number}/offer`, { amount });
export const getNumberOffers = (number) => api.get(`/lottery/numbers/${number}/offers`);
export const getMyNumbers = () => api.get('/lottery/my-numbers');
export const getMyVotes = () => api.get('/lottery/my-votes');
export const getOffers = () => api.get('/lottery/offers');
export const respondToOffer = (offerId, accept) => api.post(`/lottery/offers/${offerId}/respond`, { accept });
export const getDrawHistory = (page = 1, limit = 10) => api.get(`/lottery/history?page=${page}&limit=${limit}`);
export const getPrizePool = () => api.get('/lottery/prize-pool');
export const getRecentWinners = (limit = 10, page = 1) =>
  api.get(`/lottery/winners?limit=${limit}&page=${page}`);

// Tickets (matching system)
export const getTicketDetails = (ticketId) => api.get(`/lottery/tickets/${ticketId}`);
export const cashOutTicket = (ticketId) => api.post(`/lottery/tickets/${ticketId}/cashout`);
export const scheduleTicketCashout = (ticketId, matchedDigits) => api.post(`/lottery/tickets/${ticketId}/schedule-cashout`, { matchedDigits });

// Wallet
export const getWalletBalance = () => api.get('/wallet/balance');
// Wallet analytics for one period: days = 7 | 30 | 90 | all
export const getWalletAnalytics = (days = '30') => api.get(`/wallet/analytics?days=${days}`);
export const getTransactions = (page = 1, limit = 100) =>
  api.get(`/wallet/transactions?page=${page}&limit=${limit}`);
export const withdraw = (amount) => api.post('/wallet/withdraw', { amount });

// Payment Methods
export const getPaymentMethods = () => api.get('/wallet/payment-methods');
export const addUpiMethod = (upi_id, label) => api.post('/wallet/payment-methods/upi', { upi_id, label });
export const addCryptoMethod = (wallet_address, wallet_type, label) =>
  api.post('/wallet/payment-methods/crypto', { wallet_address, wallet_type, label });
export const addBankMethod = (data) => api.post('/wallet/payment-methods/bank', data);
export const setPrimaryPaymentMethod = (id) => api.put(`/wallet/payment-methods/${id}/primary`);
export const deletePaymentMethod = (id) => api.delete(`/wallet/payment-methods/${id}`);

// Deposits (manual, amount-based). The Idempotency-Key makes a retried submit
// (double tap, flaky network) return the same deposit instead of a second one.
export const getDepositConfig = () => api.get('/wallet/deposit-config');
export const submitDeposit = ({ amount, paymentMethod, paymentAccountId, paymentReference }, idempotencyKey) =>
  api.post(
    '/wallet/deposit',
    {
      amount,
      payment_method: paymentMethod,
      payment_account_id: paymentAccountId || null,
      payment_reference: paymentReference,
    },
    idempotencyKey ? { headers: { 'Idempotency-Key': idempotencyKey } } : undefined
  );
export const getMyDeposits = (page = 1) => api.get(`/wallet/deposits?page=${page}`);
export const cancelDeposit = (id) => api.post(`/wallet/deposits/${id}/cancel`);

// Withdrawals
export const getWithdrawals = (page = 1) => api.get(`/wallet/withdrawals?page=${page}`);
export const requestWithdrawal = (amount, payment_method_id, password) =>
  api.post('/wallet/withdraw-request', { amount, payment_method_id, password });

// Referral / Promote
export const generateReferralCode = () => api.post('/referral/generate-code');
export const getReferralStats = () => api.get('/referral/stats');
export const getReferralList = () => api.get('/referral/list');

// User Profile
export const getUserProfile = () => api.get('/users/me/profile');
export const getUserActivity = (page = 1, limit = 20, type = null) => {
  const params = new URLSearchParams({ page, limit });
  if (type) params.set('type', type);
  return api.get(`/users/activity?${params.toString()}`);
};
// User Transfers (P2P)
export const searchUsers = (query) => api.get(`/users/search?q=${encodeURIComponent(query)}`);
export const transferZynk = (recipientId, amount, note = '') =>
  api.post('/wallet/transfer', { recipient_id: recipientId, amount, note });
export const getTransferHistory = (page = 1, type = '') =>
  api.get(`/wallet/transfers?page=${page}${type ? `&type=${type}` : ''}`);

// Admin
export const getAdminDashboard = () => api.get('/admin/dashboard');
export const getAdminUsers = (page = 1, limit = 20) => api.get(`/admin/users?page=${page}&limit=${limit}`);
export const addUserBalance = (userId, amount) => api.post(`/admin/users/${userId}/balance`, { amount });
export const getAdminDraws = (page = 1, limit = 20) => api.get(`/admin/draws?page=${page}&limit=${limit}`);
export const getCurrentAdminDraw = () => api.get('/admin/draws/current');
export const triggerNewDraw = () => api.post('/admin/draws/trigger-new');
export const triggerCompleteDraw = () => api.post('/admin/draws/trigger-complete');
export const revealNextDigit = () => api.post('/admin/draws/reveal-next');
export const setWinningNumber = (winningNumber) => api.post('/admin/draws/set-number', { winningNumber });
export const getDrawWinners = (periodId) => api.get(`/admin/draws/${periodId}/winners`);
export const getAdminWinners = (page = 1, limit = 20, status = '') => api.get(`/admin/winners?page=${page}&limit=${limit}${status ? `&status=${status}` : ''}`);
export const approveWinner = (id) => api.post(`/admin/winners/${id}/approve`);
export const rejectWinner = (id) => api.post(`/admin/winners/${id}/reject`);
export const approveAllDrawWinners = (periodId) => api.post(`/admin/draws/${periodId}/approve-all`);

// SMM panel config (views/reactions auto-orders)
export const getSmmPanel = () => api.get('/admin/smm-queue/panel-config');
export const saveSmmPanel = (config) =>
  api.put('/admin/smm-queue/panel-config', { config });

// Roles & Access (RBAC)
export const getAdminRoles = () => api.get('/admin/roles');
export const getAdminRoleModules = () => api.get('/admin/roles/modules');
export const createAdminRole = (name, permissions) => api.post('/admin/roles', { name, permissions });
export const updateAdminRole = (id, name, permissions) => api.put(`/admin/roles/${id}`, { name, permissions });
export const deleteAdminRole = (id) => api.delete(`/admin/roles/${id}`);
export const getRoleAdmins = () => api.get('/admin/roles/admins');
export const assignAdminRole = (userId, adminRoleId) => api.put(`/admin/roles/admins/${userId}`, { adminRoleId });

export const getAdminNumbers = (page = 1, limit = 50) => api.get(`/admin/numbers?page=${page}&limit=${limit}`);
export const getAdminSettings = () => api.get('/admin/settings');
export const updateSetting = (key, value) => api.put(`/admin/settings/${key}`, { value });
export const getAdminTransactions = (page = 1, limit = 50, type = '') =>
  api.get(`/admin/transactions?page=${page}&limit=${limit}${type ? `&type=${type}` : ''}`);

// Admin Withdrawals
export const getAdminWithdrawals = (page = 1, status = '') =>
  api.get(`/admin/withdrawals?page=${page}${status ? `&status=${status}` : ''}`);
export const approveWithdrawal = (id, note) => api.post(`/admin/withdrawals/${id}/approve`, { note });
export const rejectWithdrawal = (id, note) => api.post(`/admin/withdrawals/${id}/reject`, { note });
export const completeWithdrawal = (id, note) => api.post(`/admin/withdrawals/${id}/complete`, { note });

// Admin deposits
export const approveDeposit = (id, note) => api.post(`/admin/deposits/${id}/approve`, { note });
export const rejectDeposit = (id, reason) => api.post(`/admin/deposits/${id}/reject`, { reason });
export const getDepositEvents = (id) => api.get(`/admin/deposits/${id}/events`);
// Deposit options (min, max, presets) shown on the user deposit screen
export const getAdminDepositOptions = () => api.get('/admin/payment-settings/deposit');
export const saveAdminDepositOptions = (data) => api.put('/admin/payment-settings/deposit', data);

// Admin Payment Accounts
export const getAdminPaymentAccounts = () => api.get('/admin/payment-accounts');
export const getAdminPaymentAccount = (id) => api.get(`/admin/payment-accounts/${id}`);
export const createPaymentAccount = (data) => api.post('/admin/payment-accounts', data);
export const updatePaymentAccount = (id, data) => api.put(`/admin/payment-accounts/${id}`, data);
export const deletePaymentAccount = (id) => api.delete(`/admin/payment-accounts/${id}`);
export const togglePaymentAccount = (id) => api.post(`/admin/payment-accounts/${id}/toggle`);
export const resetDailyUsage = () => api.post('/admin/payment-accounts/reset-daily');

// Support Chat - User
export const getSupportConversation = () => api.get('/support/conversation');
export const sendSupportMessage = (message) => api.post('/support/message', { message });
export const markSupportRead = () => api.post('/support/read');
export const getSupportUnread = () => api.get('/support/unread');

// Support Chat - Admin
export const getAdminConversations = (status = '', limit = 50, offset = 0) =>
  api.get(`/support/admin/conversations?limit=${limit}&offset=${offset}${status ? `&status=${status}` : ''}`);
export const getAdminConversationMessages = (id, limit = 50, offset = 0) =>
  api.get(`/support/admin/conversations/${id}/messages?limit=${limit}&offset=${offset}`);
export const sendAdminSupportMessage = (conversationId, message) =>
  api.post(`/support/admin/conversations/${conversationId}/message`, { message });
export const markAdminSupportRead = (conversationId) =>
  api.post(`/support/admin/conversations/${conversationId}/read`);
export const updateConversationStatus = (conversationId, status) =>
  api.put(`/support/admin/conversations/${conversationId}/status`, { status });
export const getAdminSupportUnread = () => api.get('/support/admin/unread');

// Games
export const playCoinFlip = (amount, prediction) => api.post('/games/coin-flip', { amount, prediction });
export const playDiceRoll = (amount, prediction) => api.post('/games/dice-roll', { amount, prediction });
export const playLuckySpin = (amount) => api.post('/games/lucky-spin', { amount });
export const playLimbo = (amount, target) => api.post('/games/limbo', { amount, target });
export const playBalloonPop = (amount, cashoutMultiplier) => api.post('/games/balloon-pop', { amount, cashoutMultiplier });
export const playArrowRoulette = (amount) => api.post('/games/arrow-roulette', { amount });
export const playEggHatch = (amount) => api.post('/games/egg-hatch', { amount });
// Mutka King (round-based 60s server-authoritative, 4 parallel types 1c..4c)
// Options Trade: the live price comes over the "options" socket room; trades go over REST.
export const placeOptionsTrade = ({ direction, amount, duration }) => api.post('/games/options/trade', { direction, amount, duration }, { silent: true });
export const getMyOptionsTrades = (limit = 30) => api.get(`/games/options/my-trades?limit=${limit}`);

// Sky Jet (crash game) — live round events come over the "crash" socket room.
export const placeCrashBet = ({ amount, autoCashout, slot }) => api.post('/games/crash/bet', { amount, autoCashout, slot }, { silent: true });
export const cancelCrashBet = (betId) => api.post('/games/crash/cancel', { betId }, { silent: true });
export const crashCashout = (betId) => api.post('/games/crash/cashout', { betId }, { silent: true });
export const getCrashMyBets = (limit = 20) => api.get(`/games/crash/my-bets?limit=${limit}`);
export const getCrashRound = (roundId) => api.get(`/games/crash/round/${roundId}`);

// Live Casino: Roulette — round events come over the "roulette" socket room.
export const placeRouletteBets = (roundId, bets) => api.post('/games/roulette/bet', { roundId, bets }, { silent: true });
export const undoRouletteBet = (roundId, bets) => api.post('/games/roulette/undo', { roundId, bets }, { silent: true });
export const clearRouletteBets = (roundId) => api.post('/games/roulette/clear', { roundId }, { silent: true });
export const getRouletteMyRounds = (limit = 30) => api.get(`/games/roulette/my-rounds?limit=${limit}`);
export const getRouletteRound = (roundId) => api.get(`/games/roulette/round/${roundId}`);

// Live Casino: Jewels slot (each spin drawn and settled by the server)
export const spinJewels = (amount, free = false) => api.post('/games/jewels/spin', { amount, free });
export const getJewelsState = () => api.get('/games/jewels/state');

// Live Casino tables share one API shape: /games/<key>/bet | undo | clear | my-rounds | round/:id
export const liveTableApi = (key) => ({
  place: (roundId, bets) => api.post(`/games/${key}/bet`, { roundId, bets }, { silent: true }),
  undo: (roundId, bets) => api.post(`/games/${key}/undo`, { roundId, bets }, { silent: true }),
  clear: (roundId) => api.post(`/games/${key}/clear`, { roundId }, { silent: true }),
  myRounds: (limit = 30) => api.get(`/games/${key}/my-rounds?limit=${limit}`),
  round: (roundId) => api.get(`/games/${key}/round/${roundId}`),
});

export const getMutkaKingState = () => api.get('/games/mutka-king/state');
export const placeMutkaKingBet = (bet) => api.post('/games/mutka-king/bet', bet);
export const getMutkaKingHistory = (page = 1, limit = 20, cardCountType = null) => {
  const t = cardCountType ? `&type=${cardCountType}` : '';
  return api.get(`/games/mutka-king/history?page=${page}&limit=${limit}${t}`);
};
export const getMutkaKingMyBets = (limit = 20, cardCountType = null) => {
  const t = cardCountType ? `&type=${cardCountType}` : '';
  return api.get(`/games/mutka-king/my-bets?limit=${limit}${t}`);
};
// UNO King (round-based 60s server-authoritative, 4 parallel types 1c..4c)
export const getUnoKingState = () => api.get('/games/uno-king/state');
export const placeUnoKingBet = (bet) => api.post('/games/uno-king/bet', bet);
export const getUnoKingHistory = (page = 1, limit = 20, cardCountType = null) => {
  const t = cardCountType ? `&type=${cardCountType}` : '';
  return api.get(`/games/uno-king/history?page=${page}&limit=${limit}${t}`);
};
export const getUnoKingMyBets = (limit = 20, cardCountType = null) => {
  const t = cardCountType ? `&type=${cardCountType}` : '';
  return api.get(`/games/uno-king/my-bets?limit=${limit}${t}`);
};
export const getGameHistory = (page = 1, limit = 20, game_type = '') =>
  api.get(`/games/history?page=${page}&limit=${limit}${game_type ? `&game_type=${game_type}` : ''}`);
export const getGameStats = () => api.get('/games/stats');

// Activity Config
export const refreshActivityConfig = () => api.post('/admin/activity-config/refresh');
export const getRecentActivities = () => api.get('/activities/recent');

// Notifications
export const getNotifications = (page = 1) => api.get(`/notifications?page=${page}`);
export const getUnreadCount = () => api.get('/notifications/unread-count');
export const markNotificationRead = (id) => api.post(`/notifications/${id}/read`);
export const markAllNotificationsRead = () => api.post('/notifications/read-all');
export const adminCreateNotification = (data) => api.post('/notifications/admin/create', data);
export const adminGetNotifications = (page = 1) => api.get(`/notifications/admin/all?page=${page}`);

// Admin Analytics / Tracking
export const getTrackingDashboard = (days = 30) => api.get(`/admin/tracking/dashboard?days=${days}`);
export const getTrackingEvents = (page = 1, limit = 50, filters = {}) => {
  const params = new URLSearchParams({ page, limit, ...filters });
  return api.get(`/admin/tracking/events?${params}`);
};
export const getTrackingSessions = (page = 1, limit = 50) => api.get(`/admin/tracking/sessions?page=${page}&limit=${limit}`);
export const getUserTracking = (userId, page = 1) => api.get(`/admin/tracking/user/${userId}?page=${page}`);
export const getPageAnalytics = (days = 30) => api.get(`/admin/tracking/pages?days=${days}`);
export const getRealtimeStats = () => api.get('/admin/tracking/realtime');
export const getEventBreakdown = (days = 30) => api.get(`/admin/tracking/event-breakdown?days=${days}`);
export const getTopClicks = (days = 30) => api.get(`/admin/tracking/top-clicks?days=${days}`);
export const getScrollStats = (days = 30) => api.get(`/admin/tracking/scroll-stats?days=${days}`);
export const getUserTrackingSummary = (userId) => api.get(`/admin/tracking/user/${userId}/summary`);

// Social / floating links
export const getSocialLinks = () => api.get('/lottery/social-links');
export const adminGetSocialLinks = () => api.get('/admin/social-links');
export const adminCreateSocialLink = (data) => api.post('/admin/social-links', data);
export const adminUpdateSocialLink = (id, data) => api.put(`/admin/social-links/${id}`, data);
export const adminDeleteSocialLink = (id) => api.delete(`/admin/social-links/${id}`);

// Banners (home page carousel)
export const getBanners = () => api.get('/lottery/banners');
export const adminGetBanners = () => api.get('/admin/banners');
export const adminCreateBanner = (data) => api.post('/admin/banners', data);
export const adminUpdateBanner = (id, data) => api.put(`/admin/banners/${id}`, data);
export const adminDeleteBanner = (id) => api.delete(`/admin/banners/${id}`);
export const adminUploadBannerImage = (file) => {
  const fd = new FormData();
  fd.append('image', file);
  return api.post('/admin/upload/banner', fd, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });
};

// Media library (images/videos)
export const adminGetMedia = (type) => api.get('/admin/media', { params: type ? { type } : {} });
export const adminUploadMedia = (file, title, onUploadProgress) => {
  const fd = new FormData();
  if (title) fd.append('title', title);
  fd.append('file', file);
  return api.post('/admin/media', fd, {
    headers: { 'Content-Type': 'multipart/form-data' },
    timeout: 0,
    onUploadProgress,
  });
};
export const adminUpdateMedia = (id, data) => api.put(`/admin/media/${id}`, data);
export const adminDeleteMedia = (id) => api.delete(`/admin/media/${id}`);

// Third Party Games — public list (Games page) + admin CRUD. Images reuse the
// shared banner upload endpoint (adminUploadBannerImage).
export const getThirdPartyGames = () => api.get('/lottery/third-party-games');
export const adminGetThirdPartyGames = () => api.get('/admin/third-party');
export const adminCreateThirdPartyGame = (data) => api.post('/admin/third-party', data);
export const adminUpdateThirdPartyGame = (id, data) => api.put(`/admin/third-party/${id}`, data);
export const adminDeleteThirdPartyGame = (id) => api.delete(`/admin/third-party/${id}`);

// Admin dashboards
export const adminGetDepositsDashboard = (range = 'today') => api.get(`/admin/deposits/dashboard?range=${encodeURIComponent(range)}`);
export const adminGetUsersDashboard = (range = 'today') => api.get(`/admin/users/dashboard?range=${encodeURIComponent(range)}`);
export const adminGetSiteTrafficDashboard = (range = 'today') => api.get(`/admin/site-traffic/dashboard?range=${encodeURIComponent(range)}`);

// Bonus module
export const getBonusStatus = () => api.get('/bonuses/status');
// type: daily | weekly | monthly | cashback | reload | milestone (ref = wager threshold)
export const claimBonus = (type, ref) => api.post('/bonuses/claim', ref != null ? { type, ref } : { type });

// Admin user freeze
export const freezeUser = (id, note) => api.post(`/admin/users/${id}/freeze`, { note });
export const unfreezeUser = (id) => api.post(`/admin/users/${id}/unfreeze`);
export const forceLogoutUser = (id) => api.post(`/admin/users/${id}/force-logout`);
// Assign an admin role to a user (promotes to admin); adminRoleId=null demotes. Super-only.
export const assignUserRole = (id, adminRoleId) => api.post(`/admin/users/${id}/role`, { adminRoleId });
// Reset a user's password; revokes all their existing sessions.
export const resetUserPassword = (id, newPassword) => api.post(`/admin/users/${id}/password`, { newPassword });
export const getUserDetails = (id) => api.get(`/admin/users/${id}/details`);
export const deleteUserDeposit = (userId, depositId) => api.delete(`/admin/users/${userId}/deposits/${depositId}`);

// Admin SMM queue
export const getAdminSmmQueue = ({ page = 1, limit = 50, status = '', context = '' } = {}) => {
  const params = new URLSearchParams({ page, limit });
  if (status) params.set('status', status);
  if (context) params.set('context', context);
  return api.get(`/admin/smm-queue?${params.toString()}`);
};
export const getAdminSmmQueueStats = () => api.get('/admin/smm-queue/stats');
export const retryAdminSmmQueueRow = (id) => api.post(`/admin/smm-queue/${id}/retry`);
export const deleteAdminSmmQueueRow = (id) => api.delete(`/admin/smm-queue/${id}`);
export const clearDoneAdminSmmQueue = () => api.post('/admin/smm-queue/clear-done');
export const getSmmWebhookMaster = () => api.get('/admin/smm-queue/webhook-master');
export const setSmmWebhookMaster = (enabled) =>
  api.put('/admin/smm-queue/webhook-master', { enabled });
export const getSmmWebhookConfig = () => api.get('/admin/smm-queue/webhook-config');
export const saveSmmWebhookConfig = (config) =>
  api.put('/admin/smm-queue/webhook-config', { config });

export default api;
