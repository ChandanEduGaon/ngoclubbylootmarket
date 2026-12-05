/**
 * Big Six Wheel layout (standard Las Vegas configuration, 54 segments).
 *
 *   symbol   segments   pays
 *   1           24      1 : 1
 *   2           15      2 : 1
 *   5            7      5 : 1
 *   10           4     10 : 1
 *   20           2     20 : 1
 *   Joker        1     40 : 1
 *   Logo (NGO)   1     40 : 1
 */
export const SEGMENTS = 54;
export const SEG_ANGLE = (Math.PI * 2) / SEGMENTS;

export const SYMBOLS = {
  s1: { key: 's1', label: '1', name: '1', payout: 1, count: 24, color: '#efe2bf', dark: '#c9b27a', ink: '#3b2a10' },
  s2: { key: 's2', label: '2', name: '2', payout: 2, count: 15, color: '#1d7a50', dark: '#0e4a2f', ink: '#f6ecd4' },
  s5: { key: 's5', label: '5', name: '5', payout: 5, count: 7, color: '#2459a3', dark: '#12305e', ink: '#f6ecd4' },
  s10: { key: 's10', label: '10', name: '10', payout: 10, count: 4, color: '#a51d25', dark: '#5e0d12', ink: '#f6ecd4' },
  s20: { key: 's20', label: '20', name: '20', payout: 20, count: 2, color: '#62318f', dark: '#341454', ink: '#f6ecd4' },
  joker: { key: 'joker', label: 'JOKER', name: 'Joker', payout: 40, count: 1, color: '#161616', dark: '#000000', ink: '#e7cf96' },
  // the house mark segment: the NGO brand in the app's muted tones (CLAUDE.md "Brand marks inside games")
  logo: { key: 'logo', label: 'NGO', name: 'NGO', payout: 40, count: 1, color: '#3b4b58', dark: '#1d2a34', ink: '#d5dde3' },
};

export const SYMBOL_ORDER = ['s1', 's2', 's5', 's10', 's20', 'joker', 'logo'];

/**
 * Deterministic, evenly spread arrangement: rare symbols are spaced around the wheel
 * and kept apart from each other, the 1s fill the remaining slots.
 */
function buildSequence() {
  const slots = new Array(SEGMENTS).fill(null);
  slots[0] = 'joker';
  slots[27] = 'logo';
  const isRare = (i) => slots[(i + SEGMENTS) % SEGMENTS] && slots[(i + SEGMENTS) % SEGMENTS] !== 's1';
  const place = (sym, offset) => {
    const n = SYMBOLS[sym].count;
    for (let k = 0; k < n; k++) {
      const ideal = Math.round(offset + (k * SEGMENTS) / n) % SEGMENTS;
      // best free slot near the ideal spot: avoid rare neighbours (and runs of them), stay close
      let best = -1;
      let bestScore = Infinity;
      for (let d = -6; d <= 6; d++) {
        const i = (((ideal + d) % SEGMENTS) + SEGMENTS) % SEGMENTS;
        if (slots[i]) continue;
        const near = (isRare(i - 1) ? 1 : 0) + (isRare(i + 1) ? 1 : 0);
        const run = (isRare(i - 1) && isRare(i - 2) ? 1 : 0) + (isRare(i + 1) && isRare(i + 2) ? 1 : 0);
        const score = near * 10 + run * 40 + Math.abs(d);
        if (score < bestScore) {
          bestScore = score;
          best = i;
        }
      }
      if (best < 0) best = slots.findIndex((s) => !s);
      slots[best] = sym;
    }
  };
  place('s20', 13);
  place('s10', 6);
  place('s5', 3);
  place('s2', 1);
  return slots.map((s) => s || 's1');
}

export const SEQUENCE = buildSequence();

export const symbolAt = (index) => SYMBOLS[SEQUENCE[((index % SEGMENTS) + SEGMENTS) % SEGMENTS]];
