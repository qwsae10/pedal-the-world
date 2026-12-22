import { test, assert, assertEqual } from './harness.js';
import data from '../src/data/countries.js';
import { createCountryIndex } from '../src/core/countries.js';
import { createProfileStore } from '../src/core/profiles.js';
import { recordRide, topScore, MIN_RIDE_M } from '../src/core/rideRecord.js';

const countries = createCountryIndex(data);
const memStore = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); } }; };
const blank = () => createProfileStore(memStore()).active();
const leg = (code, correct) => ({
  answer: countries.getCountry(code), guess: countries.getCountry(correct ? code : 'US'), correct, points: correct ? 100 : 0, choices: 3, legM: 320,
});
const ride = (over = {}) => ({
  minutes: 20, score: 1500, distanceM: 5000, elapsedMs: 1200000, bestStreak: 2,
  results: [leg('FR', true), leg('JP', false), leg('BR', true)],
  splits: [{ index: 0, ms: 400000 }, { index: 1, ms: 380000 }, { index: 2, ms: 395000 }], splitUnit: 'mi',
  ...over,
});

test('record: a first ride fills in totals, bests, stamps, badges and history', () => {
  const before = blank();
  const { profile, news } = recordRide(before, ride(), countries, 1000);
  assertEqual(before.stats.ridesCompleted, 0, 'the profile passed in is not changed');
  assertEqual([profile.stats.totalDistanceM, profile.stats.totalTimeMs, profile.stats.ridesCompleted], [5000, 1200000, 1]);
  assertEqual(profile.stats.countriesVisited, ['FR', 'JP', 'BR'], 'every country ridden in');
  assertEqual(profile.bests.highScores, { 20: 1500 });
  assertEqual(profile.bests.bestStreak, 2);
  assertEqual(profile.bests.fastestSplitMs, { mi: 380000, km: null });
  assertEqual(Object.keys(profile.passport).sort(), ['BR', 'FR'], 'stamps only for right answers');
  assertEqual(news.isNewHighScore, true);
  assertEqual(news.previousHighScore, 0);
  assertEqual(news.newStamps.map((c) => c.code), ['FR', 'BR']);
  assertEqual(news.bestSplit, { index: 1, ms: 380000 });
  assert(news.newBadges.some((b) => b.id === 'rides-1'), 'first ride badge');
  assert(news.newBadges.some((b) => b.id === 'distance-1mi'), 'first mile badge');
  assert(news.newBadges.some((b) => b.id === 'stamps-1'), 'first stamp badge');
  assertEqual(profile.rides, [{
    at: 1000, minutes: 20, score: 1500, distanceM: 5000, elapsedMs: 1200000, right: 2, total: 3, bestStreak: 2,
    splitsMs: [400000, 380000, 395000], splitUnit: 'mi',
  }]);
});

test('record: high scores are kept per ride length', () => {
  let p = recordRide(blank(), ride({ minutes: 20, score: 1500 }), countries, 1).profile;
  let r = recordRide(p, ride({ minutes: 10, score: 700 }), countries, 2);
  assertEqual(r.news.isNewHighScore, true, 'first 10-minute ride');
  p = r.profile;
  r = recordRide(p, ride({ minutes: 20, score: 1400 }), countries, 3);
  assertEqual([r.news.isNewHighScore, r.news.previousHighScore], [false, 1500]);
  r = recordRide(r.profile, ride({ minutes: 0, score: 9000 }), countries, 4);
  assertEqual(r.profile.bests.highScores, { 10: 700, 20: 1500, 0: 9000 });
  assertEqual(topScore(r.profile), 9000);
  assertEqual(topScore(blank()), 0);
});

test('record: a second ride only reports what is new', () => {
  const first = recordRide(blank(), ride(), countries, 1).profile;
  const { profile, news } = recordRide(first, ride({
    score: 1000, bestStreak: 1, results: [leg('FR', true), leg('KE', true)], splits: [{ index: 0, ms: 390000 }],
  }), countries, 2);
  assertEqual(news.isNewHighScore, false);
  assertEqual(news.newStamps.map((c) => c.code), ['KE']);
  assertEqual(news.bestSplit, null, 'no faster mile this time');
  assertEqual(news.isBestStreak, false);
  assert(!news.newBadges.some((b) => b.id === 'rides-1'), 'badges are earned once');
  assertEqual(profile.passport.FR.count, 2);
  assertEqual(profile.stats.ridesCompleted, 2);
  assertEqual(profile.rides.length, 2);
});

test('record: miles and kilometres keep separate best splits', () => {
  const p = recordRide(blank(), ride(), countries, 1).profile;
  const r = recordRide(p, ride({ splits: [{ index: 0, ms: 240000 }], splitUnit: 'km' }), countries, 2);
  assertEqual(r.profile.bests.fastestSplitMs, { mi: 380000, km: 240000 });
  assertEqual(r.news.bestSplit, { index: 0, ms: 240000 });
});

test('record: a ride with no questions answered still counts its distance', () => {
  const { profile, news } = recordRide(blank(), ride({ results: [], splits: [], score: 50, bestStreak: 0, distanceM: 500 }), countries, 1);
  assertEqual([profile.stats.ridesCompleted, profile.stats.totalDistanceM, profile.rides[0].total], [1, 500, 0]);
  assertEqual(news.newStamps, []);
  assertEqual(news.bestSplit, null);
});

test('record: starting and stopping at once is not kept', () => {
  const before = blank();
  const { profile, news } = recordRide(before, ride({ distanceM: MIN_RIDE_M - 1 }), countries, 1);
  assertEqual(news, null);
  assertEqual(profile.stats.ridesCompleted, 0);
  assertEqual(profile.rides.length, 0);
});

test('record: what it returns survives being saved and loaded', () => {
  const store = memStore();
  const ps = createProfileStore(store);
  ps.updateActive((p) => recordRide(p, ride(), countries, 5000).profile);
  const loaded = createProfileStore(store).active();
  assertEqual(loaded.bests.highScores, { 20: 1500 });
  assertEqual(loaded.passport.FR, { firstAt: 5000, count: 1 });
  assertEqual(loaded.rides[0].splitsMs, [400000, 380000, 395000]);
  assert(loaded.badges['rides-1'] === 5000);
});

test('record: every point counts towards her traveller level, and finished journeys are news', () => {
  const first = recordRide(blank(), ride({ score: 700, results: ['AU', 'NZ', 'ID'].map((c) => leg(c, true)) }), countries, 1);
  assertEqual([first.news.points, first.news.journeys], [{ before: 0, after: 700, isNewLevel: false }, []]);
  const second = recordRide(first.profile, ride({ score: 200, results: [leg('PH', true)] }), countries, 2);
  assertEqual(second.news.points, { before: 700, after: 900, isNewLevel: true });
  assertEqual(second.news.journeys.map((j) => j.id), ['south-seas']);
});
