const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const dotenv = require('dotenv');
const path = require('path');
const jwt = require('jsonwebtoken');
const rateLimit = require('express-rate-limit');

const fs = require('fs');
// Env: server/.env.db (DB credentials, written by `newdb` on the VPS) and
// server/.env (everything else). Values already set in the process — e.g. by
// systemd EnvironmentFile= — are never overridden.
const serverDir = path.resolve(__dirname, '..');
for (const f of ['.env.db', '.env']) {
  const p = path.join(serverDir, f);
  if (fs.existsSync(p)) dotenv.config({ path: p });
}

const db = require('./config/database');
const ensureRbacSchema = require('./utils/ensureRbacSchema');
const ensureTokenVersionSchema = require('./utils/ensureTokenVersionSchema');
const ensureThirdPartySchema = require('./utils/ensureThirdPartySchema');
const ensureMediaSchema = require('./utils/ensureMediaSchema');
const ensureDepositSchema = require('./utils/ensureDepositSchema');
const ensureBonusSchema = require('./utils/ensureBonusSchema');
const seedAdmin = require('./utils/seedAdmin');
const seedDemo = require('./utils/seedDemo');
const authRoutes = require('./routes/auth');
const adminRoutes = require('./routes/admin');
const lotteryRoutes = require('./routes/lottery');
const walletRoutes = require('./routes/wallet');
const usersRoutes = require('./routes/users');
const supportRoutes = require('./routes/support');
const LotteryService = require('./services/lotteryService');
const CronService = require('./services/cronService');
const TicketService = require('./services/ticketService');
const SupportService = require('./services/supportService');
const ReferralService = require('./services/referralService');
const ActivityService = require('./services/activityService');
const GameService = require('./services/gameService');
const MutkaKingService = require('./services/mutkaKingService');
const UnoKingService = require('./services/unoKingService');
const CrashService = require('./services/crashService');
const OptionsService = require('./services/optionsService');
const RouletteService = require('./services/rouletteService');
const BigSixService = require('./services/bigsixService');
const JewelsService = require('./services/jewelsService');
const NotificationService = require('./services/notificationService');
const BonusService = require('./services/bonusService');
const DepositService = require('./services/depositService');
const referralRoutes = require('./routes/referral');
const bonusRoutes = require('./routes/bonuses');
const gameRoutes = require('./routes/games');
const notificationRoutes = require('./routes/notifications');
const TrackingService = require('./services/trackingService');
const SmmPanelService = require('./services/smmPanelService');
const SmmQueueService = require('./services/smmQueueService');
const TelegramDashService = require('./services/telegramDashService');
const trackingRoutes = require('./routes/tracking');
const telegramRoutes = require('./routes/telegram');
const prerenderMiddleware = require('./middleware/prerender');

const app = express();
app.set('trust proxy', 1);
const server = http.createServer(app);
const PORT = process.env.PORT || 5000;
// Bind to loopback only; nginx is the public entry point.
const HOST = process.env.HOST || '127.0.0.1';

const allowedOrigins = process.env.ALLOWED_ORIGINS
  ? process.env.ALLOWED_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean)
  : ['http://localhost', 'http://localhost:3000', 'http://localhost:3001'];

const appDomain = process.env.APP_DOMAIN;

// In dev, allow everything. In prod, allow:
//   - exact match against ALLOWED_ORIGINS
//   - the APP_DOMAIN apex and any subdomain of it.
const isOriginAllowed = (origin) => {
  if (!origin) return true; // same-origin / non-browser requests
  if (process.env.NODE_ENV !== 'production') return true;
  if (allowedOrigins.includes(origin)) return true;
  if (appDomain) {
    try {
      const host = new URL(origin).hostname;
      if (host === appDomain || host.endsWith(`.${appDomain}`)) return true;
    } catch (_) { /* malformed origin */ }
  }
  return false;
};

// Socket.io setup
const io = new Server(server, {
  cors: {
    origin: (origin, cb) => cb(isOriginAllowed(origin) ? null : new Error('Not allowed'), isOriginAllowed(origin)),
    methods: ['GET', 'POST'],
    credentials: true
  }
});

