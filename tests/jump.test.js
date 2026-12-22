import { test, assert, assertEqual, assertClose } from './harness.js';
import { createJumpPlanner, styleHasBar } from '../src/core/jumpPlanner.js';

const CONFIG = {
  LEAP_LENGTH_M: 60, LAPSE_LENGTH_M: 120, LAPSE_FRAMES: 4,
  BURST_STEP_MS: 100, BURST_GROW: 1.1, VIEW_DRIFT: 0.25, VIEW_LEAD_MS: 1000,
};
const LOAD_MS = 300;

/** In-memory PanoStage: a slot is ready LOAD_MS after it was asked for. */
function fakeStage() {
  const slots = [{ id: null, at: 0 }, { id: null, at: 0 }];
  const s = {
    front: 0,
    busy: false,
    log: [],
    scale: 1,
    get back() { return s.front === 0 ? 1 : 0; },
    get count() { return slots.length; },
    ensure(n) { while (slots.length < n) slots.push({ id: null, at: 0 }); },
    idOf: (i) => slots[i].id,
    load(i, id, heading, now) {
      if (slots[i].id !== id) { slots[i] = { id, at: now, heading }; s.log.push(`load ${i} ${id}`); }
    },
    ready: (i, now) => slots[i].id !== null && now - slots[i].at >= LOAD_MS,
    setScale(x) { s.scale = x; },
    swap() { s.front = s.back; s.log.push(`swap ${slots[s.front].id}`); },
    kick() { s.log.push('kick'); },
    whoosh() { s.front = s.back; s.log.push(`whoosh ${slots[s.front].id}`); },
    show(i) { s.front = i; s.log.push(`show ${slots[i].id}`); },
    surge() {},
    settle() {},
    onScreen: () => slots[s.front].id,
  };
  return s;
}

/** A ride along panoramas p0, p1, ... spaced 10 m apart at 10 m/s of travel. */
function rider(planner, { speedMps = 10, multiplier = 1 } = {}) {
  let now = 0;
  let travelM = 0;
  let index = 0;
  const state = (moved) => ({
    pano: { id: `p${index}`, lat: 0, lng: 0, links: [] },
    heading: 90, nextHeading: 90, nextPanoId: `p${index + 1}`,
    speedMps, multiplier, distanceM: travelM / multiplier, travelM, pendingM: travelM - index * 10,
    moved,
  });
  planner.onState(state(false), now, { snap: true });
  return {
    get now() { return now; },
    get travelM() { return travelM; },
    last: null,
    /** Advances in 50 ms frames, feeding a state whenever a panorama is reached. */
    ride(ms) {
      for (let t = 0; t < ms; t += 50) {
        now += 50;
        travelM += (speedMps * multiplier * 50) / 1000;
        const reached = Math.floor(travelM / 10 + 1e-9);
        while (index < reached) { index++; planner.onState(state(true), now); }
        this.last = planner.frame(now, travelM);
      }
      return this.last;
    },
  };
}

test('jump: only leap and lapse have a bar', () => {
  assertEqual(['glide', 'cut', 'hop', 'leap', 'lapse'].map(styleHasBar), [false, false, false, true, true]);
});

test('jump: a snap shows the place at once in the front slot', () => {
  const stage = fakeStage();
  const r = rider(createJumpPlanner({ stage, style: 'leap', config: CONFIG }));
  assertEqual(stage.onScreen(), 'p0');
  assertEqual(stage.log, ['load 0 p0']);
  assertEqual(r.now, 0);
});

test('jump: cut shows every panorama once it has loaded, and has no bar', () => {
  const stage = fakeStage();
  const arrivals = [];
  const r = rider(createJumpPlanner({ stage, style: 'cut', config: CONFIG, onArrive: (h) => arrivals.push(h) }));
  const info = r.ride(5000);
  assertEqual(info, null);
  const swaps = stage.log.filter((l) => l.startsWith('swap')).map((l) => l.split(' ')[1]);
  assertEqual(swaps, ['p1', 'p2', 'p3', 'p4', 'p5']);
  assert(arrivals.every((h) => h === 'cut'));
  assert(!stage.log.includes('kick'));
});

