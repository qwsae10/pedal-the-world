import { test, assert, assertEqual } from './harness.js';
import data from '../src/data/countries.js';
import { createCountryIndex } from '../src/core/countries.js';
import {
  addRideToPassport, passportSummary, BADGES, continentBadges, earnedBadges, addNewBadges,
} from '../src/core/passport.js';

const countries = createCountryIndex(data);
const MILE_M = 1609.344;
const c = (code) => countries.getCountry(code);

/** A ride result the way tourGame records it. */
function result(answerCode, guessCode) {
  const answer = c(answerCode);
  const guess = c(guessCode);
  return { answer, guess, correct: answer.code === guess.code, points: 100, choices: 4, legM: 300 };
}

/** A tiny index with a one-country continent, to test continent badges cheaply. */
const tiny = {
  playableCodes: ['AA', 'BB', 'CC'],
  getCountry: (code) => ({
    AA: { code: 'AA', name: 'Alpha', continent: 'Islands' },
    BB: { code: 'BB', name: 'Bravo', continent: 'North Land' },
    CC: { code: 'CC', name: 'Charlie', continent: 'North Land' },
  })[code] || null,
};

/** Stamps every playable code in the real index. */
function fullPassport() {
  const p = {};
  for (const code of countries.playableCodes) p[code] = { firstAt: 1, count: 1 };
  return p;
}

test('passport: only correct answers earn stamps, in ride order', () => {
  const { passport, newStamps } = addRideToPassport({}, [
    result('JP', 'JP'), result('FR', 'DE'), result('BR', 'BR'),
  ], 1000);
  assertEqual(Object.keys(passport).sort(), ['BR', 'JP']);
  assertEqual(passport.JP, { firstAt: 1000, count: 1 });
  assertEqual(newStamps.map((s) => s.code), ['JP', 'BR']);
  assertEqual(newStamps[0], c('JP'));
});

test('passport: a country right twice in one ride counts twice but is new once', () => {
  const { passport, newStamps } = addRideToPassport({}, [result('KE', 'KE'), result('KE', 'KE')], 5);
  assertEqual(passport.KE, { firstAt: 5, count: 2 });
  assertEqual(newStamps.map((s) => s.code), ['KE']);
});

test('passport: an old stamp keeps its first date and is not new again', () => {
  const before = { FR: { firstAt: 10, count: 3 } };
  const { passport, newStamps } = addRideToPassport(before, [result('FR', 'FR'), result('ES', 'ES')], 99);
  assertEqual(passport.FR, { firstAt: 10, count: 4 });
  assertEqual(passport.ES, { firstAt: 99, count: 1 });
  assertEqual(newStamps.map((s) => s.code), ['ES']);
});

test('passport: adding a ride does not change its inputs', () => {
  const before = { FR: { firstAt: 10, count: 1 } };
  const results = [result('FR', 'FR'), result('JP', 'JP')];
  const snapshot = JSON.stringify({ before, results });
  addRideToPassport(before, results, 50);
  assertEqual(JSON.stringify({ before, results }), snapshot);
});

test('passport: null or malformed passports and results are handled quietly', () => {
  for (const bad of [null, undefined, 'x', 7, []]) {
    const { passport, newStamps } = addRideToPassport(bad, null, 1);
    assertEqual(passport, {});
    assertEqual(newStamps, []);
  }
  // Broken stamp entries are dropped; a stamp with a bad count still counts once.
  const { passport } = addRideToPassport({ FR: 'yes', JP: null, BR: { count: -2 }, US: { firstAt: 4, count: 2.7 } }, [], 1);
  assertEqual(passport, { BR: { firstAt: null, count: 1 }, US: { firstAt: 4, count: 2 } });
});

test('passport: results with missing fields earn nothing', () => {
  const { passport, newStamps } = addRideToPassport({}, [
    null,
    { correct: true },
    { correct: true, answer: { name: 'No code' } },
    { answer: c('FR'), guess: c('FR') },
    { answer: c('JP'), guess: null, correct: null },
    { answer: c('BR'), correct: 'true' },
    result('IN', 'IN'),
  ], 1);
  assertEqual(Object.keys(passport), ['IN']);
  assertEqual(newStamps.map((s) => s.code), ['IN']);
});

