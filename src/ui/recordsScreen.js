// Records: the rider's bests, totals, the last few weeks and recent rides.
import { el, button } from './dom.js';
import { icon } from './icons.js';
import { formatDistance, formatDuration, distanceUnitLabel } from './format.js';
import { weekHistory } from '../core/weeklyGoal.js';

const num = (n) => Math.round(n).toLocaleString('en-US');
const dayLabel = (ms) => new Date(ms).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
const shortDate = (ms) => new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

export function createRecordsScreen(ctx, nav) {
  const { profiles, config } = ctx;
  const p = profiles.active();
  const units = p.settings.units;
  const now = Date.now();

  const tile = (value, label, sub) => el('div', { class: 'record-tile' },
    el('span', { class: 'record-value' }, value), el('span', { class: 'record-label' }, label), sub && el('span', { class: 'record-sub' }, sub));

  const scores = config.RIDE_LENGTHS_MIN.map((min) => {
    const best = p.bests.highScores[String(min)];
    return tile(best ? num(best) : '–', min > 0 ? `${min} minute ride` : 'No-limit ride', 'best score');
  });
  const fastest = p.bests.fastestSplitMs;
  const bests = [
    tile(fastest.mi ? formatDuration(fastest.mi) : '–', 'Fastest mile'),
    tile(fastest.km ? formatDuration(fastest.km) : '–', 'Fastest kilometre'),
    tile(String(p.bests.bestStreak), 'Longest streak', 'right answers in a row'),
  ];
  const totals = [
    tile(formatDistance(p.stats.totalDistanceM, units), `Total ${distanceUnitLabel(units)}`),
    tile(formatDuration(p.stats.totalTimeMs), 'Time riding'),
    tile(String(p.stats.ridesCompleted), p.stats.ridesCompleted === 1 ? 'Ride' : 'Rides'),
  ];

  // The last eight weeks as bars, with a line at the weekly goal.
  const goal = p.settings.weeklyGoal;
  const weeks = weekHistory(p.rides.map((r) => r.at), now, goal, 8, { tzOffsetMin: -new Date(now).getTimezoneOffset() });
  const top = Math.max(goal, ...weeks.map((w) => w.rides), 1);
  const chart = el('div', { class: 'week-chart', role: 'img', 'aria-label': `Rides in each of the last ${weeks.length} weeks. The goal is ${goal} a week.` },
    el('div', { class: 'week-goal', style: `bottom: calc(${(goal / top) * 100}% + 1.4em)` }, el('span', {}, `goal ${goal}`)),
    weeks.map((w, i) => el('div', { class: `week-col ${w.met ? 'is-met' : ''} ${i === weeks.length - 1 ? 'is-now' : ''}`.trim() },
      el('div', { class: 'week-bar-space' }, el('div', { class: 'week-bar', style: `height: ${(w.rides / top) * 100}%` }, w.rides > 0 ? String(w.rides) : '')),
      el('span', { class: 'week-label' }, i === weeks.length - 1 ? 'this week' : shortDate(w.weekStartMs)))));

  const rides = p.rides.slice(-12).reverse().map((r) => {
    const unit = r.splitUnit === 'km' ? 'km' : 'mi';
    return el('li', { class: 'ride-row' },
      el('div', { class: 'ride-main' },
        el('span', { class: 'ride-date' }, dayLabel(r.at)),
        el('span', { class: 'ride-score' }, `${num(r.score)} pts`)),
      el('div', { class: 'ride-detail' },
        `${r.minutes > 0 ? `${r.minutes} min` : 'No limit'} · ${formatDistance(r.distanceM, units)} ${distanceUnitLabel(units)} in ${formatDuration(r.elapsedMs)}`
        + ` · ${r.right} of ${r.total} right · streak ${r.bestStreak}`),
      r.splitsMs.length > 0 && el('div', { class: 'ride-splits' },
        `${unit === 'mi' ? 'Miles' : 'Kilometres'}: ${r.splitsMs.map(formatDuration).join(' · ')}`));
  });

  const section = (title, ...children) => el('section', { class: 'panel setting-group' }, el('h2', { class: 'setting-group-title' }, title), children);
  const back = el('button', { type: 'button', class: 'btn primary back-btn', onclick: nav.home }, icon('back'), 'Back');
  const root = el('div', { class: 'screen page' },
    el('header', { class: 'page-head' }, back, el('h1', { class: 'page-title' }, `Records · ${p.avatar} ${p.name}`)),
    el('div', { class: 'settings-body' },
      section('Best scores', el('div', { class: 'record-grid' }, scores)),
      section('Personal bests', el('div', { class: 'record-grid' }, bests)),
      section('All time', el('div', { class: 'record-grid' }, totals)),
      section('Rides each week', chart),
      section('Recent rides', rides.length ? el('ul', { class: 'ride-list' }, rides) : el('p', { class: 'setting-text' }, 'No rides yet. Your first one will show up here.'))));
  return { el: root, destroy() {}, focus() { back.focus({ preventScroll: true }); } };
}
