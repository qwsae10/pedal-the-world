import { test, assertEqual } from './harness.js';
import data from '../src/data/countries.js';
import { createCountryIndex } from '../src/core/countries.js';
import { nextGoal } from '../src/core/nextGoal.js';
import { cluesFor } from '../src/core/clues.js';

const countries = createCountryIndex(data);
const met = { rides: 3, goal: 3, met: true, remaining: 0 };
const rider = (stamps, miles, rides) => ({
  passport: Object.fromEntries(countries.playableCodes.slice(0, stamps).map((c) => [c, { firstAt: 1, count: 1 }])),
  stats: { totalDistanceM: miles * 1609.344, ridesCompleted: rides },
});

test('next goal: whichever is closest', () => {
  assertEqual(nextGoal(rider(9, 5, 3), countries, met), '1 new country for your 10-stamp badge'.replace('1 new', '1 more new'));
  assertEqual(nextGoal(rider(3, 9.5, 3), countries, met), '0.5 more miles to reach 10 in all');
  assertEqual(nextGoal(rider(3, 5, 9), countries, met), '1 more ride to make 10');
  assertEqual(nextGoal(rider(0, 0.2, 1), countries, { rides: 1, goal: 3, met: false, remaining: 2 }), 'Ride your first mile');
});

test('clues: the first helps, the second nearly tells', () => {
  assertEqual(cluesFor({ code: 'JP' }).map((c) => c.text),
    ['“Konnichiwa!” People here speak Japanese, and drive on the left.', 'Famous for sushi, cherry blossom and bullet trains.']);
  assertEqual(cluesFor({ code: 'GH' })[0].text, 'People here speak English and Twi.');
});
