const express = require('express');
const router = express.Router();
const { authenticateToken } = require('../middleware/auth');

// All game routes require auth
router.use(authenticateToken);

// Fire-and-forget tracking for game plays
router.use((req, res, next) => {
  if (req.method !== 'POST') return next();
  const originalJson = res.json.bind(res);
  res.json = (body) => {
    if (body?.success && body?.data?.game_type && !req.user?.is_admin) {
      const ts = req.app.get('trackingService');
      ts?.recordServerEvent(req.user?.id, null, 'game_play', {
        game_type: body.data.game_type,
        bet_amount: body.data.bet_amount,
        win_amount: body.data.win_amount,
        is_win: body.data.is_win,
      }).catch(() => {});
    }
    return originalJson(body);
  };
  next();
});

// Play coin flip
router.post('/coin-flip', async (req, res) => {
  try {
    const { amount, prediction } = req.body;

    if (!amount || !prediction) {
      return res.status(400).json({ success: false, message: 'Amount and prediction are required' });
    }

    const betAmount = parseFloat(amount);
    if (isNaN(betAmount) || betAmount <= 0) {
      return res.status(400).json({ success: false, message: 'Invalid bet amount' });
    }

    if (!['heads', 'tails'].includes(prediction)) {
      return res.status(400).json({ success: false, message: 'Prediction must be heads or tails' });
    }

    const gameService = req.app.get('gameService');
    const result = await gameService.playCoinFlip(req.user.id, betAmount, prediction);

    res.json({
      success: true,
      message: result.isWin ? `You won ${result.winAmount} Z!` : 'Better luck next time!',
      data: result
    });
  } catch (error) {
    console.error('Coin flip error:', error);
    res.status(400).json({ success: false, message: error.message });
  }
});

// Play dice roll
router.post('/dice-roll', async (req, res) => {
  try {
    const { amount, prediction } = req.body;

    if (!amount || prediction === undefined || prediction === null) {
      return res.status(400).json({ success: false, message: 'Amount and prediction are required' });
    }

    const betAmount = parseFloat(amount);
    if (isNaN(betAmount) || betAmount <= 0) {
      return res.status(400).json({ success: false, message: 'Invalid bet amount' });
    }

    const pred = parseInt(prediction);
    if (isNaN(pred) || pred < 1 || pred > 6) {
      return res.status(400).json({ success: false, message: 'Prediction must be 1-6' });
    }

    const gameService = req.app.get('gameService');
    const result = await gameService.playDiceRoll(req.user.id, betAmount, pred);

    res.json({
      success: true,
      message: result.isWin ? `You won ${result.winAmount} Z!` : 'Better luck next time!',
      data: result
    });
  } catch (error) {
    console.error('Dice roll error:', error);
    res.status(400).json({ success: false, message: error.message });
  }
});

// Play lucky spin
router.post('/lucky-spin', async (req, res) => {
  try {
    const { amount } = req.body;

    if (!amount) {
      return res.status(400).json({ success: false, message: 'Amount is required' });
    }

    const betAmount = parseFloat(amount);
    if (isNaN(betAmount) || betAmount <= 0) {
      return res.status(400).json({ success: false, message: 'Invalid bet amount' });
    }

    const gameService = req.app.get('gameService');
    const result = await gameService.playLuckySpin(req.user.id, betAmount);

    res.json({
      success: true,
      message: result.isWin ? `You won ${result.winAmount} Z!` : 'Better luck next time!',
      data: result
    });
  } catch (error) {
    console.error('Lucky spin error:', error);
    res.status(400).json({ success: false, message: error.message });
  }
});

// Play balloon pop
router.post('/balloon-pop', async (req, res) => {
  try {
    const { amount, cashoutMultiplier } = req.body;

    if (!amount || !cashoutMultiplier) {
      return res.status(400).json({ success: false, message: 'Amount and cashout target are required' });
    }

    const betAmount = parseFloat(amount);
    if (isNaN(betAmount) || betAmount <= 0) {
      return res.status(400).json({ success: false, message: 'Invalid bet amount' });
    }

    const target = parseFloat(cashoutMultiplier);
    if (isNaN(target) || target < 1.1 || target > 50) {
      return res.status(400).json({ success: false, message: 'Cashout target must be between 1.1x and 50x' });
    }

    const gameService = req.app.get('gameService');
    const result = await gameService.playBalloonPop(req.user.id, betAmount, target);

    res.json({
      success: true,
      message: result.isWin ? `You cashed out ${result.winAmount} Z!` : 'The balloon popped!',
      data: result
    });
  } catch (error) {
    console.error('Balloon pop error:', error);
    res.status(400).json({ success: false, message: error.message });
  }
});

