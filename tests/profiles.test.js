import { test, assert, assertEqual, assertClose } from './harness.js';
import { createProfileStore, SAVE_KEY, MAX_PROFILES, RIDES_KEPT, AVATARS } from '../src/core/profiles.js';
import { SETTINGS, defaultSettings, cleanSettings, isValidSetting } from '../src/core/settings.js';

function memStore(initial = {}) {
  const m = new Map(Object.entries(initial));
  return { m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); } };
}
const saved = (store) => JSON.parse(store.m.get(SAVE_KEY));

test('settings: every default is one of its own choices, in miles and in kilometres', () => {
  for (const d of SETTINGS) {
    assert(isValidSetting(d.key, d.default, 'mi'), `${d.key} default (mi)`);
    assert(isValidSetting(d.key, d.default, 'km'), `${d.key} default (km)`);
    for (const units of ['mi', 'km']) {
      const opts = d.options(units);
      assert(opts.length >= 2, `${d.key} offers a choice`);
      assert(opts.every((o) => typeof o.label === 'string' && o.label.length > 0), `${d.key} labels`);
    }
  }
});

test('settings: distances and speeds are labelled in the rider\'s units', () => {
  const leg = SETTINGS.find((d) => d.key === 'legLengthM');
  assertEqual(leg.options('mi').map((o) => o.label), ['0.1 mi', '0.2 mi', '0.3 mi', '0.5 mi']);
  assertEqual(leg.options('km').map((o) => o.label), ['160 m', '320 m', '480 m', '800 m']);
  const sprint = SETTINGS.find((d) => d.key === 'sprintTargetMps');
  assertEqual(sprint.options('mi')[2].label, '12 mph');
  assertEqual(sprint.options('km')[2].label, '20 km/h');
});

test('settings: cleaning keeps good values, replaces bad ones and drops unknown keys', () => {
  const s = cleanSettings({ units: 'km', rideStyle: 'glide', legLengthM: 123, questions: 'medium', nonsense: 1 });
  assertEqual(s.units, 'km');
  assertEqual(s.rideStyle, 'glide');
  assertEqual(s.legLengthM, defaultSettings().legLengthM, 'not one of the choices');
  assertEqual(s.questions, 'medium');
  assert(!('nonsense' in s));
  assertEqual(cleanSettings(null), defaultSettings());
});

test('settings: a sprint target saved in mph is still valid after switching to kilometres', () => {
  const mph12 = 12 * 0.44704;
  assert(isValidSetting('sprintTargetMps', mph12, 'km'));
  assertClose(cleanSettings({ units: 'km', sprintTargetMps: mph12 }).sprintTargetMps, mph12, 1e-9);
});

test('settings: pedal gearing is labelled by the speed it gives', () => {
  const gear = SETTINGS.find((d) => d.key === 'gearM');
  assertEqual(gear.options('mi')[2].label, '12 mph at 60 turns a minute');
  assertEqual(gear.options('km')[2].label, '20 km/h at 60 turns a minute');
  assertEqual(defaultSettings().gearM, 5.5);
});

test('settings: a save from before "Questions" keeps how hard she had made them', () => {
  const old = { choicesStart: 5, choicesEnd: 2 };
  assertEqual(cleanSettings({ ...old, optionDifficulty: 'hard' }).questions, 'hard');
  assertEqual(cleanSettings({ ...old, optionDifficulty: 'easy' }).questions, 'easy');
  assertEqual(cleanSettings({ ...old, optionDifficulty: 'normal' }).questions, 'auto');
  assertEqual(cleanSettings({ optionDifficulty: 'hard', questions: 'easy' }).questions, 'easy');
});

test('profiles: a first run makes one rider with default settings', () => {
  const store = memStore();
  const ps = createProfileStore(store);
  const list = ps.list();
  assertEqual(list.length, 1);
  assertEqual(list[0].name, 'Rider 1');
  assert(list[0].active);
  assertEqual(ps.settings(), defaultSettings());
  assertEqual(ps.active().stats.ridesCompleted, 0);
});