// Initialize services
const ticketService = new TicketService(io);
const lotteryService = new LotteryService(io, ticketService);
const cronService = new CronService(io, ticketService);
const telegramDashService = new TelegramDashService();
const supportService = new SupportService(io, telegramDashService);
const referralService = new ReferralService();
const activityService = new ActivityService(io);
const gameService = new GameService(io);
const mutkaKingService = new MutkaKingService(io);
const unoKingService = new UnoKingService(io);
const crashService = new CrashService(io);
const optionsService = new OptionsService(io);
const rouletteService = new RouletteService(io);
const bigsixService = new BigSixService(io);
const jewelsService = new JewelsService(io);
// Live Casino tables: socket room / REST path → service
const LIVE_TABLES = { roulette: rouletteService, bigsix: bigsixService };
const notificationService = new NotificationService(io);
const bonusService = new BonusService();
const depositService = new DepositService(io);
const trackingService = new TrackingService(io);
const smmPanelService = new SmmPanelService();
const smmQueueService = new SmmQueueService();

// Wire up cross-service dependencies
lotteryService.setTicketService(ticketService);
lotteryService.setCronService(cronService);
lotteryService.setReferralService(referralService);
ticketService.setReferralService(referralService);
cronService.setTrackingService(trackingService);
// SMM order queue — every Telegram post enqueues a row instead of calling
// the panel synchronously. The worker pulls rows one at a time with a
// 10–20 s gap so cheap panels don't get burst-throttled.
smmQueueService.setSmmPanelService(smmPanelService);
smmQueueService.start();

app.set('ticketService', ticketService);
app.set('lotteryService', lotteryService);
app.set('cronService', cronService);
app.set('supportService', supportService);
app.set('referralService', referralService);
app.set('activityService', activityService);
app.set('gameService', gameService);
app.set('mutkaKingService', mutkaKingService);
app.set('unoKingService', unoKingService);
app.set('crashService', crashService);
app.set('optionsService', optionsService);
app.set('rouletteService', rouletteService);
app.set('bigsixService', bigsixService);
app.set('jewelsService', jewelsService);
app.set('notificationService', notificationService);
app.set('bonusService', bonusService);
app.set('trackingService', trackingService);
app.set('smmPanelService', smmPanelService);
app.set('smmQueueService', smmQueueService);
app.set('telegramDashService', telegramDashService);
app.set('depositService', depositService);
depositService.setDeps({ referralService, bonusService, notificationService, telegramDashService });
app.set('io', io);

// Socket authentication middleware
io.use((socket, next) => {
  const token = socket.handshake.auth.token;
  if (token) {
    try {
      const decoded = jwt.verify(token, process.env.JWT_SECRET || require('./middleware/auth').JWT_SECRET);
      socket.userId = decoded.userId;
      socket.join(`user:${decoded.userId}`);
    } catch (err) {
      // Anonymous connection allowed
    }
  }
  next();
});

