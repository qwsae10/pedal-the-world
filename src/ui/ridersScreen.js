// Riders: who uses this bike. Each rider has their own records and settings.
// Tap a rider to make them the one riding now.
import { el, button } from './dom.js';
import { icon } from './icons.js';
import { AVATARS } from '../core/profiles.js';
import { topScore } from '../core/rideRecord.js';
import { formatDistance, distanceUnitLabel } from './format.js';

export function createRidersScreen(ctx, nav) {
  const { profiles, sound, sensor, music } = ctx;
  const body = el('div', { class: 'settings-body' });
  let renaming = false;
  let armed = false;   // "remove" has been tapped once

  function switchTo(id) {
    profiles.setActive(id);
    sound.setMuted(!profiles.settings().sound);
    sensor.setGearing(profiles.settings().gearM);
    music.setLevel(profiles.settings().music);
    renaming = false;
    armed = false;
    render();
  }

  function render() {
    const list = profiles.list();
    const active = profiles.active();
    const units = active.settings.units;

    const cards = list.map((r) => el('button', {
      type: 'button', class: `btn rider-card ${r.active ? 'is-chosen' : ''}`.trim(), 'aria-pressed': String(r.active),
      onclick: () => switchTo(r.id),
    }, el('span', { class: 'rider-avatar', 'aria-hidden': 'true' }, r.avatar), el('span', { class: 'rider-name' }, r.name),
    r.active && el('span', { class: 'rider-now' }, 'riding now')));
    if (profiles.canAdd()) {
      cards.push(el('button', {
        type: 'button', class: 'btn rider-card rider-add',
        onclick: () => { profiles.add({}, Date.now()); switchTo(profiles.active().id); },
      }, el('span', { class: 'rider-avatar', 'aria-hidden': 'true' }, '＋'), el('span', { class: 'rider-name' }, 'Add a rider')));
    }

    const avatars = AVATARS.map((a) => el('button', {
      type: 'button', class: `btn choice avatar-choice ${a === active.avatar ? 'is-chosen' : ''}`.trim(), 'aria-label': `Picture ${a}`,
      'aria-pressed': String(a === active.avatar),
      onclick: () => { profiles.setAvatar(active.id, a); render(); },
    }, a));

    // The one place with a keyboard: a name is optional, "Rider 2" works fine.
    let nameRow;
    if (renaming) {
      const input = el('input', { type: 'text', class: 'name-input', maxlength: '16', value: active.name, 'aria-label': 'Rider name' });
      const save = () => { profiles.rename(active.id, input.value); renaming = false; render(); };
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') save(); });
      nameRow = el('div', { class: 'setting-choices' }, input, button('Save', save, { cls: 'primary' }), button('Cancel', () => { renaming = false; render(); }));
      setTimeout(() => { input.focus(); input.select(); }, 0);
    } else {
      nameRow = el('div', { class: 'setting-choices' }, button('Change name', () => { renaming = true; render(); }));
    }

    const canRemove = list.length > 1;
    const remove = button(armed ? `Tap again to remove ${active.name}` : `Remove ${active.name}`, () => {
      if (!armed) { armed = true; render(); return; }
      profiles.remove(active.id);
      switchTo(profiles.active().id);
    }, { cls: armed ? 'danger is-armed' : 'danger' });

    body.replaceChildren(
      el('section', { class: 'panel setting-group' },
        el('h2', { class: 'setting-group-title' }, 'Who is riding?'),
        el('div', { class: 'rider-grid' }, cards)),
      el('section', { class: 'panel setting-group' },
        el('h2', { class: 'setting-group-title' }, `${active.avatar} ${active.name}`),
        el('p', { class: 'setting-text' },
          `${active.stats.ridesCompleted} ${active.stats.ridesCompleted === 1 ? 'ride' : 'rides'} · `
          + `${formatDistance(active.stats.totalDistanceM, units)} ${distanceUnitLabel(units)} · `
          + `best score ${Math.round(topScore(active)).toLocaleString('en-US')} · ${Object.keys(active.passport).length} stamps`),
        el('div', { class: 'setting', role: 'group', 'aria-label': 'Picture' },
          el('div', { class: 'setting-words' }, el('span', { class: 'setting-label' }, 'Picture')),
          el('div', { class: 'setting-choices' }, avatars)),
        el('div', { class: 'setting', role: 'group', 'aria-label': 'Name' },
          el('div', { class: 'setting-words' }, el('span', { class: 'setting-label' }, 'Name')),
          nameRow),
        canRemove && el('div', { class: 'btn-row' }, remove),
        canRemove && el('p', { class: 'setting-text' }, 'Removing a rider erases their records for good.')));
  }
  render();

  const back = el('button', { type: 'button', class: 'btn primary back-btn', onclick: nav.home }, icon('back'), 'Back');
  const root = el('div', { class: 'screen page' },
    el('header', { class: 'page-head' }, back, el('h1', { class: 'page-title' }, 'Riders')),
    body);
  return { el: root, destroy() {}, focus() { back.focus({ preventScroll: true }); } };
}