test('passport: summary groups playable countries by continent, sorted by name', () => {
  const s = passportSummary({ FR: { firstAt: 7, count: 2 }, JP: { firstAt: 8, count: 1 } }, countries);
  assertEqual(s.total, countries.playableCodes.length);
  assertEqual(s.collected, 2);
  const names = s.continents.map((g) => g.continent);
  assertEqual(names, names.slice().sort());
  assertEqual(s.continents.reduce((n, g) => n + g.total, 0), s.total);
  const europe = s.continents.find((g) => g.continent === 'Europe');
  assertEqual(europe.collected, 1);
  const order = europe.countries.map((x) => x.name);
  assertEqual(order, order.slice().sort((a, b) => a.localeCompare(b, 'en')));
  assertEqual(europe.countries.find((x) => x.code === 'FR'), { code: 'FR', name: 'France', stamped: true, count: 2, firstAt: 7 });
  assertEqual(europe.countries.find((x) => x.code === 'DE'), { code: 'DE', name: 'Germany', stamped: false, count: 0, firstAt: null });
});

test('passport: summary ignores stamps for countries that are not playable', () => {
  const s = passportSummary({ AQ: { firstAt: 1, count: 1 }, ZZ: { firstAt: 1, count: 1 }, FR: { firstAt: 1, count: 1 } }, countries);
  assertEqual(s.collected, 1);
  const all = s.continents.flatMap((g) => g.countries.map((x) => x.code));
  assert(!all.includes('AQ') && !all.includes('ZZ'), 'only playable codes listed');
  assertEqual(passportSummary(null, countries).collected, 0);
});

test('passport: every badge has a unique id, a name and a sentence', () => {
  const all = [...BADGES, ...continentBadges(countries)];
  assertEqual(new Set(all.map((b) => b.id)).size, all.length);
  for (const b of all) {
    assertEqual(Object.keys(b), ['id', 'name', 'text'], b.id);
    assert(b.name.length > 0 && b.name.length <= 20, `short name for ${b.id}`);
    assert(/\.$/.test(b.text), `text for ${b.id} is a sentence`);
  }
  assertEqual(continentBadges(countries).map((b) => b.id), [
    'continent-africa', 'continent-asia', 'continent-europe',
    'continent-north-america', 'continent-oceania', 'continent-south-america',
  ]);
});

test('passport: distance badges use exact mile thresholds', () => {
  const at = (m) => earnedBadges({ totalDistanceM: m }, countries).filter((id) => id.startsWith('distance'));
  assertEqual(at(MILE_M - 0.01), []);
  assertEqual(at(MILE_M), ['distance-1mi']);
  assertEqual(at(10 * MILE_M), ['distance-1mi', 'distance-10mi']);
  assertEqual(at(26.2 * MILE_M - 0.01), ['distance-1mi', 'distance-10mi']);
  assertEqual(at(26.2 * MILE_M), ['distance-1mi', 'distance-10mi', 'distance-marathon']);
  assertEqual(at(100 * MILE_M), ['distance-1mi', 'distance-10mi', 'distance-marathon', 'distance-100mi']);
});

test('passport: ride and streak badges follow their counts', () => {
  const ids = (p) => earnedBadges(p, countries);
  assertEqual(ids({ ridesCompleted: 9, bestStreak: 2 }), ['rides-1']);
  assertEqual(ids({ ridesCompleted: 10, bestStreak: 3 }), ['rides-1', 'rides-10', 'streak-3']);
  assertEqual(ids({ ridesCompleted: 50, bestStreak: 10 }), ['rides-1', 'rides-10', 'rides-50', 'streak-3', 'streak-5', 'streak-10']);
  // Missing or junk numbers count as zero.
  assertEqual(ids(null), []);
  assertEqual(ids({ totalDistanceM: NaN, ridesCompleted: '5', bestStreak: Infinity }), []);
});