// Socket connection handler
io.on('connection', (socket) => {
  console.log(`Client connected: ${socket.id}${socket.userId ? ` (User: ${socket.userId})` : ''}`);

  // Send current draw status on connect
  cronService.getCurrentDraw().then(draw => {
    socket.emit('draw:status', draw);
  });

  // Send current Mutka King round state per type on connect
  const mutkaStates = mutkaKingService.getAllRoundStates();
  for (const t of Object.keys(mutkaStates)) {
    const s = mutkaStates[t];
    if (s) socket.emit('mutka:round:state', s);
  }

  // Send current UNO King round state per type on connect
  const unoStates = unoKingService.getAllRoundStates();
  for (const t of Object.keys(unoStates)) {
    const s = unoStates[t];
    if (s) socket.emit('uno:round:state', s);
  }

  // Sky Jet (crash game): only clients on the game page join the room, so
  // round events and bet-list snapshots never go to everyone else.
  socket.on('crash:join', () => {
    socket.join('crash');
    socket.emit('crash:state', crashService.getState(socket.userId || null));
  });

  socket.on('crash:leave', () => {
    socket.leave('crash');
  });

  // Options Trade: the live price feed goes only to clients on the page.
  socket.on('options:join', () => {
    socket.join('options');
    socket.emit('options:state', optionsService.getState(socket.userId || null));
  });

  // Live Casino tables: round events + table snapshots go only to clients on the game page.
  for (const [key, svc] of Object.entries(LIVE_TABLES)) {
    socket.on(`${key}:join`, () => {
      socket.join(key);
      socket.emit(`${key}:state`, svc.getState(socket.userId || null));
    });
    socket.on(`${key}:leave`, () => {
      socket.leave(key);
    });
  }

  socket.on('options:leave', () => {
    socket.leave('options');
  });

  // Join number room for live updates
  socket.on('number:subscribe', (number) => {
    socket.join(`number:${number}`);
  });

  socket.on('number:unsubscribe', (number) => {
    socket.leave(`number:${number}`);
  });

  // Support chat - admin joins support room
  socket.on('support:joinAdmin', () => {
    socket.join('support:admin');
    console.log(`Admin ${socket.userId} joined support room`);
  });

  socket.on('support:leaveAdmin', () => {
    socket.leave('support:admin');
    console.log(`Admin ${socket.userId} left support room`);
  });

  // Order management - admin joins order room for real-time notifications
  socket.on('order:joinAdmin', () => {
    socket.join('order:admin');
    console.log(`Admin ${socket.userId} joined order room`);
  });

  socket.on('order:leaveAdmin', () => {
    socket.leave('order:admin');
    console.log(`Admin ${socket.userId} left order room`);
  });

  socket.on('disconnect', () => {
    console.log(`Client disconnected: ${socket.id}`);
  });
});

// Middleware
// crossOriginResourcePolicy: 'cross-origin' is required so subdomain pages
// (e.g. tzenpro.lootmarket.store) can read responses from the apex API
// without being blocked by ERR_BLOCKED_BY_RESPONSE.NotSameOrigin (CORB).
app.use(helmet({
  crossOriginResourcePolicy: { policy: 'cross-origin' }
}));
// Media library files: only embeddable from our own sites (see mediaGuard).
// Mounted before the global CORS middleware on purpose: mediaGuard does its own
// origin check/CORS so custom-domain sites using the HLS player (XHR) work too.
app.use('/uploads/media', require('./middleware/mediaGuard'), express.static(path.join(__dirname, '..', 'uploads', 'media'), {
  fallthrough: false,
}));

app.use(cors({
  origin: (origin, cb) => {
    if (isOriginAllowed(origin)) return cb(null, true);
    return cb(new Error('Not allowed by CORS'));
  },
  credentials: true
}));
app.use(morgan('dev'));

app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Serve uploaded images (banners, etc.)
app.use('/uploads', express.static(path.join(__dirname, '..', 'uploads'), {
  maxAge: '7d',
  fallthrough: true,
}));

// Rate limiters
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: process.env.NODE_ENV === 'production' ? 70 : 150, // strict in prod, relaxed in dev
  message: { success: false, message: 'Too many attempts. Please try again later.' },
  standardHeaders: true,
  legacyHeaders: false,
});

const gameLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 60, // 60 bets per minute
  message: { success: false, message: 'Too many requests. Slow down.' },
  standardHeaders: true,
  legacyHeaders: false,
  // Live table chips are many small requests per round: they have their own limiter below.
  skip: (req) => req.path.startsWith('/roulette/') || req.path.startsWith('/bigsix/'),
});

// Live tables (roulette, Big Six): chips are batched by the client (one request per burst of taps),
// but a busy player still sends several per round.
const liveTableLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 180,
  message: { success: false, message: 'Too many requests. Slow down.' },
  standardHeaders: true,
  legacyHeaders: false,
});

const apiLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 120, // 120 requests per minute
  message: { success: false, message: 'Too many requests. Please slow down.' },
  standardHeaders: true,
  legacyHeaders: false,
});

