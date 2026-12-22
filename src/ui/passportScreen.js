// Passport: the journeys, with a stamp for every country guessed right and the
// shape of every one still to find, and the badges.
import { el } from './dom.js';
import { icon } from './icons.js';
import { passportSummary, BADGES, continentBadges } from '../core/passport.js';
import { journeyProgress, GOLD_COUNT } from '../core/journeys.js';
import { timesRight } from '../core/rideRecord.js';
import { flagOf } from './flags.js';
import { silhouette } from './silhouette.js';

export function createPassportScreen(ctx, nav) {
  const { profiles, countries } = ctx;
  const p = profiles.active();
  const sum = passportSummary(p.passport, countries);
  const times = timesRight(p.passport);

  function stamp(code, i) {
    const n = times(code);
    // Its name would give the answer away, so an empty space shows only the shape.
    if (!n) return el('div', { class: 'stamp', 'aria-label': 'Not found yet' }, silhouette(countries.outline(code)), el('span', { class: 'stamp-name' }, '?'));
    const { name } = countries.getCountry(code);
    const gold = n >= GOLD_COUNT;
    return el('div', { class: `stamp is-stamped${gold ? ' is-gold' : ''}`, style: `--tilt: ${((i * 37) % 9) - 4}deg`, 'aria-label': `${name}, ${gold ? 'gold stamp' : 'stamped'}, ${n} right` },
      el('span', { class: 'stamp-flag', 'aria-hidden': 'true' }, flagOf(code)),
      el('span', { class: 'stamp-name' }, name),
      !gold && n > 1 && el('span', { class: 'stamp-count' }, `×${n}`));
  }

  // The ones she is closest to finishing first, then the finished ones, then the rest.
  const rank = (j) => (j.gold ? 100 : j.have ? j.left.length : 200);
  const journeys = journeyProgress(times).sort((a, b) => rank(a) - rank(b)).map((j) => {
    const { journey } = j;
    const progress = !j.gold ? `${j.have} of ${j.total}` : j.left.length ? `🏆 Finished · ${j.have} of ${j.total} in gold` : '🏆 All gold';
    return el('section', { class: `panel setting-group passport-page${j.gold ? ' is-finished' : ''}` },
      el('div', { class: 'journey-head' },
        el('span', { class: 'journey-icon', 'aria-hidden': 'true' }, journey.icon),
        el('div', {}, el('h2', { class: 'journey-name' }, journey.name), el('p', { class: 'journey-line' }, journey.line)),
        el('span', { class: 'journey-progress' }, progress)),
      el('div', { class: 'stamp-grid' }, journey.codes.map(stamp)));
  });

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
    el('div', { class: 'settings-body' },
      el('p', { class: 'setting-text' }, `Guess a country right for a stamp, and ${GOLD_COUNT} times for a gold one.`), journeys, badges));
  return { el: root, destroy() {}, focus() { back.focus({ preventScroll: true }); } };
}