test('passport: stamp badges count playable stamps only, half rounds up', () => {
  const codes = countries.playableCodes;
  const half = Math.ceil(codes.length / 2);
  const stampsOf = (n, extra = {}) => {
    const p = { ...extra };
    for (const code of codes.slice(0, n)) p[code] = { firstAt: 1, count: 1 };
    return earnedBadges({ passport: p }, countries).filter((id) => id.startsWith('stamps'));
  };
  assertEqual(stampsOf(0, { AQ: { firstAt: 1, count: 1 } }), []);
  assertEqual(stampsOf(1), ['stamps-1']);
  assertEqual(stampsOf(25), ['stamps-1', 'stamps-10', 'stamps-25']);
  assertEqual(stampsOf(half - 1), ['stamps-1', 'stamps-10', 'stamps-25']);
  assertEqual(stampsOf(half), ['stamps-1', 'stamps-10', 'stamps-25', 'stamps-half']);
  assertEqual(stampsOf(codes.length), ['stamps-1', 'stamps-10', 'stamps-25', 'stamps-half', 'stamps-all']);
});

test('passport: a continent badge needs every playable country in it', () => {
  const p = fullPassport();
  delete p.NZ;
  const ids = earnedBadges({ passport: p }, countries);
  assert(!ids.includes('continent-oceania'), 'Oceania is missing New Zealand');
  assert(ids.includes('continent-europe') && ids.includes('continent-africa'), 'complete continents earned');
  assert(!ids.includes('stamps-all'), 'not every country');
  assert(earnedBadges({ passport: fullPassport() }, countries).includes('stamps-all'), 'every country');
});

test('passport: a continent with one playable country is earned by that one stamp', () => {
  assertEqual(continentBadges(tiny), [
    { id: 'continent-islands', name: 'All of Islands', text: 'Stamp every country in Islands.' },
    { id: 'continent-north-land', name: 'All of North Land', text: 'Stamp every country in North Land.' },
  ]);
  const ids = earnedBadges({ passport: { AA: { firstAt: 1, count: 1 }, BB: { firstAt: 1, count: 1 } } }, tiny);
  assertEqual(ids, ['stamps-1', 'stamps-half', 'continent-islands']);
});

test('passport: new badges are reported once, in order, and old dates are kept', () => {
  const progress = { totalDistanceM: 2 * MILE_M, ridesCompleted: 1, bestStreak: 3, passport: { AA: { firstAt: 1, count: 1 } } };
  const first = addNewBadges(null, progress, tiny, 100);
  const ids = ['distance-1mi', 'rides-1', 'streak-3', 'stamps-1', 'continent-islands'];
  assertEqual(first.newBadges.map((b) => b.id), ids);
  assertEqual(first.newBadges[0], BADGES[0]);
  assertEqual(Object.keys(first.badges), ids);
  assert(ids.every((id) => first.badges[id] === 100), 'stamped with the given time');

  const again = addNewBadges(first.badges, progress, tiny, 200);
  assertEqual(again.newBadges, []);
  assertEqual(again.badges, first.badges);

  const more = addNewBadges(first.badges, { ...progress, ridesCompleted: 10 }, tiny, 300);
  assertEqual(more.newBadges.map((b) => b.id), ['rides-10']);
  assertEqual(more.badges['rides-1'], 100);
  assertEqual(more.badges['rides-10'], 300);
});

test('passport: badges are never taken away and the input map is not changed', () => {
  const before = { 'stamps-all': 5, 'rides-1': 6, junk: 'yes' };
  const snapshot = JSON.stringify(before);
  const { badges, newBadges } = addNewBadges(before, { ridesCompleted: 1 }, countries, 9);
  assertEqual(JSON.stringify(before), snapshot);
  assertEqual(newBadges, []);
  // Held badges stay even though progress no longer qualifies; non-number values are dropped.
  assertEqual(badges, { 'stamps-all': 5, 'rides-1': 6 });
});