// Routes
app.use('/api/auth', authLimiter, authRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/lottery', apiLimiter, lotteryRoutes);
app.use('/api/wallet', apiLimiter, walletRoutes);
app.use('/api/users', apiLimiter, usersRoutes);
app.use('/api/support', apiLimiter, supportRoutes);
app.use('/api/referral', apiLimiter, referralRoutes);
// Sky Jet fairness lookup is public (anyone can verify a finished round);
// registered before the auth-protected games router so it matches first.
app.get('/api/games/crash/round/:id', gameLimiter, async (req, res) => {
  try {
    res.json({ success: true, data: await crashService.getRound(parseInt(req.params.id, 10)) });
  } catch (error) {
    res.status(404).json({ success: false, message: error.message });
  }
});
// Live Casino fairness lookups are public too.
for (const [key, svc] of Object.entries(LIVE_TABLES)) {
  app.get(`/api/games/${key}/round/:id`, gameLimiter, async (req, res) => {
    try {
      res.json({ success: true, data: await svc.getRound(parseInt(req.params.id, 10)) });
    } catch (error) {
      res.status(404).json({ success: false, message: error.message });
    }
  });
  app.use(`/api/games/${key}`, liveTableLimiter);
}
app.use('/api/games', gameLimiter, gameRoutes);
app.use('/api/notifications', apiLimiter, notificationRoutes);
app.use('/api/bonuses', apiLimiter, bonusRoutes);
app.use('/api/tracking', apiLimiter, trackingRoutes);
// Telegram webhook: no auth/limiter — verified via secret-token header inside.
app.use('/api/telegram', telegramRoutes);

// Recent activities (public, no auth needed)
app.get('/api/activities/recent', (req, res) => {
  const activityService = req.app.get('activityService');
  res.json({ success: true, data: activityService?.getRecent() || [] });
});

// Prerender for social crawlers - serves page-specific OG meta tags
app.get('/api/og/*', prerenderMiddleware);

// Health check
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Error handling middleware
app.use((err, req, res, next) => {
  console.error(err.stack);
  res.status(500).json({
    success: false,
    message: process.env.NODE_ENV === 'production'
      ? 'Internal server error'
      : err.message
  });
});

// 404 handler
app.use((req, res) => {
  res.status(404).json({ success: false, message: 'Route not found' });
});

// Initialize database and start server
const startServer = async () => {
  try {
    await db.testConnection();
    console.log('Database connected successfully');

    // Ensure RBAC schema (admin_roles, users.admin_role_id, Super Admin role)
    await ensureRbacSchema();

    // Ensure token_version column + trigger (invalidate sessions on credential change)
    await ensureTokenVersionSchema();

    // Ensure third-party games catalog table
    await ensureThirdPartySchema();

    // Ensure media library table
    await ensureMediaSchema();

    // Ensure manual deposit schema (audit table, idempotency key, default amount options)
    await ensureDepositSchema();

    // Bonus types (cashback, reload, milestones): enum values, ref column, default settings
    await ensureBonusSchema();

    // Seed admin user if not exists
    await seedAdmin();

    // Seed demo data if not exists
    await seedDemo();

    // Start cron jobs for scheduled draws (loads config from DB first)
    await cronService.start();

    // Start live activity feed
    await activityService.start();

    // Start Mutka King 60-second round loop
    await mutkaKingService.start();

    // Start UNO King 60-second round loop
    await unoKingService.start();

    // Start Sky Jet crash rounds (never throws; logs and stays off if the
    // migration hasn't been applied yet)
    await crashService.start();

    // Start the Options Trade price feed (never throws; stays off without migration 074)
    await optionsService.start();

    // Start the Live Casino tables (never throw; each retries until its migration (076 / 077) exists)
    await rouletteService.start();
    await bigsixService.start();

    // Check if there's an active draw, if not create one (for dev/testing)
    const currentDraw = await cronService.getCurrentDraw();
    if (!currentDraw) {
      console.log('No active draw found, creating initial draw...');
      await cronService.triggerNewDraw();
    }

    server.listen(PORT, HOST, () => {
      console.log(`Server listening on http://${HOST}:${PORT} (API under /api)`);
    });
  } catch (error) {
    console.error('Failed to start server:', error);
    process.exit(1);
  }
};

startServer();
