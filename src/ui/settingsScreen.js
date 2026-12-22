// Settings for the rider who is riding now, reached from the gear on the main
// menu. The few everyday choices come first; ride style, scenery speed and the
// difficulty knobs sit under "More settings". Rows come from src/core/settings.js.
import { el, button } from './dom.js';
import { icon } from './icons.js';
import { SETTINGS } from '../core/settings.js';
import { createSettingRow } from './settingRow.js';
import { createSensorPanel } from './sensorPanel.js';
import { createHowTo } from './howTo.js';

export function createSettingsScreen(ctx, nav) {
  const { profiles, sound, sensor, music, updater, sync } = ctx;
  const body = el('div', { class: 'settings-body' });
  const sensorPanel = createSensorPanel(sensor, () => profiles.settings().units);
  const howTo = createHowTo();
  let armed = false;      // "erase" has been tapped once
  let showMore = false;   // the advanced settings are open

  function pick(def, value) {
    if (!profiles.setSetting(def.key, value)) return;
    if (def.key === 'sound') { sound.setMuted(!value); sound.play('drop'); }
    if (def.key === 'gearM') sensor.setGearing(value);
    if (def.key === 'music') music.setLevel(value);
    render();
  }

  function logText() {
    const s = sync.status();
    const trouble = s.problem ? ` Last try: ${s.problem}.` : '';
    if (!s.on) return `Kept on this device only.${trouble}`;
    const sent = s.lastAt ? `Last sent ${new Date(s.lastAt).toLocaleString()}.` : 'Nothing sent yet.';
    return `Sent to your private GitHub repository. ${sent} ${s.waiting} waiting.${trouble}`;
  }

  function render() {
    const profile = profiles.active();
    const settings = profile.settings;
    const rows = (defs) => defs.map((d) => createSettingRow(d, settings, (v) => pick(d, v)));
    const section = (title, ...children) => el('section', { class: 'panel setting-group' }, el('h2', { class: 'setting-group-title' }, title), ...children.flat());
    const shown = SETTINGS.filter((d) => !d.soon);
    const basics = shown.filter((d) => !d.advanced);
    const advanced = shown.filter((d) => d.advanced);

    const moreBtn = el('button', {
      type: 'button', class: `btn more-btn ${showMore ? 'is-open' : ''}`.trim(), 'aria-expanded': String(showMore),
      onclick: () => { showMore = !showMore; render(); },
    }, showMore ? 'Fewer settings' : 'More settings', icon('chevron'));

    const erase = button(armed ? `Tap again to erase ${profile.name}'s records` : `Erase ${profile.name}'s records`, () => {
      if (!armed) { armed = true; render(); return; }
      profiles.resetActive();
      armed = false;
      render();
    }, { cls: armed ? 'danger is-armed' : 'danger' });

    body.replaceChildren(...[
      // Where a bike can be connected (the bike's own app, or Chrome), that comes first.
      sensor.kind && sensorPanel.root,
      section('Everyday', rows(basics)),
      el('div', { class: 'link-row' },
        el('button', { type: 'button', class: 'btn menu-btn', onclick: nav.riders }, icon('riders'), 'Riders'),
        el('button', { type: 'button', class: 'btn menu-btn', onclick: () => howTo.show() }, icon('help'), 'How to play')),
      !sensor.kind && sensorPanel.root,
      el('div', { class: 'link-row' }, moreBtn),
      showMore && section('The ride', rows(advanced.filter((d) => d.group === 'General'))),
      showMore && section('Difficulty', rows(advanced.filter((d) => d.group !== 'General'))),
      showMore && music.available && section('Music credits',
        el('ul', { class: 'credits' }, music.tracks.map((t) => el('li', {},
          el('span', { class: 'setting-label' }, `${t.title} · ${t.artist}`),
          el('span', { class: 'setting-text' }, t.credit || 'Public domain (CC0)'))))),
      showMore && section('This app',
        el('p', { class: 'setting-text' }, `Version ${updater.version() || 'unknown'}. New versions arrive by themselves when the main menu is open.`),
        el('div', { class: 'btn-row' }, button('Check for an update now', async () => { if (!(await updater.check({ force: true }))) render(); }))),
      showMore && section('Ride logs',
        el('p', { class: 'setting-text' }, logText()),
        sync.status().on && el('div', { class: 'btn-row' }, button('Send now', async () => { await sync.send(); render(); }))),
      showMore && section('Records',
        el('p', { class: 'setting-text' }, 'Scores, distance, stamps and badges go back to zero. Settings and the rider stay.'),
        el('div', { class: 'btn-row' }, erase)),
    ].filter(Boolean));
  }
  render();

  const profile = profiles.active();
  const back = el('button', { type: 'button', class: 'btn primary back-btn', onclick: nav.home }, icon('back'), 'Back');
  const root = el('div', { class: 'screen page' },
    el('header', { class: 'page-head' }, back, el('h1', { class: 'page-title' }, 'Settings'),
      el('span', { class: 'page-count' }, `${profile.avatar} ${profile.name}`)),
    body,
    howTo.root);
  return { el: root, destroy() { sensorPanel.destroy(); }, focus() { back.focus({ preventScroll: true }); } };
}
