// One setting as a labelled row of choices. Used by the Settings screen and by
// the short list of ride settings in the pause menu.
import { el } from './dom.js';

const same = (a, b) => (typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) < 1e-6 : a === b);

/**
 * @param {import('../core/settings.js').SettingDef} def
 * @param {object} settings   the rider's settings now
 * @param {(value: *) => void} onPick
 */
export function createSettingRow(def, settings, onPick) {
  const buttons = def.options(settings.units).map((o) => {
    const on = same(o.value, settings[def.key]);
    return el('button', {
      type: 'button', class: `btn choice ${on ? 'is-chosen' : ''}`.trim(), 'aria-pressed': String(on),
      onclick: () => onPick(o.value),
    }, o.label);
  });
  return el('div', { class: 'setting', role: 'group', 'aria-label': def.label },
    el('div', { class: 'setting-words' },
      el('span', { class: 'setting-label' }, def.label),
      def.text && el('span', { class: 'setting-text' }, def.text)),
    el('div', { class: 'setting-choices' }, buttons));
}
