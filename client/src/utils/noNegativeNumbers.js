// Number inputs never take negative (or exponent) values: bet amounts, targets,
// stop-at-profit and the like. Side-effect-only import (see main.jsx).
//   - typing "-", "+", "e" or "E" is blocked
//   - pasting / dropping text that isn't a plain non-negative number is blocked
// Opt out on a specific input with data-allow-negative.

const BLOCKED_KEYS = new Set(['-', '+', 'e', 'E']);
const PLAIN_NUMBER = /^\d*(?:[.,]\d*)?$/;

const isGuarded = (el) => el instanceof HTMLInputElement && el.type === 'number' && !el.hasAttribute('data-allow-negative');

if (typeof document !== 'undefined') {
  document.addEventListener('keydown', (e) => {
    if (isGuarded(e.target) && BLOCKED_KEYS.has(e.key)) e.preventDefault();
  }, true);

  const blockBadText = (e, text) => {
    if (isGuarded(e.target) && !PLAIN_NUMBER.test((text || '').trim())) e.preventDefault();
  };
  document.addEventListener('paste', (e) => blockBadText(e, e.clipboardData?.getData('text')), true);
  document.addEventListener('drop', (e) => blockBadText(e, e.dataTransfer?.getData('text')), true);

  // Last line of defence (e.g. mobile keyboards that skip keydown): clamp a negative value to 0.
  document.addEventListener('input', (e) => {
    const el = e.target;
    if (isGuarded(el) && el.value !== '' && parseFloat(el.value) < 0) {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setter.call(el, '0');
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }
  }, true);
}