test('profiles: what the first version saved becomes the first rider', () => {
  const store = memStore({
    'bikeapp.stats.v1': JSON.stringify({ highScore: 400, totalDistanceM: 12345, ridesCompleted: 7, countriesVisited: ['FR', 'JP', 'FR'] }),
    'bikeapp.rideStyle.v1': 'lapse',
    'bikeapp.multiplier.v1': '5',
    'bikeapp.rideLength.v1': '30',
    'bikeapp.muted.v1': '1',
  });
  const p = createProfileStore(store).active();
  assertEqual(p.stats.totalDistanceM, 12345);
  assertEqual(p.stats.ridesCompleted, 7);
  assertEqual(p.stats.countriesVisited, ['FR', 'JP']);
  assertEqual(p.bests.highScores, {}, 'the old game\'s high score does not carry over');
  assertEqual([p.settings.rideStyle, p.settings.travelMultiplier, p.settings.rideMinutes, p.settings.sound], ['lapse', 5, 30, false]);
});

test('profiles: adding, switching, renaming and removing riders', () => {
  const store = memStore();
  const ps = createProfileStore(store);
  const mum = ps.add({ name: '  Mum  ' }, 1000);
  assertEqual(mum.name, 'Mum');
  assertEqual(mum.createdAt, 1000);
  assert(mum.avatar !== ps.list()[0].avatar, 'gets a picture nobody else has');
  assertEqual(ps.active().id, mum.id, 'a new rider becomes the active one');
  const guest = ps.add({}, 2000);
  assertEqual(guest.name, 'Rider 3');
  assert(ps.setActive('p1'));
  assert(!ps.setActive('nobody'));
  assert(ps.rename(mum.id, 'A very long name that will not fit'));
  assertEqual(ps.list()[1].name.length <= 16, true);
  assert(ps.rename(mum.id, '   '), 'an empty name keeps the old one');
  assert(ps.list()[1].name.length > 0);
  assert(ps.setAvatar(guest.id, AVATARS[5]));
  assert(!ps.setAvatar(guest.id, 'x'));
  assert(ps.remove('p1'));
  assertEqual(ps.active().id, mum.id, 'removing the active rider hands over to the first one left');
  assert(ps.remove(guest.id));
  assert(!ps.remove(mum.id), 'the last rider stays');
  assertEqual(ps.add({}, 3000).id, 'p4', 'ids are never reused');
});

test('profiles: the list is capped', () => {
  const ps = createProfileStore(memStore());
  for (let i = 1; i < MAX_PROFILES; i++) assert(ps.add({}, i) !== null);
  assert(!ps.canAdd());
  assertEqual(ps.add({}, 99), null);
  assertEqual(ps.list().length, MAX_PROFILES);
});

test('profiles: settings belong to each rider', () => {
  const ps = createProfileStore(memStore());
  assert(ps.setSetting('units', 'km'));
  assert(!ps.setSetting('units', 'furlongs'));
  assert(!ps.setSetting('nonsense', 1));
  ps.add({ name: 'Mum' }, 1);
  assertEqual(ps.settings().units, 'mi', 'a new rider starts from the defaults');
  ps.setActive('p1');
  assertEqual(ps.settings().units, 'km');
});

test('profiles: records are saved, reloaded and kept apart', () => {
  const store = memStore();
  const ps = createProfileStore(store);
  ps.updateActive((p) => {
    p.stats.totalDistanceM += 5000;
    p.stats.ridesCompleted += 1;
    p.bests.highScores['20'] = 1800;
    p.passport.FR = { firstAt: 10, count: 2 };
    p.badges['first-ride'] = 10;
    p.rides.push({ at: 10, minutes: 20, score: 1800, distanceM: 5000, elapsedMs: 1200000, right: 9, total: 12, bestStreak: 4, splitsMs: [400000, 390000, 0], splitUnit: 'mi' });
    p.id = 'hacked';
    p.settings.units = 'km';
    return p;
  });
  ps.add({ name: 'Mum' }, 20);
  const again = createProfileStore(store);
  assertEqual(again.active().name, 'Mum');
  assertEqual(again.active().stats.totalDistanceM, 0);
  again.setActive('p1');
  const p = again.active();
  assertEqual(p.id, 'p1', 'identity cannot be changed through updateActive');
  assertEqual(p.settings.units, 'mi', 'nor settings');
  assertEqual(p.bests.highScores, { 20: 1800 });
  assertEqual(p.passport, { FR: { firstAt: 10, count: 2 } });
  assertEqual(p.rides[0].splitsMs, [400000, 390000], 'bad split dropped');
  assertEqual(saved(store).version, 2);
});

