// The pause menu: carry on, end the ride, or change how the ride feels.
import { el, button, clear } from './dom.js';
import { icon } from './icons.js';
import { SETTINGS } from '../core/settings.js';
import { createSettingRow } from './settingRow.js';

const HERE = ['rideStyle', 'travelMultiplier', 'music', 'sound'];

/**
 * @param {Object} o
 * @param {ReturnType<import('../core/profiles.js').createProfileStore>} o.profiles
 * @param {() => void} o.onResume
 * @param {() => void} o.onEnd
 * @param {(key: string, value: any) => void} o.onSetting   a setting was changed and saved
 */
export function createPauseMenu({ profiles, onResume, onEnd, onSetting }) {
  const panel = el('div', { class: 'panel overlay-panel' });
  const root = el('div', { class: 'overlay overlay-dim', hidden: true }, panel);

  function settingRows() {
    const now = profiles.settings();
    return SETTINGS.filter((d) => HERE.includes(d.key)).map((d) => createSettingRow(d, now, (value) => {
      if (!profiles.setSetting(d.key, value)) return;
      onSetting(d.key, value);
      more.replaceChildren(...settingRows());
    }));
  }
  let more = null;

  return {
    root,
    show(soFar) {
      const resume = button('Keep riding', onResume, { cls: 'primary' });
      more = el('div', { class: 'ride-settings', hidden: true });
      const gear = el('button', {
        type: 'button', class: 'btn icon-btn', 'aria-label': 'Ride settings', 'aria-expanded': 'false',
        onclick: () => {
          more.hidden = !more.hidden;
          gear.setAttribute('aria-expanded', String(!more.hidden));
          gear.classList.toggle('is-chosen', !more.hidden);
          if (!more.hidden) more.replaceChildren(...settingRows());
        },
      }, icon('gear'));
      clear(panel);
      panel.append(el('h2', {}, 'Paused'), el('p', { class: 'muted-line' }, soFar),
        el('div', { class: 'btn-row' }, button('End ride', onEnd), gear, resume), more);
      root.hidden = false;
      resume.focus({ preventScroll: true });
    },
    hide() { root.hidden = true; },
  };
}
