// The ride style setting: one button per style, remembered between visits.
import { el } from './dom.js';

const STYLE_KEY = 'bikeapp.rideStyle.v1';

export function loadRideStyle(config) {
  const ids = (config.RIDE_STYLES || []).map((s) => s.id);
  try {
    const v = localStorage.getItem(STYLE_KEY);
    if (ids.includes(v)) return v;
  } catch (e) { /* storage blocked */ }
  return ids.includes(config.DEFAULT_RIDE_STYLE) ? config.DEFAULT_RIDE_STYLE : ids[0];
}

function saveRideStyle(id) {
  try { localStorage.setItem(STYLE_KEY, id); } catch (e) { /* storage blocked */ }
}

/**
 * @param {object} config
 * @param {(id: string) => void} [onPick]  called after the choice is saved
 */
export function createStylePicker(config, onPick = () => {}) {
  let current = loadRideStyle(config);
  const text = el('p', { class: 'style-text' });
  const buttons = config.RIDE_STYLES.map((s) => el('button', {
    type: 'button', class: 'btn style-btn', 'data-id': s.id,
    onclick: () => { if (s.id === current) return; current = s.id; saveRideStyle(s.id); render(); onPick(s.id); },
  }, s.name));

  function render() {
    for (const b of buttons) {
      const on = b.dataset.id === current;
      b.classList.toggle('is-chosen', on);
      b.setAttribute('aria-pressed', String(on));
    }
    text.textContent = config.RIDE_STYLES.find((s) => s.id === current).text;
  }
  render();

  return {
    root: el('div', { class: 'style-picker', role: 'group', 'aria-label': 'Ride style' },
      el('span', { class: 'style-title' }, 'Ride style'),
      el('div', { class: 'style-row' }, buttons),
      text),
  };
}
