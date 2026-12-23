// The tailwind under the ride numbers: a small bar that fills as she pedals, and
// a gust when it is full.
import { el } from './dom.js';

const ALMOST = 0.8;

export function createTailwindMeter() {
  const fill = el('div', { class: 'wind-fill' });
  const root = el('div', { class: 'panel wind', role: 'progressbar', 'aria-label': 'Tailwind', 'aria-valuemin': 0, 'aria-valuemax': 100 },
    el('span', { class: 'wind-icon', 'aria-hidden': 'true' }, '💨'), el('div', { class: 'wind-bar' }, fill));
  let shown = -1;
  return {
    root,
    /** How full it is, 0..1. Called often; the page is only touched when it shows. */
    update(frac) {
      const percent = Math.round(frac * 100);
      if (percent === shown) return;
      shown = percent;
      fill.style.transform = `scaleX(${frac.toFixed(3)})`;
      root.setAttribute('aria-valuenow', String(percent));
      root.classList.toggle('is-almost', frac >= ALMOST);
    },
    gust() {
      root.classList.remove('is-gust');
      void root.offsetWidth;
      root.classList.add('is-gust');
    },
  };
}
