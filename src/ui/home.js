// Main menu: one big button to ride, her world map filling up, and a gear for
// everything else.
import { el } from './dom.js';
import { formatDistance, formatWhole, distanceWord, count } from './format.js';
import { topScore } from '../core/rideRecord.js';
import { weekProgress, rodeToday } from '../core/weeklyGoal.js';
import { passportSummary } from '../core/passport.js';
import { nextGoal } from '../core/nextGoal.js';
import { createHowTo } from './howTo.js';
import { createScenery } from './scenery.js';
import { createWorldMap } from './worldMap.js';
import { createLevelBar } from './levelBar.js';
import { travellerLevel } from '../core/traveller.js';
import { icon } from './icons.js';

const lengthLabel = (min) => (min > 0 ? `${min} min` : 'No limit');

export function createHomeScreen(ctx, nav) {
  const { profiles, config, sound, countries } = ctx;
  const profile = profiles.active();
  const { stats, settings } = profile;
  const units = settings.units;
  const isNew = stats.ridesCompleted === 0;
  let minutes = settings.rideMinutes;

  const now = Date.now();
  const tzOffsetMin = -new Date(now).getTimezoneOffset();
  const rideTimes = profile.rides.map((r) => r.at);

  // ---- ride: one big button, and how long for ----
  const start = el('button', { type: 'button', class: 'btn primary start-btn', onclick: () => { sound.unlock(); nav.ride(minutes); } },
    el('span', { class: 'start-title' }, 'Start riding'),
    !isNew && !rodeToday(rideTimes, now, { tzOffsetMin }) && el('span', { class: 'start-sub' }, '🌟 First stop today is worth double'));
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
  }
  renderLength();

  // ---- this week ----
  const week = weekProgress(rideTimes, now, settings.weeklyGoal, { tzOffsetMin });
  const dots = Array.from({ length: Math.max(week.goal, week.rides) }, (_, i) => el('i', { class: i < week.rides ? 'is-done' : '' }));
  const weekEl = el('div', { class: 'week', role: 'status' },
    el('span', { class: 'week-dots', 'aria-hidden': 'true' }, dots),
    el('span', {}, week.met ? "This week's goal is done!" : `${week.rides} of ${week.goal} rides this week`));

  // ---- her world ----
  const pass = passportSummary(profile.passport, countries);
  const map = createWorldMap(countries);
  map.showStamps(pass.continents.flatMap((c) => c.countries.filter((k) => k.stamped).map((k) => k.code)));
  const passport = el('button', { type: 'button', class: 'btn world-card', onclick: nav.passport },
    el('span', { class: 'world-head' },
      el('span', { class: 'world-title' }, 'Your world'),
      el('span', { class: 'world-count' }, `${pass.collected} of ${pass.total} countries`)),
    map.el);
  const best = topScore(profile);
  const records = el('button', { type: 'button', class: 'btn records-card', 'aria-label': 'Records', onclick: nav.records },
    createLevelBar(stats.totalPoints),
    !isNew && el('span', { class: 'records-more' },
      el('span', {}, icon('trophy'), ` Best score ${formatWhole(best)}`),
      el('span', {}, `${formatDistance(stats.totalDistanceM, units)} ${distanceWord(units)} in ${count(stats.ridesCompleted, 'ride')}`)));

  const howTo = createHowTo(() => profiles.updateActive((p) => { p.seenHowTo = true; return p; }));
  const riderBtn = el('button', { type: 'button', class: 'btn rider-chip', 'aria-label': `Rider: ${profile.name}. Tap to change.`, onclick: nav.riders },
    el('span', { class: 'rider-avatar', 'aria-hidden': 'true' }, profile.avatar), profile.name);
  const gearBtn = el('button', { type: 'button', class: 'btn icon-btn', 'aria-label': 'Settings', onclick: nav.settings }, icon('gear'));

  const root = el('div', { class: 'screen home' },
    createScenery(travellerLevel(stats.totalPoints).vehicle),
    el('div', { class: 'home-scroll' }, el('div', { class: 'home-inner' },
      el('div', { class: 'home-top' }, riderBtn, gearBtn),
      el('div', { class: 'home-main' },
        el('div', { class: 'home-ride' },
          el('h1', { class: 'app-name' }, config.APP_NAME),
          el('p', { class: 'home-lead' }, isNew ? 'Ride the world. Guess the country.' : `${nextGoal(profile, countries, week)}.`),
          start,
          el('div', { class: 'length-chips', role: 'group', 'aria-label': 'Ride length' }, chips)),
        el('div', { class: 'home-world' }, passport, records, weekEl)))),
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
