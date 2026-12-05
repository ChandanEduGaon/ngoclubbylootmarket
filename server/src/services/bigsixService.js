const LiveTableService = require('./liveTableService');
const { ROUND_CODES } = require('../utils/roundId');
const rules = require('../utils/bigsixRules');

/**
 * Live Casino: Big Six wheel (54-segment money wheel) on the shared live-table engine
 * (services/liveTableService.js). Rules, layout and payouts: utils/bigsixRules.js.
 * The outcome is a segment index 0–53; the client's physics planner finds a pull that brings the
 * wheel to rest on exactly that segment.
 */
const CONFIG = {
  key: 'bigsix',
  tag: '[BIGSIX]',
  name: 'Big Six',
  gameType: 'big_six',
  migration: '077 + 079',
  roundCode: ROUND_CODES.bigsix, // round ids YYYYMMDD10NNNN
  roundsTable: 'bigsix_rounds',
  betsTable: 'bigsix_bets',
  bettingMs: 15000,
  spinMs: 10500, // the wheel comes to rest in 6.4–9.5 s (every start/target pair measured); settle after
  resultMs: 5000,
  minChip: 1,
  maxPerPosition: 5000,
  maxTotal: 20000,
  maxKeys: 7,
  rules: {
    isValidKey: rules.isValidKey,
    evaluateBets: rules.evaluateBets,
    resultFor: rules.resultFor,
    resultLabel: rules.resultLabel,
    payouts: rules.PAYOUTS,
  },
};

class BigSixService extends LiveTableService {
  constructor(io) {
    super(io, CONFIG);
  }
}

module.exports = BigSixService;