test('jump: hop adds a kick to each cut', () => {
  const stage = fakeStage();
  const r = rider(createJumpPlanner({ stage, style: 'hop', config: CONFIG }));
  r.ride(3000);
  const swaps = stage.log.filter((l) => l.startsWith('swap')).length;
  assertEqual(stage.log.filter((l) => l === 'kick').length, swaps);
  assert(swaps >= 2);
});

test('jump: cut skips panoramas rather than starving when they arrive faster than they load', () => {
  const stage = fakeStage();
  const r = rider(createJumpPlanner({ stage, style: 'cut', config: CONFIG }), { speedMps: 10, multiplier: 5 });   // 5 panoramas a second
  r.ride(4000);
  const swaps = stage.log.filter((l) => l.startsWith('swap')).map((l) => +l.split('p')[2]);
  assert(swaps.length >= 8, `showed ${swaps.length}`);
  assert(swaps.every((n, i) => i === 0 || n > swaps[i - 1]), 'always forwards');
  assert(swaps[swaps.length - 1] >= 190 / 10 - 5, 'keeps up with the rider');
});

test('jump: leap holds the view until the bar is full, then whooshes to where the rider is', () => {
  const stage = fakeStage();
  const arrivals = [];
  const r = rider(createJumpPlanner({ stage, style: 'leap', config: CONFIG, onArrive: (h) => arrivals.push(h) }));
  let info = r.ride(4000);                       // 40 m of 60
  assertEqual(stage.onScreen(), 'p0');
  assertClose(info.frac, 40 / 60, 0.02);
  assertClose(stage.scale, 1 + 0.25 * (40 / 60), 0.01, 'drifts in');
  assertEqual(stage.log.length, 1, 'nothing loaded yet');
  info = r.ride(1500);                           // 55 m: inside the 1 s lead
  assert(stage.log.some((l) => l.startsWith('load 1')), 'next view loading out of sight');
  assertEqual(stage.onScreen(), 'p0');
  info = r.ride(700);                            // past 60 m
  assertEqual(arrivals, ['whoosh']);
  assert(['p5', 'p6'].includes(stage.onScreen()), stage.onScreen());
  assert(info.frac < 0.15, 'bar starts again');
});

test('jump: leap never loads or swaps while a whoosh is playing', () => {
  const stage = fakeStage();
  const r = rider(createJumpPlanner({ stage, style: 'leap', config: CONFIG }));
  r.ride(5000);
  stage.busy = true;
  const before = stage.log.length;
  r.ride(3000);
  assertEqual(stage.log.length, before);
  stage.busy = false;
  r.ride(500);
  assert(stage.log.length > before);
});

test('jump: leap waits at the flag for a view that is still loading', () => {
  const stage = fakeStage();
  const r = rider(createJumpPlanner({ stage, style: 'leap', config: { ...CONFIG, VIEW_LEAD_MS: 0 } }));
  const info = r.ride(6000);                     // at 60 m, load only just asked for
  assertEqual(stage.onScreen(), 'p0');
  assertEqual(info.frac, 1);
  r.ride(400);
  assert(stage.onScreen() !== 'p0');
});

test('jump: lapse loads its frames into separate hidden slots, then shows them in order', () => {
  const stage = fakeStage();
  const events = [];
  const planner = createJumpPlanner({
    stage, style: 'lapse', config: CONFIG,
    onArrive: (h) => events.push(h), onBurst: (on) => events.push(on ? 'burst on' : 'burst off'),
  });
  assertEqual(stage.count, CONFIG.LAPSE_FRAMES + 1);
  const r = rider(planner);
  r.ride(11000);                                 // 110 m of 120: all frames asked for, nothing shown
  const loads = stage.log.filter((l) => l.startsWith('load')).slice(1);
  assertEqual(loads.length, 4);
  assertEqual(new Set(loads.map((l) => l.split(' ')[1])).size, 4, 'four different slots');
  assert(loads.every((l) => l.split(' ')[1] !== '0'), 'never the slot on screen');
  assertEqual(stage.onScreen(), 'p0');
  assertEqual(events, []);
  r.ride(2000);                                  // past 120 m: the burst plays
  const shows = stage.log.filter((l) => l.startsWith('show')).map((l) => +l.split('p')[1]);
  assertEqual(shows.length, 4);
  assert(shows.every((n, i) => i === 0 || n > shows[i - 1]), `in ride order: ${shows}`);
  assertEqual(events, ['burst on', 'burst off', 'burst']);
  assert(r.last.frac < 0.2, 'charges again from the end of the burst');
});

