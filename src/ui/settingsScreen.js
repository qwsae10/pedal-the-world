// Settings for the rider who is riding now. The screen draws itself from the
// list in src/core/settings.js: every setting is a row of big buttons.
import { el, button } from './dom.js';
import { icon } from './icons.js';
import { SETTINGS } from '../core/settings.js';
import { createSensorPanel } from './sensorPanel.js';

const same = (a, b) => (typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) < 1e-6 : a === b);

export function createSettingsScreen(ctx, nav) {
  const { profiles, sound, sensor, music } = ctx;
  const body = el('div', { class: 'settings-body' });
  const sensorPanel = createSensorPanel(sensor, () => profiles.settings().units);
  let armed = false;   // "erase" has been tapped once

  function row(def, settings) {
    const options = def.options(settings.units);
    const buttons = options.map((o) => {
      const on = same(o.value, settings[def.key]);
      return el('button', {
        type: 'button', class: `btn choice ${on ? 'is-chosen' : ''}`.trim(), 'aria-pressed': String(on),
        onclick: () => {
          if (!profiles.setSetting(def.key, o.value)) return;
          if (def.key === 'sound') { sound.setMuted(!o.value); sound.play('drop'); }
          if (def.key === 'gearM') sensor.setGearing(o.value);
          if (def.key === 'music') music.setLevel(o.value);
          render();
        },
      }, o.label);
    });
    return el('div', { class: 'setting', role: 'group', 'aria-label': def.label },
      el('div', { class: 'setting-words' },
        el('span', { class: 'setting-label' }, def.label),
        def.text && el('span', { class: 'setting-text' }, def.text)),
      el('div', { class: 'setting-choices' }, buttons));
  }

  function render() {
    const profile = profiles.active();
    const settings = profile.settings;
    const groups = [];
    for (const def of SETTINGS) {
      if (def.soon) continue;
      let g = groups.find((x) => x.name === def.group);
      if (!g) { g = { name: def.group, rows: [] }; groups.push(g); }
      g.rows.push(row(def, settings));
    }
    const erase = button(armed ? `Tap again to erase ${profile.name}'s records` : `Erase ${profile.name}'s records`, () => {
      if (!armed) { armed = true; render(); return; }
      profiles.resetActive();
      armed = false;
      render();
    }, { cls: armed ? 'danger is-armed' : 'danger' });
    body.replaceChildren(...[
      sensorPanel.root,
      ...groups.map((g) => el('section', { class: 'panel setting-group' }, el('h2', { class: 'setting-group-title' }, g.name), g.rows)),
      music.available && el('section', { class: 'panel setting-group' },
        el('h2', { class: 'setting-group-title' }, 'Music credits'),
        el('ul', { class: 'credits' }, music.tracks.map((t) => el('li', {},
          el('span', { class: 'setting-label' }, `${t.title} · ${t.artist}`),
          el('span', { class: 'setting-text' }, t.credit || 'Public domain (CC0)'))))),
      el('section', { class: 'panel setting-group' },
        el('h2', { class: 'setting-group-title' }, 'Records'),
        el('p', { class: 'setting-text' }, 'Scores, distance, stamps and badges go back to zero. Settings and the rider stay.'),
        el('div', { class: 'btn-row' }, erase)),
    ].filter(Boolean));
  }
  render();

  const profile = profiles.active();
  const back = el('button', { type: 'button', class: 'btn primary back-btn', onclick: nav.home }, icon('back'), 'Back');
  const root = el('div', { class: 'screen page' },
    el('header', { class: 'page-head' }, back, el('h1', { class: 'page-title' }, `Settings · ${profile.avatar} ${profile.name}`)),
    body);
  return { el: root, destroy() { sensorPanel.destroy(); }, focus() { back.focus({ preventScroll: true }); } };
}
