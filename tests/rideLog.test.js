import { test, assertEqual } from './harness.js';
import { createRideLogStore, summarizeLog, LOG_KEY, RIDES_LOGGED, STUCK_MS } from '../src/core/rideLog.js';

const memStore = () => { const m = new Map(); return { m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); } }; };
const about = { rider: 'p1', minutes: 20, pedals: 'test', version: 'v', settings: {} };

test('ride log: a ride is saved as it goes, with times from its start', () => {
  const store = memStore();
  const log = createRideLogStore(store).start(about, 5000, 100);
  log.note('road', 2100, { wait: 2 });
  const [saved] = createRideLogStore(store).list();
  assertEqual([saved.n, saved.at, saved.rider], [1, 5000, 'p1']);
  assertEqual(saved.events, [{ t: 2, e: 'road', wait: 2 }]);
});

test('ride log: only the newest rides are kept, oldest first', () => {
  const store = memStore();
  const logs = createRideLogStore(store);
  for (let i = 0; i < RIDES_LOGGED + 3; i++) logs.start(about, i, 0);
  assertEqual(logs.list().map((l) => l.n), Array.from({ length: RIDES_LOGGED }, (_, i) => i + 4));
  assertEqual(store.m.size, RIDES_LOGGED + 1, 'slots are reused');
});

test('ride log: damaged or full storage never breaks a ride', () => {
  const store = memStore();
  store.setItem(LOG_KEY, '{nope');
  const logs = createRideLogStore(store);
  logs.start(about, 0, 0);
  store.setItem(`${LOG_KEY}.1`, '{nope');
  assertEqual(logs.list(), []);
  const full = createRideLogStore({ getItem: () => null, setItem: () => { throw new Error('full'); } });
  full.start(about, 0, 0).note('end', 10);
});

test('ride log: speeds are thinned to one every five seconds', () => {
  const store = memStore();
  const logs = createRideLogStore(store);
  const log = logs.start(about, 0, 0);
  for (let t = 0; t <= 20000; t += 250) log.ride(5.04, t, true);
  log.note('end', 20000, { how: 'clock', score: 1 });
  assertEqual(logs.list()[0].speeds, [5, 5, 5, 5, 5]);
});

test('ride log: pedalling with no new view is noted once, stopping is not', () => {
  const store = memStore();
  const logs = createRideLogStore(store);
  const log = logs.start(about, 0, 0);
  for (let t = 0; t <= STUCK_MS * 2; t += 500) log.ride(0, t);
  assertEqual(logs.list()[0].events.length, 0, 'standing still');
  for (let t = STUCK_MS * 2; t <= STUCK_MS * 5; t += 500) log.ride(5, t);
  assertEqual(logs.list()[0].events.map((x) => x.e), ['stuck']);
});

test('ride log: the summary counts waits, answers and how it ended', () => {
  const store = memStore();
  const logs = createRideLogStore(store);
  const log = logs.start(about, 0, 0);
  log.note('road', 2000, { wait: 2 });
  log.ride(4, 2000, true);
  log.ride(0, 7000);
  log.note('question', 9000, { early: true });
  log.note('answer', 12000, { right: true, think: 3 });
  log.note('fly', 18000, { after: 6 });
  log.note('road', 22000, { wait: 4 });
  const cut = summarizeLog(logs.list()[0]);
  assertEqual([cut.ending, cut.waitMean, cut.waitMost, cut.thinkMean, cut.right, cut.answered, cut.early, cut.stoppedShare],
    ['cut off', 3, 4, 3, 1, 1, 1, 0.5]);
  log.note('end', 30000, { how: 'quit', score: 250 });
  log.note('rating', 33000, { fun: 'fun' });
  const s = summarizeLog(logs.list()[0]);
  assertEqual([s.ending, s.seconds, s.score, s.rating], ['quit', 30, 250, 'fun']);
});