test('profiles: active() hands out copies', () => {
  const ps = createProfileStore(memStore());
  const p = ps.active();
  p.stats.totalDistanceM = 999;
  p.settings.units = 'km';
  assertEqual(ps.active().stats.totalDistanceM, 0);
  assertEqual(ps.settings().units, 'mi');
});

test('profiles: only the most recent rides are kept', () => {
  const ps = createProfileStore(memStore());
  ps.updateActive((p) => {
    for (let i = 0; i < RIDES_KEPT + 10; i++) p.rides.push({ at: i, minutes: 10, score: i, distanceM: 1, elapsedMs: 1, right: 0, total: 0, bestStreak: 0, splitsMs: [], splitUnit: 'mi' });
    return p;
  });
  const rides = ps.active().rides;
  assertEqual(rides.length, RIDES_KEPT);
  assertEqual(rides[rides.length - 1].at, RIDES_KEPT + 9);
});

test('profiles: resetting wipes records and keeps the rider', () => {
  const ps = createProfileStore(memStore());
  ps.rename('p1', 'Mum');
  ps.setSetting('units', 'km');
  ps.updateActive((p) => { p.stats.ridesCompleted = 3; p.passport.FR = { firstAt: 1, count: 1 }; return p; });
  const p = ps.resetActive();
  assertEqual([p.name, p.settings.units, p.stats.ridesCompleted, Object.keys(p.passport).length], ['Mum', 'km', 0, 0]);
});

test('profiles: a damaged save never breaks the app', () => {
  for (const raw of ['{not json', '[]', '{"profiles":[]}', '{"profiles":"x"}', 'null']) {
    const ps = createProfileStore(memStore({ [SAVE_KEY]: raw }));
    assertEqual(ps.list().length, 1, raw);
  }
  const ps = createProfileStore(memStore({ [SAVE_KEY]: JSON.stringify({
    activeId: 'gone',
    profiles: [
      { id: 'p3', name: 5, avatar: 'x', settings: { units: 'parsecs' }, stats: { totalDistanceM: -4, countriesVisited: 'FR' }, passport: { fr: {}, DE: { count: 2 } }, rides: 'none' },
      { id: 'p3', name: 'Twin' },
      null,
    ],
  }) }));
  const list = ps.list();
  assertEqual(list.map((x) => [x.id, x.name]), [['p3', 'Rider 1'], ['p1', 'Twin']], 'junk dropped; the rider with a clashing id is kept under a new one');
  const p = ps.active();
  assertEqual(p.id, 'p3', 'falls back to the first rider');
  assertEqual([p.name, p.settings.units, p.stats.totalDistanceM, p.stats.countriesVisited.length, p.rides.length], ['Rider 1', 'mi', 0, 0, 0]);
  assertEqual(p.passport, { DE: { firstAt: 0, count: 2 } });
  assertEqual(ps.add({}, 1).id, 'p4', 'new ids start after the highest in use');
});

test('profiles: a store that throws is survived', () => {
  const ps = createProfileStore({ getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } });
  assertEqual(ps.list().length, 1);
  assert(ps.setSetting('units', 'km'));
  assertEqual(ps.settings().units, 'km', 'works in memory for this visit');
});

test('profiles: points from before they were counted come from the rides kept', () => {
  const store = memStore();
  store.setItem(SAVE_KEY, JSON.stringify({ version: 2, activeId: 'p1', profiles: [{ id: 'p1', stats: { ridesCompleted: 2 }, rides: [{ at: 1, score: 1200 }, { at: 2, score: 900 }] }] }));
  assertEqual(createProfileStore(store).active().stats.totalPoints, 2100);
  store.setItem(SAVE_KEY, JSON.stringify({ version: 2, activeId: 'p1', profiles: [{ id: 'p1', stats: { totalPoints: 50 }, rides: [{ at: 1, score: 1200 }] }] }));
  assertEqual(createProfileStore(store).active().stats.totalPoints, 50);
});