// Play limbo
router.post('/limbo', async (req, res) => {
  try {
    const betAmount = parseFloat(req.body?.amount);
    const target = parseFloat(req.body?.target);
    if (!Number.isFinite(betAmount) || betAmount <= 0) {
      return res.status(400).json({ success: false, message: 'Invalid bet amount' });
    }
    if (!Number.isFinite(target)) {
      return res.status(400).json({ success: false, message: 'Pick a target multiplier' });
    }
    const gameService = req.app.get('gameService');
    const result = await gameService.playLimbo(req.user.id, betAmount, target);
    res.json({ success: true, data: result });
  } catch (error) {
    console.error('Limbo error:', error);
    res.status(400).json({ success: false, message: error.message });
  }
});

// Play arrow roulette
router.post('/arrow-roulette', async (req, res) => {
  try {
    const { amount } = req.body;

    if (!amount) {
      return res.status(400).json({ success: false, message: 'Amount is required' });
    }

    const betAmount = parseFloat(amount);
    if (isNaN(betAmount) || betAmount <= 0) {
      return res.status(400).json({ success: false, message: 'Invalid bet amount' });
    }

    const gameService = req.app.get('gameService');
    const result = await gameService.playArrowRoulette(req.user.id, betAmount);

    res.json({
      success: true,
      message: result.isWin ? `Hit ${result.result}! You won ${result.winAmount} Z!` : 'Missed the target!',
      data: result
    });
  } catch (error) {
    console.error('Arrow roulette error:', error);
    res.status(400).json({ success: false, message: error.message });
  }
});

// Play egg hatch
router.post('/egg-hatch', async (req, res) => {
  try {
    const { amount } = req.body;
    if (!amount) return res.status(400).json({ success: false, message: 'Amount is required' });

    const betAmount = parseFloat(amount);
    if (isNaN(betAmount) || betAmount <= 0) return res.status(400).json({ success: false, message: 'Invalid bet amount' });

    const gameService = req.app.get('gameService');
    const result = await gameService.playEggHatch(req.user.id, betAmount);

    res.json({
      success: true,
      message: result.isWin ? `You hatched ${result.result}! Won ${result.winAmount} Z!` : 'Empty egg!',
      data: result
    });
  } catch (error) {
    console.error('Egg hatch error:', error);
    res.status(400).json({ success: false, message: error.message });
  }
});

// ── Mutka King (server-authoritative 60s round-based 52-card lottery) ──

router.get('/mutka-king/state', async (req, res) => {
  try {
    const svc = req.app.get('mutkaKingService');
    res.json({
      success: true,
      data: {
        rounds: svc?.getAllRoundStates() || {},
        cardCountTypes: svc?.getCardCountTypes() || [1, 2, 3, 4],
        lanes: svc?.getLanes?.() || null,
        multipliers: svc?.getMultipliers() || null,
      },
    });
  } catch (error) {
    res.status(400).json({ success: false, message: error.message });
  }
});

router.post('/mutka-king/bet', async (req, res) => {
  try {
    const svc = req.app.get('mutkaKingService');
    if (!svc) return res.status(500).json({ success: false, message: 'Mutka King not running' });
    const result = await svc.placeBet(req.user.id, req.body || {});
    res.json({
      success: true,
      message: 'Bet placed',
      data: {
        ...result,
        game_type: 'mutka_king',
        bet_amount: result.amount,
      },
    });
  } catch (error) {
    console.error('[MUTKA] placeBet error:', error.message, '\n  payload:', JSON.stringify(req.body));
    res.status(400).json({ success: false, message: error.message });
  }
});

router.get('/mutka-king/history', async (req, res) => {
  try {
    const svc = req.app.get('mutkaKingService');
    const page = parseInt(req.query.page, 10) || 1;
    const limit = parseInt(req.query.limit, 10) || 20;
    const cardCountType = req.query.type ? parseInt(req.query.type, 10) : null;
    const data = svc
      ? await svc.getRoundHistory({ page, limit, cardCountType })
      : { items: [], page, limit, total: 0, totalPages: 1 };
    res.json({ success: true, data });
  } catch (error) {
    res.status(400).json({ success: false, message: error.message });
  }
});

