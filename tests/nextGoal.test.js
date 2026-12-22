import { test, assertEqual } from './harness.js';
import data from '../src/data/countries.js';
import { createCountryIndex } from '../src/core/countries.js';
import { nextGoal } from '../src/core/nextGoal.js';

const countries = createCountryIndex(data);
const met = { rides: 3, goal: 3, met: true, remaining: 0 };
const rider = (stamps, miles, rides, points = 3000) => ({
  passport: Object.fromEntries(countries.playableCodes.slice(0, stamps).map((c) => [c, { firstAt: 1, count: 1 }])),
  stats: { totalDistanceM: miles * 1609.344, ridesCompleted: rides, totalPoints: points },
});

test('next goal: whichever is closest', () => {
  assertEqual(nextGoal(rider(9, 5, 3), countries, met), '1 more new country for your 10-stamp badge');
  assertEqual(nextGoal(rider(3, 9.5, 3), countries, met), '0.5 more miles to reach 10 in all');
  assertEqual(nextGoal(rider(0, 5, 9, 6500), countries, met), '1 more ride to make 10');
  assertEqual(nextGoal(rider(0, 0.2, 1), countries, { rides: 1, goal: 3, met: false, remaining: 2 }), 'Ride your first mile');
  assertEqual(nextGoal(rider(3, 5, 3, 5700), countries, met), '300 more points to become a Wanderer');
});

test('next goal: a journey with one country to go comes before a badge that is far off', () => {
  const r = rider(0, 5, 3);
  r.passport = Object.fromEntries(['AU', 'NZ', 'ID', 'FR', 'DE'].map((c) => [c, { firstAt: 1, count: 1 }]));
  assertEqual(nextGoal(r, countries, met), '1 more stamp to finish South Seas');
});
