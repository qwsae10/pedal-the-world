// Passport: a stamp for every country guessed right, by continent, and the badges.
import { el, button } from './dom.js';
import { icon } from './icons.js';
import { passportSummary, BADGES, continentBadges } from '../core/passport.js';
import { flagOf } from './flags.js';

export function createPassportScreen(ctx, nav) {
  const { profiles, countries } = ctx;
  const p = profiles.active();
  const sum = passportSummary(p.passport, countries);

  const continents = [...sum.continents].sort((a, b) => b.collected - a.collected).map((c) => el('section', { class: 'panel setting-group passport-page' },
    el('h2', { class: 'setting-group-title' }, `${c.continent} · ${c.collected} of ${c.total}`),
    el('div', { class: 'stamp-grid' }, [...c.countries].sort((a, b) => b.stamped - a.stamped).map((k, i) => el('div', {
      class: `stamp ${k.stamped ? 'is-stamped' : ''}`.trim(),
      style: k.stamped ? `--tilt: ${((i * 37) % 9) - 4}deg` : '',
      'aria-label': k.stamped ? `${k.name}, stamped${k.count > 1 ? ` ${k.count} times` : ''}` : `${k.name}, not yet`,
    },
    el('span', { class: 'stamp-flag', 'aria-hidden': 'true' }, k.stamped ? flagOf(k.code) : '?'),
    el('span', { class: 'stamp-name' }, k.name),
    k.count > 1 && el('span', { class: 'stamp-count' }, `×${k.count}`))))));

  const allBadges = [...BADGES, ...continentBadges(countries)];
  const earned = allBadges.filter((b) => p.badges[b.id] != null).length;
  const badges = el('section', { class: 'panel setting-group' },
    el('h2', { class: 'setting-group-title' }, `Badges · ${earned} of ${allBadges.length}`),
    el('div', { class: 'badge-grid' }, allBadges.map((b) => {
      const got = p.badges[b.id] != null;
      return el('div', { class: `badge-card ${got ? 'is-earned' : ''}`.trim(), 'aria-label': `${b.name}${got ? ', earned' : ', not yet'}. ${b.text}` },
        el('span', { class: 'badge-icon', 'aria-hidden': 'true' }, got ? '🏅' : '○'),
        el('span', { class: 'badge-name' }, b.name),
        el('span', { class: 'badge-text' }, b.text));
    })));

  const back = el('button', { type: 'button', class: 'btn primary back-btn', onclick: nav.home }, icon('back'), 'Back');
  const root = el('div', { class: 'screen page' },
    el('header', { class: 'page-head' }, back,
      el('h1', { class: 'page-title' }, `Passport · ${p.avatar} ${p.name}`),
      el('span', { class: 'page-count' }, `${sum.collected} of ${sum.total} countries`)),
    el('div', { class: 'settings-body' }, continents, badges));
  return { el: root, destroy() {}, focus() { back.focus({ preventScroll: true }); } };
}