router.get('/mutka-king/my-bets', async (req, res) => {
  try {
    const svc = req.app.get('mutkaKingService');
    const limit = parseInt(req.query.limit, 10) || 20;
    const cardCountType = req.query.type ? parseInt(req.query.type, 10) : null;
    const data = svc ? await svc.getMyBets(req.user.id, limit, cardCountType) : [];
    res.json({ success: true, data });
  } catch (error) {
    res.status(400).json({ success: false, message: error.message });
  }
});

// ── UNO King (server-authoritative 60s round-based 54-card UNO lottery) ──

router.get('/uno-king/state', async (req, res) => {
  try {
    const svc = req.app.get('unoKingService');
    res.json({
      success: true,
      data: {
        rounds: svc?.getAllRoundStates() || {},
        cardCountTypes: svc?.getCardCountTypes() || [1, 2, 3, 4],
        lanes: svc?.getLanes?.() || null,
        multipliers: svc?.getMultipliers() || null,
      },
    });
  } catch (error) {
    res.status(400).json({ success: false, message: error.message });
  }
});

router.post('/uno-king/bet', async (req, res) => {
  try {
    const svc = req.app.get('unoKingService');
    if (!svc) return res.status(500).json({ success: false, message: 'UNO King not running' });
    const result = await svc.placeBet(req.user.id, req.body || {});
    res.json({
      success: true,
      message: 'Bet placed',
      data: {
        ...result,
        game_type: 'uno_king',
        bet_amount: result.amount,
      },
    });
  } catch (error) {
    console.error('[UNO] placeBet error:', error.message, '\n  payload:', JSON.stringify(req.body));
    res.status(400).json({ success: false, message: error.message });
  }
});

router.get('/uno-king/history', async (req, res) => {
  try {
    const svc = req.app.get('unoKingService');
    const page = parseInt(req.query.page, 10) || 1;
    const limit = parseInt(req.query.limit, 10) || 20;
    const cardCountType = req.query.type ? parseInt(req.query.type, 10) : null;
    const data = svc
      ? await svc.getRoundHistory({ page, limit, cardCountType })
      : { items: [], page, limit, total: 0, totalPages: 1 };
    res.json({ success: true, data });
  } catch (error) {
    res.status(400).json({ success: false, message: error.message });
  }
});

router.get('/uno-king/my-bets', async (req, res) => {
  try {
    const svc = req.app.get('unoKingService');
    const limit = parseInt(req.query.limit, 10) || 20;
    const cardCountType = req.query.type ? parseInt(req.query.type, 10) : null;
    const data = svc ? await svc.getMyBets(req.user.id, limit, cardCountType) : [];
    res.json({ success: true, data });
  } catch (error) {
    res.status(400).json({ success: false, message: error.message });
  }
});

// Get game history
router.get('/history', async (req, res) => {
  try {
    const { page = 1, limit = 20, game_type } = req.query;
    const gameService = req.app.get('gameService');
    const data = await gameService.getHistory(req.user.id, game_type, parseInt(page), parseInt(limit));
    res.json({ success: true, data });
  } catch (error) {
    console.error('Game history error:', error);
    res.status(400).json({ success: false, message: error.message });
  }
});

// Get game stats
router.get('/stats', async (req, res) => {
  try {
    const gameService = req.app.get('gameService');
    const data = await gameService.getStats(req.user.id);
    res.json({ success: true, data });
  } catch (error) {
    console.error('Game stats error:', error);
    res.status(400).json({ success: false, message: error.message });
  }
});

// ── Sky Jet (crash game, server-authoritative; see services/crashService.js) ──
// Live round events arrive over the "crash" socket room; these endpoints carry
// player actions and history. Bet/cash-out stay on REST so authenticateToken's
// frozen-account and token-version checks apply.

const crashSvc = (req, res) => {
  const svc = req.app.get('crashService');
  if (!svc) res.status(503).json({ success: false, message: 'Sky Jet is not running' });
  return svc;
};

router.get('/crash/state', (req, res) => {
  const svc = crashSvc(req, res);
  if (!svc) return;
  res.json({ success: true, data: svc.getState(req.user.id) });
});

router.post('/crash/bet', async (req, res) => {
  const svc = crashSvc(req, res);
  if (!svc) return;
  try {
    const result = await svc.placeBet(req.user.id, req.body || {});
    res.json({ success: true, data: { ...result, game_type: 'crash', bet_amount: result.bet.amount } });
  } catch (error) {
    res.status(400).json({ success: false, message: error.message });
  }
});

router.post('/crash/cancel', async (req, res) => {
  const svc = crashSvc(req, res);
  if (!svc) return;
  try {
    res.json({ success: true, data: await svc.cancelBet(req.user.id, req.body?.betId) });
  } catch (error) {
    res.status(400).json({ success: false, message: error.message });
  }
});

