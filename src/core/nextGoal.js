// The one thing worth coming back for: whichever goal she is closest to.
import { passportSummary } from './passport.js';
import { journeyProgress } from './journeys.js';
import { travellerLevel } from './traveller.js';
import { timesRight } from './rideRecord.js';

const M_PER_MILE = 1609.344;
const STAMPS = [10, 25];
const MILES = [1, 10, 26.2, 100, 250, 500, 1000];
const RIDES = [10, 50, 100];
const POINTS_A_RIDE = 2500;

const above = (list, now) => list.find((n) => n > now + 1e-9);
const plural = (n, one, many = `${one}s`) => `${n} more ${n === 1 ? one : many}`;

/**
 * @param {import('./profiles.js').Profile} profile
 * @param {Object} countries       the country index
 * @param {{rides: number, goal: number, met: boolean, remaining: number}} week   src/core/weeklyGoal.js
 * @returns {string}  e.g. "1 more stamp to finish Spice Route"
 */
export function nextGoal(profile, countries, week) {
  const { collected, total } = passportSummary(profile.passport, countries);
  const miles = profile.stats.totalDistanceM / M_PER_MILE;
  const rides = profile.stats.ridesCompleted;
  const goals = [];   // {left: roughly how many rides away, text}
  if (!week.met) goals.push({ left: week.remaining, text: `${plural(week.remaining, 'ride')} to reach your goal this week` });
  const nearest = journeyProgress(timesRight(profile.passport)).filter((j) => j.have > 0 && j.left.length > 0).sort((a, b) => a.left.length - b.left.length)[0];
  if (nearest) goals.push({ left: nearest.left.length / 3, text: `${plural(nearest.left.length, nearest.gold ? 'gold stamp' : 'stamp')} to finish ${nearest.journey.name}` });
  const level = travellerLevel(profile.stats.totalPoints);
  goals.push({ left: level.toNext / POINTS_A_RIDE, text: `${Math.ceil(level.toNext).toLocaleString('en-US')} more points to become ${/^[AEIOU]/.test(level.next.name) ? 'an' : 'a'} ${level.next.name}` });
  const stamps = above([...STAMPS, Math.ceil(total / 2), total], collected);
  if (stamps) goals.push({ left: (stamps - collected) / 4, text: `${plural(stamps - collected, 'new country', 'new countries')} for your ${stamps}-stamp badge` });
  const far = above(MILES, miles);
  if (far && far - miles < 10) goals.push({ left: (far - miles) / 4, text: far === 1 ? 'Ride your first mile' : `${Math.max(0.1, far - miles).toFixed(1)} more miles to reach ${far} in all` });
  const count = above(RIDES, rides);
  if (count) goals.push({ left: count - rides, text: `${plural(count - rides, 'ride')} to make ${count}` });
  goals.sort((a, b) => a.left - b.left);
  return goals[0].text;
}
