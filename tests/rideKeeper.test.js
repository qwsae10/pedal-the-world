import { test, assert, assertEqual } from './harness.js';
import data from '../src/data/countries.js';
import { createCountryIndex } from '../src/core/countries.js';
import { createProfileStore } from '../src/core/profiles.js';
import { createRideKeeper } from '../src/core/rideKeeper.js';

const countries = createCountryIndex(data);
const FR = countries.getCountry('FR');
const ride = (m) => ({ minutes: 20, score: m, distanceM: m, elapsedMs: 60000, bestStreak: 1, results: [{ answer: FR, correct: true }], splits: [], splitUnit: 'mi' });

function setup() {
  const map = new Map();
  const store = { getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, v) };
  const open = () => { const profiles = createProfileStore(store); return { profiles, keeper: createRideKeeper({ store, profiles, countries }) }; };
  return { store, map, open };
}

test('ride keeper: a ride cut off by turning the bike off is recorded once', () => {
  const app = setup();
  const first = app.open();
  const id = first.profiles.active().id;
  first.keeper.keep(id, ride(500), 1);
  first.keeper.keep(id, ride(900), 2);
  const again = app.open();
  const { news } = again.keeper.recover();
  assertEqual(news.newStamps.map((c) => c.code), ['FR']);
  assertEqual([again.profiles.active().stats.totalDistanceM, again.profiles.active().stats.ridesCompleted], [900, 1]);
  assertEqual(again.keeper.recover(), null);
  assertEqual(app.open().keeper.recover(), null);
});

test('ride keeper: a ride that ended properly is not recorded twice', () => {
  const app = setup();
  const { profiles, keeper } = app.open();
  const id = profiles.active().id;
  keeper.keep(id, ride(500), 1);
  keeper.finish(id, ride(600), 2);
  assertEqual(app.open().keeper.recover(), null);
  assertEqual(app.open().profiles.active().stats.totalDistanceM, 600);
});

test('ride keeper: goes to the rider who rode it, and shrugs off a damaged save', () => {
  const app = setup();
  const { profiles, keeper } = app.open();
  const id = profiles.active().id;
  keeper.keep(id, ride(500), 1);
  profiles.add({ name: 'Dad' }, 5);
  keeper.recover();
  assertEqual(profiles.active().stats.ridesCompleted, 0);
  profiles.setActive(id);
  assertEqual(profiles.active().stats.ridesCompleted, 1);
  app.map.set('bikeapp.rideinprogress.v1', '{"ride":');
  assertEqual(keeper.recover(), null);
  keeper.keep('gone', ride(500), 1);
  assert(keeper.recover().news === null || keeper.recover() === null);
});
