const LiveTableService = require('./liveTableService');
const { ROUND_CODES } = require('../utils/roundId');
const rules = require('../utils/rouletteRules');

/**
 * Live Casino: Roulette (European, single zero) on the shared live-table engine
 * (services/liveTableService.js). Rules and the 157 legal positions: utils/rouletteRules.js.
 */
const CONFIG = {
  key: 'roulette',
  tag: '[ROULETTE]',
  name: 'Roulette',
  gameType: 'roulette',
  migration: '076 + 079',
  roundCode: ROUND_CODES.roulette, // round ids YYYYMMDD11NNNN
  roundsTable: 'roulette_rounds',
  betsTable: 'roulette_bets',
  bettingMs: 20000,
  spinMs: 9500, // ball path lasts 8.3–8.8 s (measured over 20k seeds); settle after it rests
  resultMs: 5000,
  minChip: 1,
  maxPerPosition: 5000,
  maxTotal: 25000,
  maxKeys: 160,
  rules: {
    isValidKey: (key) => !!rules.getPosition(key),
    evaluateBets: rules.evaluateBets,
    resultFor: rules.resultFor,
    resultLabel: (n) => `${n} ${rules.numberColor(n)}`,
    payouts: rules.PAYOUTS,
  },
};

class RouletteService extends LiveTableService {
  constructor(io) {
    super(io, CONFIG);
  }
}

module.exports = RouletteService;