test('jump: changing style starts again from where the rider is', () => {
  const stage = fakeStage();
  const planner = createJumpPlanner({ stage, style: 'leap', config: CONFIG });
  const r = rider(planner);
  r.ride(3000);
  assertEqual(stage.onScreen(), 'p0');
  planner.setStyle('cut', r.now);
  assertEqual(stage.onScreen(), 'p3');
  assertEqual(stage.scale, 1);
  assertEqual(r.ride(50), null);
  planner.setStyle('leap', r.now, 20);           // a 20 m leap this time
  r.ride(2600);
  assert(stage.log.some((l) => l.startsWith('whoosh')));
});

test('jump: a view preloaded during a question is on screen at once in the new country', () => {
  for (const style of ['cut', 'hop', 'leap', 'lapse']) {
    const stage = fakeStage();
    const planner = createJumpPlanner({ stage, style, config: CONFIG });
    const r = rider(planner);
    r.ride(4000);
    const before = stage.onScreen();
    planner.preload('next', 10, r.now);
    for (let t = 0; t < 2000; t += 50) planner.frame(r.now + t, r.travelM);
    assertEqual(stage.onScreen(), before, `${style}: the old road stays until she flies`);
    const loads = stage.log.length;
    planner.onState({ pano: { id: 'next', lat: 0, lng: 0, links: [] }, heading: 10, nextHeading: 10, nextPanoId: 'n2', speedMps: 0, multiplier: 1, distanceM: 0, travelM: 0, pendingM: 0, moved: false }, r.now + 2000, { snap: true });
    assertEqual(stage.onScreen(), 'next', style);
    assertEqual(stage.log.slice(loads), ['swap next'], `${style}: nothing is loaded again`);
  }
});

test('jump: staying on the road after a preload never shows the next country', () => {
  for (const style of ['cut', 'hop', 'leap', 'lapse']) {
    const stage = fakeStage();
    const planner = createJumpPlanner({ stage, style, config: CONFIG });
    const r = rider(planner);
    r.ride(5500);
    planner.preload('next', 10, r.now);
    for (let i = 0; i < 300; i++) {
      r.ride(50);
      assert(stage.onScreen() !== 'next', style);
    }
  }
});

/** What RideEngine.lookAhead answers on the rider's road: p0, p1, ... 10 m apart. */
const roadAhead = async (toTravelM) => ({ id: `p${Math.floor(toTravelM / 10 + 1e-9)}`, heading: 90 });
const settle = () => new Promise((r) => { Promise.resolve().then(() => Promise.resolve()).then(r); });

test('jump: leap loads the next view a whole leap early when it can look ahead', async () => {
  const stage = fakeStage();
  const r = rider(createJumpPlanner({ stage, style: 'leap', config: CONFIG, lookAhead: roadAhead }));
  r.ride(100);
  await settle();
  assertEqual(stage.log, ['load 0 p0', 'load 1 p6']);
  r.ride(5800);
  assertEqual(stage.onScreen(), 'p0');
  r.ride(300);
  assertEqual(stage.log.slice(2), ['whoosh p6'], 'the view loaded early is the one shown');
});

test('jump: leap uses where she is when the road went another way', async () => {
  const stage = fakeStage();
  const r = rider(createJumpPlanner({ stage, style: 'leap', config: CONFIG, lookAhead: async () => ({ id: 'elsewhere', heading: 0 }) }));
  r.ride(100);
  await settle();
  r.ride(9000);
  assert(!stage.log.includes('whoosh elsewhere'));
  assert(/^p\d+$/.test(stage.onScreen()) && stage.onScreen() !== 'p0', stage.onScreen());
});
