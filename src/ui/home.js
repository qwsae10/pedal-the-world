// Main menu: who is riding, one tap to start a ride, this week's goal, and the
// way into Settings and Riders.
import { el } from './dom.js';
import { formatDistance, distanceUnitLabel } from './format.js';
import { topScore } from '../core/rideRecord.js';
import { weekProgress } from '../core/weeklyGoal.js';
import { createHowTo } from './howTo.js';
import { createScenery } from './scenery.js';
import { icon } from './icons.js';

/** "2 of 3 rides this week" or a cheer once the goal is met. */
function weekLine(profile, nowMs) {
  const w = weekProgress(profile.rides.map((r) => r.at), nowMs, profile.settings.weeklyGoal, { tzOffsetMin: -new Date(nowMs).getTimezoneOffset() });
  if (w.met) return `✓ This week's goal is done: ${w.rides} ${w.rides === 1 ? 'ride' : 'rides'}`;
  return `This week: ${w.rides} of ${w.goal} rides`;
}

export function createHomeScreen(ctx, nav) {
  const { profiles, config, sound } = ctx;
  const profile = profiles.active();
  const units = profile.settings.units;
  const stat = (label, value, unit) => el('div', { class: 'stat' },
    el('span', { class: 'stat-value' }, value, unit && el('span', { class: 'stat-unit' }, ` ${unit}`)),
    el('span', { class: 'stat-label' }, label));

  // One tap starts a ride. Her usual length is the highlighted one.
  const usual = profile.settings.rideMinutes;
  let usualBtn = null;
  const lengths = config.RIDE_LENGTHS_MIN.map((min) => {
    const b = el('button', {
      type: 'button', class: `btn mode-btn ${min === usual ? 'primary' : ''}`.trim(),
      'aria-label': min > 0 ? `Ride for ${min} minutes` : 'Ride with no time limit',
      onclick: () => { profiles.setSetting('rideMinutes', min); sound.unlock(); nav.ride(min); },
    },
    el('span', { class: 'mode-title' }, min > 0 ? String(min) : '∞'),
    el('span', { class: 'mode-text' }, min > 0 ? 'minutes' : 'no limit'));
    if (min === usual) usualBtn = b;
    return b;
  });

  const howTo = createHowTo(() => profiles.updateActive((p) => { p.seenHowTo = true; return p; }));
  const riderBtn = el('button', { type: 'button', class: 'btn rider-chip', 'aria-label': `Rider: ${profile.name}. Tap to change.`, onclick: nav.riders },
    el('span', { class: 'rider-avatar', 'aria-hidden': 'true' }, profile.avatar), profile.name);

  const menu = (name, label, go) => el('button', { type: 'button', class: 'btn menu-btn', onclick: go }, icon(name), label);
  const root = el('div', { class: 'screen home' },
    createScenery(),
    el('div', { class: 'home-scroll' }, el('div', { class: 'home-inner' },
      el('div', { class: 'home-top' }, riderBtn, el('h1', { class: 'app-name' }, config.APP_NAME)),
      el('p', { class: 'home-lead' }, 'Ride the world. Guess the country. How long today?'),
      el('div', { class: 'modes lengths', role: 'group', 'aria-label': 'Start a ride' }, lengths),
      el('p', { class: 'week-line', role: 'status' }, weekLine(profile, Date.now())),
      el('div', { class: 'menu-row' },
        menu('passport', 'Passport', nav.passport),
        menu('trophy', 'Records', nav.records),
        menu('gear', 'Settings', nav.settings),
        menu('riders', 'Riders', nav.riders),
        menu('help', 'How to play', () => howTo.show())),
      el('div', { class: 'panel stats', role: 'group', 'aria-label': 'Your records' },
        stat('Best score', Math.round(topScore(profile)).toLocaleString('en-US')),
        stat('Total distance', formatDistance(profile.stats.totalDistanceM, units), distanceUnitLabel(units)),
        stat('Rides', String(profile.stats.ridesCompleted)),
        stat('Passport stamps', String(Object.keys(profile.passport).length))))),
    howTo.root);

  return {
    el: root,
    destroy() {},
    focus() {
      if (!profile.seenHowTo) howTo.show();   // a rider's first visit
      else if (usualBtn) usualBtn.focus({ preventScroll: true });
    },
  };
}
