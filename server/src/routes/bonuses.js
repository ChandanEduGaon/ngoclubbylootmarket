const express = require('express');
const router = express.Router();
const { authenticateToken } = require('../middleware/auth');

router.use(authenticateToken);

// GET /api/bonuses/status
// Returns claim status for every bonus type, plus totals and recent claims.
router.get('/status', async (req, res) => {
  try {
    const bonusService = req.app.get('bonusService');
    if (!bonusService) {
      return res.status(503).json({ success: false, message: 'Bonus service unavailable' });
    }
    const data = await bonusService.getStatus(req.user.id);
    res.json({ success: true, data });
  } catch (error) {
    console.error('Bonus status error:', error);
    res.status(500).json({ success: false, message: 'Failed to load bonus status' });
  }
});

// POST /api/bonuses/claim
//   { type: 'daily' | 'weekly' | 'monthly' | 'cashback' | 'reload' }
//   { type: 'milestone', ref: <wager threshold> }
// First-deposit bonus is credited automatically from the deposit flow,
// so it is not claimable here.
router.post('/claim', async (req, res) => {
  const bonusService = req.app.get('bonusService');
  if (!bonusService) {
    return res.status(503).json({ success: false, message: 'Bonus service unavailable' });
  }
  const { type, ref } = req.body || {};
  const BonusService = bonusService.constructor;
  if (!BonusService.CLAIMABLE_TYPES.includes(type)) {
    return res.status(400).json({ success: false, message: 'Invalid bonus type' });
  }
  if (type === 'milestone' && !(Number.isInteger(Number(ref)) && Number(ref) > 0)) {
    return res.status(400).json({ success: false, message: 'Invalid milestone' });
  }
  try {
    const result = await bonusService.claim(req.user.id, type, type === 'milestone' ? Number(ref) : null);
    res.json({ success: true, message: 'Bonus claimed', data: result });
  } catch (error) {
    if (error instanceof BonusService.BonusError) {
      return res.status(400).json({ success: false, message: error.message });
    }
    console.error('Bonus claim error:', error);
    res.status(500).json({ success: false, message: 'Failed to claim bonus' });
  }
});

module.exports = router;
