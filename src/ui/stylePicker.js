// The ride style choice: one button per style and a line saying what the
// chosen one does. Where the choice is saved is up to the caller.
import { el } from './dom.js';

/**
 * @param {object} config
 * @param {string} current   the style chosen now (an id from config.RIDE_STYLES)
 * @param {(id: string) => void} [onPick]
 */
export function createStylePicker(config, current, onPick = () => {}) {
  const text = el('p', { class: 'style-text' });
  const buttons = config.RIDE_STYLES.map((s) => el('button', {
    type: 'button', class: 'btn style-btn', 'data-id': s.id,
    onclick: () => { if (s.id === current) return; current = s.id; render(); onPick(s.id); },
  }, s.name));

  function render() {
    for (const b of buttons) {
      const on = b.dataset.id === current;
      b.classList.toggle('is-chosen', on);
      b.setAttribute('aria-pressed', String(on));
    }
    const chosen = config.RIDE_STYLES.find((s) => s.id === current);
    text.textContent = chosen ? chosen.text : '';
  }
  render();

  return {
    root: el('div', { class: 'style-picker', role: 'group', 'aria-label': 'Ride style' },
      el('span', { class: 'style-title' }, 'Ride style'),
      el('div', { class: 'style-row' }, buttons),
      text),
  };
}