router.post('/crash/cashout', async (req, res) => {
  const svc = crashSvc(req, res);
  if (!svc) return;
  try {
    res.json({ success: true, data: await svc.cashout(req.user.id, req.body?.betId) });
  } catch (error) {
    res.status(400).json({ success: false, message: error.message });
  }
});

router.get('/crash/my-bets', async (req, res) => {
  const svc = crashSvc(req, res);
  if (!svc) return;
  try {
    res.json({ success: true, data: await svc.getMyBets(req.user.id, req.query.limit) });
  } catch (error) {
    res.status(400).json({ success: false, message: error.message });
  }
});

// (GET /crash/round/:id is public — registered in index.js before this router.)

// ── Options Trade (server-authoritative price; see services/optionsService.js) ──
// The price streams over the "options" socket room; trades stay on REST so
// authenticateToken's frozen-account and token-version checks apply.
const optionsSvc = (req, res) => {
  const svc = req.app.get('optionsService');
  if (!svc) res.status(503).json({ success: false, message: 'Options Trade is not running' });
  return svc;
};

router.get('/options/state', (req, res) => {
  const svc = optionsSvc(req, res);
  if (!svc) return;
  res.json({ success: true, data: svc.getState(req.user.id) });
});

router.post('/options/trade', async (req, res) => {
  const svc = optionsSvc(req, res);
  if (!svc) return;
  try {
    res.json({ success: true, data: await svc.placeTrade(req.user.id, req.body || {}) });
  } catch (error) {
    res.status(400).json({ success: false, message: error.message });
  }
});

router.get('/options/my-trades', async (req, res) => {
  const svc = optionsSvc(req, res);
  if (!svc) return;
  try {
    res.json({ success: true, data: await svc.getMyTrades(req.user.id, req.query.limit) });
  } catch (error) {
    res.status(400).json({ success: false, message: error.message });
  }
});

// ── Live Casino tables (shared server-run rounds; see services/liveTableService.js) ──
// Round events arrive over each game's socket room; chips go over REST so
// authenticateToken's frozen-account and token-version checks apply.
// (GET /<game>/round/:id is public — registered in index.js before this router.)
function liveTableRoutes(path, serviceName, label, gameType) {
  const svcOf = (req, res) => {
    const svc = req.app.get(serviceName);
    if (!svc) res.status(503).json({ success: false, message: `${label} is not running` });
    return svc;
  };
  const handle = (fn) => async (req, res) => {
    const svc = svcOf(req, res);
    if (!svc) return;
    try {
      res.json({ success: true, data: await fn(svc, req) });
    } catch (error) {
      res.status(400).json({ success: false, message: error.message });
    }
  };
  router.get(`/${path}/state`, handle((svc, req) => svc.getState(req.user.id)));
  router.post(`/${path}/bet`, handle(async (svc, req) => {
    const result = await svc.placeBets(req.user.id, req.body || {});
    return { ...result, game_type: gameType, bet_amount: result.placed };
  }));
  router.post(`/${path}/undo`, handle((svc, req) => svc.undo(req.user.id, req.body || {})));
  router.post(`/${path}/clear`, handle((svc, req) => svc.clear(req.user.id, req.body || {})));
  router.get(`/${path}/my-rounds`, handle((svc, req) => svc.getMyRounds(req.user.id, req.query.limit)));
}

// ── Live Casino: Jewels slot (each spin drawn and settled by the server; services/jewelsService.js) ──
router.get('/jewels/state', async (req, res) => {
  try {
    res.json({ success: true, data: await req.app.get('jewelsService').getState(req.user.id) });
  } catch (error) {
    res.status(400).json({ success: false, message: error.message });
  }
});
router.post('/jewels/spin', async (req, res) => {
  try {
    // amount is ignored while the player has free spins left (they play at their trigger bet);
    // free: true = the page's automatic free spin, refused (no debit) if none are left
    const data = await req.app.get('jewelsService').spin(req.user.id, req.body?.amount, { expectFree: req.body?.free === true });
    res.json({ success: true, data });
  } catch (error) {
    res.status(400).json({ success: false, message: error.message, ...(error.free ? { free: error.free } : {}) });
  }
});

liveTableRoutes('roulette', 'rouletteService', 'Roulette', 'roulette');
liveTableRoutes('bigsix', 'bigsixService', 'Big Six', 'big_six');

module.exports = router;
