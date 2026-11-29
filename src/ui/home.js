// Main menu: one big button to ride, the passport and records, and a gear for
// everything else.
import { el } from './dom.js';
import { formatDistance, distanceUnitLabel } from './format.js';
import { topScore } from '../core/rideRecord.js';
import { weekProgress } from '../core/weeklyGoal.js';
import { passportSummary } from '../core/passport.js';
import { createHowTo } from './howTo.js';
import { createScenery } from './scenery.js';
import { icon } from './icons.js';

const lengthLabel = (min) => (min > 0 ? `${min} min` : 'No limit');

export function createHomeScreen(ctx, nav) {
  const { profiles, config, sound, countries } = ctx;
  const profile = profiles.active();
  const units = profile.settings.units;
  let minutes = profile.settings.rideMinutes;

  // ---- ride: pick a length, then one big button ----
  const startSub = el('span', { class: 'start-sub' });
  const start = el('button', { type: 'button', class: 'btn primary start-btn', onclick: () => { sound.unlock(); nav.ride(minutes); } },
    el('span', { class: 'start-title' }, 'Start riding'), startSub);
  const chips = config.RIDE_LENGTHS_MIN.map((min) => el('button', {
    type: 'button', class: 'btn choice', 'data-min': String(min),
    onclick: () => { minutes = min; profiles.setSetting('rideMinutes', min); renderLength(); },
  }, lengthLabel(min)));
  function renderLength() {
    for (const c of chips) {
      const on = Number(c.dataset.min) === minutes;
      c.classList.toggle('is-chosen', on);
      c.setAttribute('aria-pressed', String(on));
    }
    startSub.textContent = minutes > 0 ? `${minutes} minutes around the world` : 'As long as you like';
  }
  renderLength();

  // ---- this week ----
  const now = Date.now();
  const week = weekProgress(profile.rides.map((r) => r.at), now, profile.settings.weeklyGoal, { tzOffsetMin: -new Date(now).getTimezoneOffset() });
  const dots = Array.from({ length: Math.max(week.goal, week.rides) }, (_, i) => el('i', { class: i < week.rides ? 'is-done' : '' }));
  const weekEl = el('div', { class: 'week', role: 'status', 'aria-label': `${week.rides} of ${week.goal} rides this week` },
    el('span', { class: 'week-dots', 'aria-hidden': 'true' }, dots),
    el('span', {}, week.met ? "This week's goal is done!" : `${week.rides} of ${week.goal} rides this week`));

  // ---- passport and records ----
  const pass = passportSummary(profile.passport, countries);
  const card = (name, title, big, small, go, frac) => el('button', { type: 'button', class: 'btn feature-card', onclick: go },
    el('span', { class: 'feature-icon' }, icon(name)),
    el('span', { class: 'feature-words' },
      el('span', { class: 'feature-title' }, title),
      el('span', { class: 'feature-big' }, big),
      el('span', { class: 'feature-small' }, small)),
    frac != null && el('span', { class: 'feature-meter', 'aria-hidden': 'true' }, el('i', { style: `width: ${(frac * 100).toFixed(1)}%` })));
  const best = topScore(profile);
  const cards = el('div', { class: 'feature-row' },
    card('passport', 'Passport', `${pass.collected} of ${pass.total}`, 'countries stamped', nav.passport, pass.total ? pass.collected / pass.total : 0),
    card('trophy', 'Records', best > 0 ? Math.round(best).toLocaleString('en-US') : '–',
      `best score · ${profile.stats.ridesCompleted} ${profile.stats.ridesCompleted === 1 ? 'ride' : 'rides'} · ${formatDistance(profile.stats.totalDistanceM, units)} ${distanceUnitLabel(units)}`,
      nav.records, null));

  const howTo = createHowTo(() => profiles.updateActive((p) => { p.seenHowTo = true; return p; }));
  const riderBtn = el('button', { type: 'button', class: 'btn rider-chip', 'aria-label': `Rider: ${profile.name}. Tap to change.`, onclick: nav.riders },
    el('span', { class: 'rider-avatar', 'aria-hidden': 'true' }, profile.avatar), profile.name);
  const gearBtn = el('button', { type: 'button', class: 'btn icon-btn', 'aria-label': 'Settings', onclick: nav.settings }, icon('gear'));

  const root = el('div', { class: 'screen home' },
    createScenery(),
    el('div', { class: 'home-scroll' }, el('div', { class: 'home-inner' },
      el('div', { class: 'home-top' }, riderBtn, gearBtn),
      el('div', { class: 'hero' },
        el('h1', { class: 'app-name' }, config.APP_NAME),
        el('p', { class: 'home-lead' }, 'Ride the world. Guess the country.')),
      el('div', { class: 'ride-card' },
        start,
        el('div', { class: 'length-chips', role: 'group', 'aria-label': 'Ride length' }, chips)),
      weekEl,
      cards)),
    howTo.root);

  return {
    el: root,
    destroy() {},
    focus() {
      if (!profile.seenHowTo) howTo.show();   // a rider's first visit
      else start.focus({ preventScroll: true });
    },
  };
}
