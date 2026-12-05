const { ROUND_CODES, nextRoundId, dayStamp, seqOf } = require('./roundId');

const fakeQuery = (rows) => async (sql, params) => {
  const prefix = params[0].replace('%', '');
  return [rows.filter((r) => r.period_id.startsWith(prefix)).slice(-1)];
};

test('codes are unique per lane / table', () => {
  const all = [...Object.values(ROUND_CODES.mutka), ...Object.values(ROUND_CODES.uno), ROUND_CODES.bigsix, ROUND_CODES.roulette, ROUND_CODES.crash];
  expect(new Set(all).size).toBe(all.length);
  expect(ROUND_CODES.bigsix).toBe('10');
  expect(ROUND_CODES.crash).toBe('12');
});

test('first round of the day, next round, other codes do not interfere', async () => {
  const d = new Date(2026, 11, 5, 10);
  expect(dayStamp(d)).toBe('20261205');
  expect(await nextRoundId(fakeQuery([]), 't', '10', d)).toBe('20261205100001');
  expect(await nextRoundId(fakeQuery([{ period_id: '20261205100041' }, { period_id: '20261205050999' }]), 't', '10', d)).toBe('20261205100042');
  expect(await nextRoundId(fakeQuery([{ period_id: '20261204109999' }]), 't', '10', d)).toBe('20261205100001');
});

test('continues after an older 5-digit id from the same day', async () => {
  const d = new Date(2026, 11, 5, 10);
  expect(seqOf('202612050100123')).toBe(123);
  expect(await nextRoundId(fakeQuery([{ period_id: '202612050100123' }]), 't', '01', d)).toBe('20261205010124');
});
