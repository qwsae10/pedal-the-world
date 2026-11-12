import { test, assert, assertEqual, assertClose } from './harness.js';
import { createGlide, minZoomForAspect, zoomForScale } from '../src/core/glide.js';
import { createRideEngine } from '../src/core/rideEngine.js';
import { haversineM } from '../src/core/geo.js';
import { createFakeProvider, straightRoad, addBranch } from './fakePanoProvider.js';
import * as config from '../src/config.js';

const FRAME_MS = 1000 / 60;
const REF = config.MOTION_REF_DEPTH_M;

/**
 * A straight road of panoramas, a synthetic "engine" that emits a RideState
 * every stateMs (moving on when pendingM reaches the step length), a 60 fps
 * frame loop, and a "view" that reports status OK okDelay ms after each load.
 * Everything is recorded: sim.frames (one copy per frame) and sim.loads.
 */
function makeSim(opts = {}) {
  const sim = {
    speed: 5.5,
    multiplier: 3,
    stateMs: 100,
    okDelay: 100,          // ms, or (load) => ms; Infinity = never
    speedFn: null,         // (tMs) => speed, sampled at each engine tick
    input: {},
    spacing: 10,
    count: 80,
    config: {},
    ...opts,
  };
  sim.road = straightRoad(sim.count, sim.spacing, 0);
  sim.glide = createGlide(sim.config);
  sim.idx = 0;
  sim.pending = 0;
  sim.now = 0;
  sim.frames = [];
  sim.loads = [];
  sim.enginePaused = false;
  let frameNo = 0;
  let nextTick = 0;
  let lastTick = null;
  let snapNext = true;
  let oks = [];

  const stepLen = () => (sim.idx + 1 < sim.road.length ? haversineM(sim.road[sim.idx], sim.road[sim.idx + 1]) : null);

  sim.state = (moved = false) => {
    const len = stepLen();
    return {
      pano: sim.road[sim.idx],
      heading: 0,
      speedMps: sim.speed,
      distanceM: 0,
      travelM: 0,
      multiplier: sim.multiplier,
      nextPanoId: len === null ? null : sim.road[sim.idx + 1].id,
      nextHeading: len === null ? null : 0,
      stepLengthM: len,
      stepProgress: len ? Math.min(1, sim.pending / len) : 0,
      pendingM: sim.pending,
      elapsedMs: 0,
      turnOptions: [],
      chosenTurnId: null,
      moved,
    };
  };

  function emit(t, moved) {
    sim.glide.onState(sim.state(moved), t, { snap: snapNext });
    snapNext = false;
  }

  function tick(t) {
    if (sim.enginePaused) { lastTick = null; return; }
    if (sim.speedFn) sim.speed = sim.speedFn(t);
    const dt = lastTick === null ? 0 : t - lastTick;
    lastTick = t;
    sim.pending += (sim.speed * sim.multiplier * dt) / 1000;
    let moved = false;
    for (;;) {
      const len = stepLen();
      if (len === null || sim.pending + 1e-6 < len) break;
      sim.pending = Math.max(0, sim.pending - len);
      sim.idx++;
      moved = true;
      emit(t, true);
    }
    if (!moved) emit(t, false);
  }

  /** A new place: another road, shown with a snap. */
  sim.restart = (road) => {
    sim.road = road;
    sim.idx = 0;
    sim.pending = 0;
    lastTick = null;
    snapNext = true;
    emit(sim.now, false);
  };

  sim.pause = (p) => {
    sim.enginePaused = p;
    sim.glide.setPaused(p, sim.now);
  };

  /** Advances the clock by ms, running engine ticks, OK reports and frames in time order. */
  sim.run = (ms) => {
    const until = sim.now + ms;
    for (;;) {
      const t = frameNo * FRAME_MS;
      if (t > until) break;
      for (;;) {
        oks.sort((a, b) => a.at - b.at);
        const okAt = oks.length ? oks[0].at : Infinity;
        if (nextTick <= t && nextTick <= okAt) {
          tick(nextTick);
          nextTick += sim.stateMs;
        } else if (okAt <= t) {
          const o = oks.shift();
          sim.glide.setStatusOk(o.slot, o.panoId, o.at);
        } else break;
      }
      const f = sim.glide.frame(t, sim.input);
      for (const l of f.loads) {
        sim.loads.push({ t, slot: l.slot, panoId: l.panoId, heading: l.heading });
        const d = typeof sim.okDelay === 'function' ? sim.okDelay(l) : sim.okDelay;
        if (isFinite(d)) oks.push({ at: t + d, slot: l.slot, panoId: l.panoId });
      }
      sim.frames.push({
        t,
        front: f.front,
        top: f.top,
        fading: f.fading,
        swapped: f.swapped,
        snap: f.snap,
        heading: f.heading,
        loads: f.loads.map((l) => ({ ...l })),
        layers: f.layers.map((l) => ({ ...l })),
        frontId: f.layers[f.front].panoId,
      });
      frameNo++;
    }
    sim.now = until;
  };

  /** Reports OK now for whatever a slot is loading. */
  sim.okNow = (slot) => {
    const f = sim.frames[sim.frames.length - 1];
    sim.glide.setStatusOk(slot, f.layers[slot].panoId, sim.now);
  };

  /** When the rider truly reaches road[k], for a constant speed from t = 0. */
  sim.arrivalMs = (k) => {
    let d = 0;
    for (let i = 0; i < k; i++) d += haversineM(sim.road[i], sim.road[i + 1]);
    return (d / (sim.speed * sim.multiplier)) * 1000;
  };

  return sim;
}

const visible = (f, s) => f.layers[s].opacity > 0 || (f.fading && f.top === s);

/** Scale change of every layer that is visible, with the same panorama, in two consecutive frames. */
function growths(frames) {
  const list = [];
  for (let i = 1; i < frames.length; i++) {
    const a = frames[i - 1];
    const b = frames[i];
    for (let s = 0; s < 2; s++) {
      if (visible(a, s) && visible(b, s) && a.layers[s].panoId === b.layers[s].panoId) {
        list.push({ t: b.t, slot: s, grow: b.layers[s].scale - a.layers[s].scale, scale: b.layers[s].scale });
      }
    }
  }
  return list;
}

/** Every completed fade: {slot, panoId, start, end, opacities, scales}. */
function fades(frames) {
  const list = [];
  let cur = null;
  for (const f of frames) {
    if (cur && f.swapped && f.front === cur.slot) {
      cur.end = f.t;
      cur.opacities.push(f.layers[cur.slot].opacity);
      cur.scales.push(f.layers[cur.slot].scale);
      list.push(cur);
      cur = null;
    }
    if (f.fading) {
      if (!cur) cur = { slot: f.top, panoId: f.layers[f.top].panoId, start: f.t, end: null, opacities: [], scales: [] };
      cur.opacities.push(f.layers[cur.slot].opacity);
      cur.scales.push(f.layers[cur.slot].scale);
    }
  }
  return list;
}

const steadyGrowth = (rate) => (rate * FRAME_MS) / 1000 / REF;

// ---- pure helpers ----

test('glide: minZoomForAspect and zoomForScale', () => {
  assertClose(minZoomForAspect(1600, 900), 0.170, 0.001);
  assertClose(minZoomForAspect(1024, 768), 0.585, 0.001);
  assertEqual(minZoomForAspect(3000, 1000), 0);
  assertEqual(minZoomForAspect(0, 900), 0);
  assertEqual(minZoomForAspect(1600, 0), 0);
  assertEqual(minZoomForAspect(undefined, 900), 0);
  assertEqual(minZoomForAspect(NaN, 900), 0);
  assertEqual(minZoomForAspect(1600, Infinity), 0);
  assertEqual(minZoomForAspect(), 0);
  assertEqual(zoomForScale(0.17, 1), 0.17);
  assertClose(zoomForScale(0.17, 2), 1.17, 1e-12);
  assertClose(zoomForScale(0, 1.5), Math.log2(1.5), 1e-12);
  assertEqual(zoomForScale(0.5, 0.5), 0.5);
  assertEqual(zoomForScale(0.5, NaN), 0.5);
  assertEqual(zoomForScale(0.5, undefined), 0.5);
});

test('glide: frame before any state is a valid empty frame', () => {
  const g = createGlide();
  const f = g.frame(0);
  assertEqual(f.front, 0);
  assertEqual(f.top, 0);
  assertEqual(f.layers, [{ panoId: null, opacity: 1, scale: 1 }, { panoId: null, opacity: 0, scale: 1 }]);
  assertEqual(f.heading, null);
  assertEqual(f.loads, []);
  assertEqual([f.swapped, f.snap, f.fading], [false, false, false]);
  g.setStatusOk(0, 'x', 5);
  g.setStatusOk(7, 'x', 5);
  g.setPaused(true, 6);
  g.setPaused(false, 7);
  assertEqual(g.frame(16, { lookOffsetDeg: 20, reducedMotion: true }).loads, []);
});

// ---- steady riding ----

test('glide: steady riding magnifies on every frame, fades included', () => {
  const sim = makeSim();
  sim.run(6000);
  const rate = 16.5;
  const g = steadyGrowth(rate);
  const list = growths(sim.frames).filter((x) => x.t > 0);
  assert(list.length > 300, 'plenty of frames measured');
  for (const x of list) {
    assert(x.grow > 0, `no growth at t=${x.t.toFixed(0)} slot ${x.slot}`);
    assert(x.grow > g * 0.97 && x.grow < g * 1.03, `growth ${x.grow} outside the band around ${g} at t=${x.t.toFixed(0)}`);
  }
  const done = fades(sim.frames);
  assert(done.length >= 8, 'several panoramas were crossed, got ' + done.length);
  for (const fd of done) {
    assertEqual(fd.opacities[0], 0, 'fade starts transparent');
    assertEqual(fd.opacities[fd.opacities.length - 1], 1, 'fade ends opaque');
    for (let i = 1; i < fd.opacities.length; i++) {
      assert(fd.opacities[i] > fd.opacities[i - 1], `opacity not rising in the fade to ${fd.panoId}`);
    }
    assert(fd.opacities.length > 3, 'a fade lasts several frames');
  }
  // The front layer is always fully opaque and the camera faces along the road.
  for (const f of sim.frames) {
    assertEqual(f.layers[f.front].opacity, 1);
    assertEqual(f.heading, 0);
    assertEqual(f.top, f.fading ? 1 - f.front : f.front);
  }
});

test('glide: each fade starts before arrival and ends at about arrival', () => {
  for (const multiplier of [1, 3]) {
    const sim = makeSim({ multiplier });
    sim.run(multiplier === 1 ? 16000 : 6000);
    const done = fades(sim.frames);
    assert(done.length >= 7, 'several fades, got ' + done.length);
    const rate = 5.5 * multiplier;
    const expectMs = Math.min(config.CROSSFADE_MS, Math.max(config.CROSSFADE_MIN_MS, (config.CROSSFADE_STEP_FRACTION * 10 * 1000) / rate));
    for (const fd of done) {
      const k = Number(fd.panoId.slice(1));
      const arrive = sim.arrivalMs(k);
      assert(fd.start < arrive, `fade to ${fd.panoId} started at ${fd.start}, after arrival ${arrive}`);
      assert(Math.abs(fd.end - arrive) <= 60, `fade to ${fd.panoId} ended ${fd.end - arrive} ms from arrival (x${multiplier})`);
      assertClose(fd.end - fd.start, expectMs, FRAME_MS + 1, 'fade length');
    }
  }
});

test('glide: incoming layer starts at scale 1; no visible layer ever shrinks', () => {
  const sim = makeSim();
  sim.run(6000);
  for (const fd of fades(sim.frames)) {
    assertEqual(fd.scales[0], 1, 'incoming scale on the first frame of the fade');
    for (const s of fd.scales) assert(s >= 1, 'incoming scale below 1');
    assert(fd.scales[fd.scales.length - 1] > 1, 'incoming layer grew during the fade');
  }
  for (const x of growths(sim.frames)) assert(x.grow >= 0, 'a visible layer shrank at t=' + x.t);
  for (const f of sim.frames) {
    for (const l of f.layers) assert(l.scale >= 1 && l.scale <= config.MOTION_MAX_SCALE, 'scale out of range');
  }
});

test('glide: after a swap the idle slot loads the new next panorama, once', () => {
  const sim = makeSim();
  sim.run(6000);
  const ids = sim.loads.map((l) => l.panoId);
  assert(ids.length >= 9, 'loads happened');
  assertEqual(ids, ids.map((_, i) => 'p' + i), 'each panorama is loaded once, in order');
  for (const f of sim.frames) {
    for (const l of f.loads) {
      if (l.panoId === 'p0') continue; // the first image goes straight to the front
      assert(l.slot !== f.front, 'never loads into the front slot');
      assertEqual(f.layers[l.slot].opacity, 0, 'never loads into a visible slot');
      assert(!f.fading, 'never loads during a fade');
      assertEqual(l.heading, 0);
    }
  }
  // Every load after the first follows the swap that freed its slot.
  for (const l of sim.loads.slice(2)) {
    const k = Number(l.panoId.slice(1));
    const swap = sim.frames.find((f) => f.swapped && f.frontId === 'p' + (k - 1));
    assert(swap && swap.t <= l.t, `load of ${l.panoId} came before the swap to p${k - 1}`);
  }
  // loads are reported on one frame only
  assertEqual(sim.frames.filter((f) => f.loads.length).length, sim.loads.length - 1);
});

// ---- late panoramas ----

test('glide: late panorama: keeps magnifying to the cap, no fade until it is ready', () => {
  const sim = makeSim({ okDelay: (l) => (l.panoId === 'p0' ? 50 : Infinity) });
  sim.run(2000);
  assert(sim.frames.every((f) => !f.fading && f.frontId === 'p0'), 'no fade while the next panorama is not ready');
  const last = sim.frames[sim.frames.length - 1];
  assertEqual(last.layers[last.front].scale, config.MOTION_MAX_SCALE);
  for (const x of growths(sim.frames)) {
    assert(x.grow >= 0, 'never shrinks');
    if (x.scale < config.MOTION_MAX_SCALE - 0.02 && x.t > 0) assert(x.grow > 0, 'keeps growing below the cap');
  }
  assertEqual(sim.loads.map((l) => l.panoId), ['p0', 'p1'], 'the pending panorama is not reloaded as the engine moves on');
  // Reported OK well after the minimum load time: the fade starts on the next frame.
  sim.okNow(1);
  const n = sim.frames.length;
  sim.run(2 * FRAME_MS);
  assert(sim.frames[n].fading, 'fade starts once the panorama is OK');
  assertEqual(sim.frames[n].layers[1].panoId, 'p1');
  assertEqual(sim.frames[n].layers[1].opacity, 0);
  assertEqual(sim.frames[n].layers[1].scale, 1);
});

test('glide: OK is not enough before PANO_MIN_LOAD_MS has passed', () => {
  // The rider is past p1 long before it is asked for a second time.
  const sim = makeSim({ okDelay: 20, multiplier: 1 });
  sim.run(1000);
  // A new place while moving: OK arrives after 20 ms, but the swap waits for 320 ms.
  sim.restart(straightRoad(20, 10, 90, { lat: 10, lng: 10 }, 'q'));
  const t0 = sim.now;
  sim.run(1000);
  const load = sim.loads.find((l) => l.panoId === 'q0');
  const swap = sim.frames.find((f) => f.swapped && f.frontId === 'q0');
  assert(load && swap, 'q0 was loaded and shown');
  assert(load.t - t0 <= FRAME_MS + 1e-6, 'load is emitted on the next frame');
  const waited = swap.t - load.t;
  assert(waited >= config.PANO_MIN_LOAD_MS && waited <= config.PANO_MIN_LOAD_MS + FRAME_MS + 1e-6, 'waited ' + waited);
});

test('glide: PANO_MAX_WAIT_MS forces the fade without OK', () => {
  const sim = makeSim({ okDelay: Infinity });
  sim.run(4000);
  const load = sim.loads.find((l) => l.panoId === 'p1');
  const first = sim.frames.find((f) => f.fading);
  assert(first, 'a fade started');
  const waited = first.t - load.t;
  assert(waited >= config.PANO_MAX_WAIT_MS && waited <= config.PANO_MAX_WAIT_MS + FRAME_MS + 1e-6, 'waited ' + waited);
  assertEqual(first.layers[first.top].panoId, 'p1');
});

// ---- hand-driven states ----

function manual(road, cfg) {
  const g = createGlide(cfg);
  // okDelay: when a number, every load is reported OK that many ms later.
  const ctx = { g, t: 0, log: [], loads: [], okDelay: null, oks: [] };
  ctx.state = (i, pendingM, extra = {}) => ({
    pano: road[i],
    heading: 0,
    speedMps: 5.5,
    distanceM: 0,
    travelM: 0,
    multiplier: 3,
    nextPanoId: road[i + 1] ? road[i + 1].id : null,
    nextHeading: road[i + 1] ? 0 : null,
    stepLengthM: road[i + 1] ? 10 : null,
    stepProgress: 0,
    pendingM,
    elapsedMs: 0,
    turnOptions: [],
    chosenTurnId: null,
    moved: false,
    ...extra,
  });
  /** Runs one frame at the current time and records a copy of it. */
  ctx.frame = (input) => {
    ctx.oks.sort((a, b) => a.at - b.at);
    while (ctx.oks.length && ctx.oks[0].at <= ctx.t) {
      const o = ctx.oks.shift();
      g.setStatusOk(o.slot, o.panoId, o.at);
    }
    const f = g.frame(ctx.t, input);
    if (ctx.okDelay !== null) for (const l of f.loads) ctx.oks.push({ at: ctx.t + ctx.okDelay, slot: l.slot, panoId: l.panoId });
    const copy = {
      t: ctx.t, front: f.front, top: f.top, fading: f.fading, swapped: f.swapped, snap: f.snap, heading: f.heading,
      loads: f.loads.map((l) => ({ ...l })), layers: f.layers.map((l) => ({ ...l })), frontId: f.layers[f.front].panoId,
    };
    for (const l of copy.loads) ctx.loads.push({ t: ctx.t, ...l });
    ctx.log.push(copy);
    return copy;
  };
  /** Runs frames up to time `until`; returns the copies made. */
  ctx.frames = (until, input) => {
    const made = [];
    while (ctx.t + FRAME_MS <= until + 1e-9) {
      ctx.t += FRAME_MS;
      made.push(ctx.frame(input));
    }
    return made;
  };
  return ctx;
}

test('glide: engine skips two panoramas while the front is stale: straight to eng.pano', () => {
  const road = straightRoad(8, 10, 0);
  const c = manual(road);
  c.g.onState(c.state(0, 0), 0, { snap: true });
  const first = c.frame();
  assertEqual(first.loads.map((l) => [l.slot, l.panoId]), [[0, 'p0'], [1, 'p1']]);
  c.g.setStatusOk(0, 'p0', 30);
  // p1 never answers. The rider reaches p1 and p2 inside one engine tick.
  for (let t = 100; t <= 600; t += 100) { c.g.onState(c.state(0, 0.0165 * t), t); c.frames(t); }
  c.g.onState(c.state(1, 1, { moved: true }), 700);
  c.g.onState(c.state(2, 1.5, { moved: true }), 700);
  const after = c.frames(720);
  const load = after.flatMap((f) => f.loads);
  assertEqual(load.map((l) => [l.slot, l.panoId, l.heading]), [[1, 'p2', 0]]);
  const loadAt = after.find((f) => f.loads.length).t;
  c.g.setStatusOk(1, 'p1', 730); // stale report for what the slot no longer holds: ignored
  c.frames(loadAt + 200);
  assert(c.log.every((f) => !f.fading), 'not shown on the strength of a stale OK');
  c.g.setStatusOk(1, 'p2', loadAt + 210);
  for (let t = 800; t <= 1400; t += 100) { c.g.onState(c.state(2, 1.5 + 0.0165 * (t - 700)), t); c.frames(t); }
  const fd = fades(c.log);
  assertEqual(fd.map((x) => x.panoId), ['p2']);
  assert(fd[0].start >= loadAt + config.PANO_MIN_LOAD_MS && fd[0].start <= loadAt + config.PANO_MIN_LOAD_MS + FRAME_MS + 1e-6, 'fade starts when ready');
  assertEqual(c.log[c.log.length - 1].frontId, 'p2');
  assert(c.log.every((f) => f.layers.every((l) => l.panoId !== 'p1' || l.opacity === 0)), 'p1 was never shown');
  for (const x of growths(c.log)) assert(x.grow >= 0, 'never shrinks');
});

test('glide: a panorama being loaded for the engine position is shown even if the engine moves on', () => {
  const road = straightRoad(8, 10, 0);
  const c = manual(road);
  c.g.onState(c.state(0, 0), 0, { snap: true });
  c.frame();
  for (let t = 100; t <= 600; t += 100) { c.g.onState(c.state(0, 0.0165 * t), t); c.frames(t); }
  c.g.onState(c.state(1, 1.5, { moved: true }), 700); // engine at p1, p1 still not ready
  c.frames(800);
  c.g.onState(c.state(1, 3.2), 800);
  c.frames(1300);
  c.g.onState(c.state(2, 1, { moved: true }), 1300); // engine moves on to p2
  c.frames(1400);
  assertEqual(c.loads.map((l) => l.panoId), ['p0', 'p1'], 'the load of p1 is not thrown away');
  c.g.setStatusOk(1, 'p1', 1400);
  c.g.onState(c.state(2, 2.6), 1400);
  const next = c.frames(1400 + 2 * FRAME_MS);
  assert(next.some((f) => f.fading && f.layers[1].panoId === 'p1'), 'p1 fades in as soon as it is ready');
  for (let t = 1500; t <= 2600; t += 100) {
    c.g.onState(c.state(2, Math.min(9.9, 2.6 + 0.0165 * (t - 1400))), t);
    for (const f of c.frames(t)) for (const l of f.loads) c.g.setStatusOk(l.slot, l.panoId, f.t + 20);
  }
  assertEqual(c.loads.map((l) => l.panoId), ['p0', 'p1', 'p2', 'p3'], 'then it catches up with the engine and prepares the next');
  assertEqual(fades(c.log).map((x) => x.panoId), ['p1', 'p2']);
  assertEqual(c.log[c.log.length - 1].frontId, 'p2');
});

test('glide: turn choice during preload reloads the idle slot', () => {
  const road = straightRoad(6, 10, 0);
  addBranch(road, 0, 60, 3, 10, 'r');
  const c = manual(road);
  c.g.onState(c.state(0, 0), 0, { snap: true });
  assertEqual(c.frame().loads.map((l) => [l.slot, l.panoId, l.heading]), [[0, 'p0', 0], [1, 'p1', 0]]);
  c.g.onState(c.state(0, 1), 100);
  c.frames(100);
  // The rider taps "right": the engine has not fetched r0 yet, so no step length.
  c.g.onState(c.state(0, 1.5, { nextPanoId: 'r0', nextHeading: 60, stepLengthM: null, chosenTurnId: 'r0' }), 130);
  const made = c.frames(150);
  assertEqual(made.flatMap((f) => f.loads).map((l) => [l.slot, l.panoId, l.heading]), [[1, 'r0', 60]]);
  assertEqual(made[made.length - 1].heading, 60, 'camera turns to the chosen leg');
  c.g.onState(c.state(0, 2, { nextPanoId: 'r0', nextHeading: 60, stepLengthM: 10 }), 200);
  assertEqual(c.frames(260).flatMap((f) => f.loads), [], 'loaded once');
});

/** Frames at whose end the front panorama changed, as a list of front ids (repeats removed). */
const frontSequence = (frames) => frames.map((f) => f.frontId).filter((id, i, a) => i === 0 || id !== a[i - 1]);
const headingSequence = (frames) => frames.map((f) => f.heading).filter((h, i, a) => i === 0 || h !== a[i - 1]);

test('glide: turn choice while the old next is fading in: fade finishes, then straight to the chosen branch', () => {
  const road = straightRoad(6, 10, 0);
  addBranch(road, 0, 60, 3, 10, 'r');
  const c = manual(road);
  c.okDelay = 20;
  const ahead = { nextHeading: 20 }; // the default branch bends a little
  c.g.onState(c.state(0, 0, ahead), 0, { snap: true });
  c.frame();
  let fadingAt = null;
  for (let t = 100; t <= 600 && fadingAt === null; t += 20) {
    c.g.onState(c.state(0, 0.0165 * t, ahead), t);
    if (c.frames(t).some((f) => f.fading)) fadingAt = t;
  }
  assert(fadingAt !== null, 'the fade to p1 started');
  const turn = { nextPanoId: 'r0', nextHeading: 60, stepLengthM: null, chosenTurnId: 'r0' };
  c.g.onState(c.state(0, 0.0165 * fadingAt, turn), fadingAt + 5);
  const during = c.frames(fadingAt + 40);
  assert(during.every((f) => f.fading && f.loads.length === 0), 'nothing is loaded into a visible slot');
  // The engine stays at p0 (its step length to r0 becomes known) for the rest of the test.
  for (let t = fadingAt + 100; t <= fadingAt + 1000; t += 100) {
    c.g.onState(c.state(0, Math.min(9, 0.0165 * fadingAt), { ...turn, stepLengthM: 10 }), t);
    c.frames(t);
  }
  const after = c.log.slice(c.log.indexOf(during[0]));
  const swapP1 = after.find((f) => f.swapped);
  assert(swapP1 && swapP1.frontId === 'p1', 'the fade to p1 ran to its end');
  assert(c.log.every((f) => !f.fading || f.loads.length === 0), 'no load during a fade');
  assertEqual(fades(c.log).map((x) => x.panoId), ['p1', 'r0'], 'from the wrong branch straight to the chosen one');
  assertEqual(frontSequence(c.log), ['p0', 'p1', 'r0'], 'never back to p0');
  assertEqual(c.loads.map((l) => [l.slot, l.panoId, l.heading]), [[0, 'p0', 0], [1, 'p1', 20], [0, 'r0', 60]]);
  const fd = fades(c.log)[1];
  assertEqual(fd.scales[0], 1, 'the chosen branch comes in at scale 1');
  assertClose(fd.end - fd.start, config.CROSSFADE_MS, FRAME_MS + 1, 'plain timed fade');
  assertEqual(headingSequence(c.log), [20, 60], 'camera never swings back');
  // Front now holds eng.nextPanoId: wait for the engine, nothing more to load.
  const last = c.log[c.log.length - 1];
  assertEqual([last.frontId, last.fading], ['r0', false]);
  assertEqual(c.log.filter((f) => f.t > fd.end).flatMap((f) => f.loads), []);
});

test('glide: turn choice just after the display swapped ahead: straight to the chosen branch', () => {
  const road = straightRoad(6, 10, 0);
  addBranch(road, 0, 60, 3, 10, 'r');
  const c = manual(road);
  c.okDelay = 20;
  c.g.onState(c.state(0, 0), 0, { snap: true });
  c.frame();
  let t = 0;
  // Ride until the display has swapped to p1 while the engine is still at p0.
  while (c.log[c.log.length - 1].frontId !== 'p1') {
    t += 20;
    c.g.onState(c.state(0, Math.min(9.95, 0.0165 * t)), t);
    c.frames(t);
  }
  const turn = { nextPanoId: 'r0', nextHeading: 60, stepLengthM: 10, chosenTurnId: 'r0' };
  for (let u = t + 20; u <= t + 1000; u += 20) {
    c.g.onState(c.state(0, 9.95, turn), u);
    c.frames(u);
  }
  assertEqual(fades(c.log).map((x) => x.panoId), ['p1', 'r0']);
  assertEqual(frontSequence(c.log), ['p0', 'p1', 'r0']);
  assertEqual(c.loads.map((l) => [l.slot, l.panoId, l.heading]), [[0, 'p0', 0], [1, 'p1', 0], [0, 'r0', 60]]);
  const fd = fades(c.log)[1];
  assertEqual(fd.scales[0], 1);
  assertClose(fd.end - fd.start, config.CROSSFADE_MS, FRAME_MS + 1, 'plain timed fade');
  assert(c.log.every((f) => f.layers.every((l) => l.panoId !== 'p0' || l.opacity === 0 || f.t < fd.start)), 'p0 is not shown again');
  // The engine then rides onto the chosen branch: normal rules, r1 is prepared next.
  c.g.onState(c.state(0, 0, { pano: road.find((p) => p.id === 'r0'), nextPanoId: 'r1', nextHeading: 60, moved: true }), t + 1100);
  c.frames(t + 1200);
  assertEqual(c.loads[c.loads.length - 1].panoId, 'r1');
});

test('glide: display ahead, engine skips past it: catch up with eng.pano, not its next', () => {
  // Front went ahead onto p1; the engine then reports p2 without ever reporting p1.
  const road = straightRoad(8, 10, 0);
  const c = manual(road);
  c.okDelay = 20;
  c.g.onState(c.state(0, 0), 0, { snap: true });
  c.frame();
  let t = 0;
  while (c.log[c.log.length - 1].frontId !== 'p1') {
    t += 20;
    c.g.onState(c.state(0, Math.min(9.95, 0.0165 * t)), t);
    c.frames(t);
  }
  c.g.onState(c.state(2, 0.5, { moved: true }), t + 20);
  c.frames(t + 40);
  assertEqual(c.loads[c.loads.length - 1].panoId, 'p2', 'loads the panorama the engine is at');
  for (let u = t + 100; u <= t + 800; u += 100) { c.g.onState(c.state(2, 0.5 + 0.0165 * (u - t)), u); c.frames(u); }
  assertEqual(fades(c.log).map((x) => x.panoId).slice(0, 2), ['p1', 'p2']);
});

test('glide: display ahead, engine reaches it and U-turns back in one tick: catch up, no redirect', () => {
  // p4 is a dead end. The display swaps to p4 while the engine is at p3; then,
  // before the next frame, the engine reaches p4 and turns back to p3.
  const road = straightRoad(5, 10, 0);
  const c = manual(road);
  c.okDelay = 20;
  let t = 0;
  let x = 30;
  c.g.onState(c.state(3, 0), 0, { snap: true });
  c.frame();
  while (c.log[c.log.length - 1].frontId !== 'p4') {
    t += 20;
    x = Math.min(39.95, 30 + 0.0165 * t);
    c.g.onState(c.state(3, x - 30), t);
    c.frames(t);
  }
  const back = { heading: 180, nextPanoId: 'p2', nextHeading: 180, stepLengthM: 10 };
  c.g.onState(c.state(4, 0, { nextPanoId: 'p3', nextHeading: 180, stepLengthM: 10, moved: true }), t + 10);
  c.g.onState(c.state(3, 0.3, { ...back, moved: true }), t + 10);
  for (let u = t + 20; u <= t + 600; u += 20) { c.g.onState(c.state(3, 0.3 + 0.0165 * (u - t - 10), back), u); c.frames(u); }
  assertEqual(frontSequence(c.log), ['p3', 'p4', 'p3'], 'back to the panorama the engine is at');
  assertEqual(c.loads.filter((l) => l.panoId === 'p3').length, 1, 'p3 was still in the idle slot');
});

test('glide: U-turn at a dead end: the panorama just left fades back in without a fresh load', () => {
  const road = straightRoad(4, 10, 0); // p3 is a dead end; its only link is back to p2
  const c = manual(road);
  c.okDelay = 20;
  const at = (t) => {
    const x = 0.0165 * t;
    if (x < 30) { const i = Math.floor(x / 10); return c.state(i, x - 10 * i); }
    if (x < 40) return c.state(3, x - 30, { heading: 0, nextPanoId: 'p2', nextHeading: 180, stepLengthM: 10, moved: true });
    return c.state(2, x - 40, { heading: 180, nextPanoId: 'p1', nextHeading: 180, stepLengthM: 10, moved: true });
  };
  c.g.onState(at(0), 0, { snap: true });
  c.frame();
  for (let t = 100; t <= 2800; t += 100) { c.g.onState(at(t), t); c.frames(t); }
  assertEqual(fades(c.log).map((x) => x.panoId), ['p1', 'p2', 'p3', 'p2']);
  const loadsOfP2 = c.loads.filter((l) => l.panoId === 'p2');
  assertEqual(loadsOfP2.length, 1, 'p2 is not loaded again for the way back');
  const back = fades(c.log)[3];
  assertEqual(back.scales[0], 1);
  for (const x of growths(c.log).filter((y) => y.t > 100)) assert(x.grow > 0, 'keeps moving through the U-turn at t=' + x.t.toFixed(0));
  assertEqual(c.log[c.log.length - 1].heading, 180);
});

test('glide: no next panorama: no forward motion', () => {
  const lone = [{ id: 'x', lat: 1, lng: 1, links: [] }];
  const c = manual(lone);
  c.okDelay = 20;
  c.g.onState(c.state(0, 0), 0, { snap: true }); // speed 5.5, x3, pendingM held at 0
  c.frame();
  for (let t = 100; t <= 5000; t += 100) { c.g.onState(c.state(0, 0), t); c.frames(t); }
  for (const f of c.log) assertEqual(f.layers[f.front].scale, 1, 'lone panorama magnified at t=' + f.t.toFixed(0));
  // The end of a road: motion stops on arrival at the last panorama.
  const sim = makeSim({ count: 3 });
  sim.run(3000);
  const end = sim.frames.filter((f) => f.t > sim.arrivalMs(2) + 400);
  assert(end.length > 60 && end.every((f) => f.frontId === 'p2'));
  for (const x of growths(end)) assertEqual(x.grow, 0, 'still at the end of the road');
  assert(end[end.length - 1].layers[end[end.length - 1].front].scale < config.MOTION_MAX_SCALE);
});

test('glide: nothing throws on null step length, dead end, zero speed', () => {
  const lone = [{ id: 'x', lat: 1, lng: 1, links: [] }];
  const c = manual(lone);
  c.g.onState(c.state(0, 0, { speedMps: 0 }), 0); // no snap flag on the very first state
  const f0 = c.frame();
  assertEqual(f0.loads.map((l) => l.panoId), ['x']);
  assertEqual([f0.swapped, f0.snap, f0.layers[0].opacity], [true, true, 1]);
  c.g.onState(c.state(0, 4, { speedMps: 5 }), 100);
  const made = c.frames(1000);
  assert(made.every((f) => f.loads.length === 0 && !f.fading && f.frontId === 'x'));
  assertEqual(made[made.length - 1].heading, 0);
  const road = straightRoad(4, 10, 0);
  const d = manual(road);
  d.g.onState(d.state(0, 0, { stepLengthM: null, speedMps: 0 }), 0, { snap: true });
  d.g.frame(0);
  d.g.setStatusOk(1, 'p1', 10);
  d.g.onState(d.state(0, 3, { stepLengthM: null, multiplier: undefined, speedMps: NaN }), 100);
  const m2 = d.frames(1000);
  assert(m2.every((f) => !f.fading), 'no fade without a step length while the engine has not arrived');
  d.g.onState(undefined, 1000);
  d.g.onState({}, 1000);
  d.frames(1100);
});

test('glide: frame dt is clamped to 100 ms', () => {
  // A 300 ms frame hitch while states keep arriving: one frame moves 100 ms
  // worth plus a share of the correction, not the whole 300 ms.
  const road = straightRoad(4, 100, 0);
  const c = manual(road);
  const st = (t) => c.state(0, 0.0165 * t, { stepLengthM: 100 });
  c.g.onState(st(0), 0, { snap: true });
  c.frame();
  for (let t = 100; t <= 500; t += 100) { c.g.onState(st(t), t); c.frames(t); }
  const before = c.log[c.log.length - 1];
  for (let t = 600; t <= 800; t += 100) c.g.onState(st(t), t);
  c.t = 800;
  const f = c.frame();
  const grew = f.layers[f.front].scale - before.layers[before.front].scale;
  const err = 16.5 * 0.3 - 1.65; // what is left after 100 ms of movement
  const expected = (1.65 + err * (1 - Math.exp(-100 / 200))) / REF;
  assertClose(grew, expected, 0.01, 'hitch frame growth');
  assert(grew < (16.5 * 0.3) / REF - 0.03, 'did not move the full 300 ms');
  // The tab was asleep for five seconds: no burst either.
  const sim = makeSim();
  sim.run(1000);
  const last = sim.frames[sim.frames.length - 1];
  sim.glide.onState(sim.state(), 1000);
  const g = sim.glide.frame(6000);
  const slept = g.layers[g.front].scale - last.layers[last.front].scale;
  assert(slept >= 0 && slept <= (16.5 * 0.1) / REF + 0.02, 'one long frame moves at most 100 ms worth, got ' + slept);
});

test('glide: load headings: nextHeading for the next panorama, heading for eng.pano', () => {
  const road = straightRoad(8, 10, 0);
  const c = manual(road);
  const h = (i, pending, extra = {}) => c.state(i, pending, { heading: 11 + i, nextHeading: 37 + i, ...extra });
  c.g.onState(h(0, 0), 0, { snap: true });
  c.frame();
  assertEqual(c.loads.map((l) => [l.slot, l.panoId, l.heading]), [[0, 'p0', 11], [1, 'p1', 37]]);
  c.g.setStatusOk(0, 'p0', 10);
  // p1 never answers; the engine reaches p2: catch up with a load of eng.pano.
  for (let t = 100; t <= 500; t += 100) { c.g.onState(h(0, 0.0165 * t), t); c.frames(t); }
  c.g.onState(h(1, 1, { moved: true }), 700);
  c.g.onState(h(2, 1.5, { moved: true }), 700);
  c.frames(720);
  assertEqual(c.loads.slice(2).map((l) => [l.slot, l.panoId, l.heading]), [[1, 'p2', 13]]);
});

test('glide: backward position corrections never step back; scale keeps growing', () => {
  const road = straightRoad(4, 100, 0);
  const c = manual(road, { MOTION_MAX_SCALE: 5 });
  c.g.onState(c.state(0, 0, { stepLengthM: 100 }), 0, { snap: true });
  c.frame();
  // The engine reports less distance than the speed predicts: it drops back 4.5 m at once, twice.
  for (let t = 100; t <= 2000; t += 100) {
    const lag = t < 500 ? 0 : t < 1200 ? 4.5 : 9;
    c.g.onState(c.state(0, Math.max(0, 0.0165 * t - lag), { stepLengthM: 100 }), t);
    c.frames(t);
  }
  const list = growths(c.log).filter((x) => x.t > 0);
  const typical = steadyGrowth(16.5);
  for (const x of list) assert(x.grow >= typical * 0.25 * 0.99, `motion paused at t=${x.t.toFixed(0)}: ${(x.grow / typical).toFixed(2)}x`);
});

// ---- snap ----

test('glide: snap: first image at once; a later snap swaps on one frame', () => {
  const sim = makeSim();
  sim.run(0);
  const f0 = sim.frames[0];
  assertEqual([f0.front, f0.frontId, f0.layers[0].opacity, f0.layers[0].scale], [0, 'p0', 1, 1]);
  assertEqual([f0.swapped, f0.snap, f0.fading], [true, true, false]);
  assertEqual(f0.loads[0], { slot: 0, panoId: 'p0', heading: 0 });
  sim.run(2000);
  assertEqual(sim.frames.filter((f) => f.snap).length, 1);

  // A new place, requested while a fade is running.
  while (!sim.frames[sim.frames.length - 1].fading) sim.run(FRAME_MS);
  const n = sim.frames.length;
  const oldFront = sim.frames[n - 1].frontId;
  sim.restart(straightRoad(30, 10, 90, { lat: 20, lng: 30 }, 'q'));
  sim.run(3000);
  const after = sim.frames.slice(n);
  for (const f of after.slice(0, 4)) {
    for (const l of f.layers) assert(l.opacity === 0 || l.opacity === 1, 'the running fade was completed instantly');
  }
  assert(after[0].swapped && !after[0].snap && !after[0].fading, 'abandoned fade ends on the next frame');
  assertEqual(after[0].loads.map((l) => l.panoId), ['q0']);
  assertEqual(after[0].loads[0].slot, 1 - after[0].front);
  const snaps = after.filter((f) => f.snap);
  assertEqual(snaps.length, 1, 'snap is true on exactly one frame');
  const sf = snaps[0];
  const si = after.indexOf(sf);
  assert(si > 0, 'the old picture stays up until the new one is ready');
  for (const f of after.slice(0, si)) {
    assert(f.frontId !== 'q0' && f.frontId !== null && f.frontId[0] === 'p', 'old place stays in front');
    assert(!f.fading, 'no fade towards a new place');
    for (const l of f.layers) assert(l.opacity === 0 || l.opacity === 1);
  }
  assert(oldFront[0] === 'p');
  assertEqual([sf.swapped, sf.frontId, sf.layers[sf.front].opacity, sf.layers[sf.front].scale], [true, 'q0', 1, 1]);
  assertEqual(sf.layers[1 - sf.front].opacity, 0);
  assertEqual(sf.heading, 0, 'faces the new leg');
  // Afterwards the ride carries on normally in the new place.
  const later = after.slice(si + 1);
  assert(fades(later).length >= 3, 'fades resume');
  assert(later[later.length - 1].frontId[0] === 'q');
});

test('glide: a pending snap survives later non-snap states', () => {
  const sim = makeSim({ okDelay: (l) => (l.panoId[0] === 'q' ? 900 : 50), speed: 2, multiplier: 1 });
  sim.run(1000);
  sim.restart(straightRoad(30, 10, 90, { lat: 20, lng: 30 }, 'q'));
  const n = sim.frames.length;
  sim.run(1500); // many plain states arrive before q0 is ready
  const after = sim.frames.slice(n);
  const snaps = after.filter((f) => f.snap);
  assertEqual(snaps.length, 1);
  assertEqual(snaps[0].frontId, 'q0');
  assert(snaps[0].t - sim.loads.find((l) => l.panoId === 'q0').t >= 900, 'waited for the panorama');
  assert(after.every((f) => f.layers.every((l) => l.opacity === 0 || l.opacity === 1)), 'no blend between places');
});

test('glide: snap to the panorama already on screen needs no load', () => {
  const sim = makeSim({ speed: 0 });
  sim.run(500);
  sim.restart(sim.road);
  const n = sim.frames.length;
  sim.run(200);
  const after = sim.frames.slice(n);
  assertEqual(after.filter((f) => f.snap).length, 1);
  assert(after[0].snap && !after[0].swapped, 'reported as a snap without a slot change');
  assertEqual(after.flatMap((f) => f.loads), []);
});

test('glide: two snaps in a row: only the second place is shown', () => {
  const sim = makeSim({ okDelay: (l) => (l.panoId[0] === 'q' ? 500 : 50) });
  sim.run(1000);
  const n = sim.frames.length;
  sim.restart(straightRoad(30, 10, 90, { lat: 20, lng: 30 }, 'q'));
  sim.run(100); // q0 is loading, not ready
  sim.restart(straightRoad(30, 10, 90, { lat: -20, lng: 60 }, 's'));
  sim.run(2000);
  const after = sim.frames.slice(n);
  const snaps = after.filter((f) => f.snap);
  assertEqual(snaps.length, 1);
  assertEqual(snaps[0].frontId, 's0');
  assert(after.every((f) => f.layers.every((l) => l.panoId === null || l.panoId[0] !== 'q' || l.opacity === 0)), 'the first place is never shown');
  assert(after[after.length - 1].frontId[0] === 's');
});

// ---- paused ----

test('glide: paused freezes the scale; a running fade still completes', () => {
  const sim = makeSim();
  sim.run(1500);
  while (!sim.frames[sim.frames.length - 1].fading) sim.run(FRAME_MS);
  sim.run(2 * FRAME_MS);
  assert(sim.frames[sim.frames.length - 1].fading, 'still fading');
  sim.pause(true);
  const n = sim.frames.length;
  const ref = sim.frames[n - 1];
  const incoming = ref.top;
  sim.run(600);
  const during = sim.frames.slice(n);
  const swap = during.find((f) => f.swapped);
  assert(swap && swap.front === incoming, 'the fade completed while paused');
  assert(swap.t - ref.t <= config.CROSSFADE_MS + FRAME_MS, 'on wall-clock time');
  for (const f of during) {
    if (f.layers[incoming].opacity > 0) assertEqual(f.layers[incoming].scale, ref.layers[incoming].scale, 'scale frozen');
    if (f.layers[1 - incoming].opacity > 0) assertEqual(f.layers[1 - incoming].scale, ref.layers[1 - incoming].scale, 'scale frozen');
  }
  const end = during[during.length - 1];
  assertEqual([end.fading, end.layers[incoming].opacity, end.layers[1 - incoming].opacity], [false, 1, 0]);
  assert(!during.slice(during.indexOf(swap) + 1).some((f) => f.fading), 'no new fade is started by a rider who is not moving');
  // Resume: motion picks up again without a jump.
  sim.pause(false);
  const m = sim.frames.length;
  sim.run(1500);
  const g = steadyGrowth(16.5);
  const list = growths(sim.frames.slice(m - 1));
  for (const x of list) assert(x.grow >= 0 && x.grow < g * 1.6, 'jump after resume: ' + x.grow);
  assert(list.filter((x) => x.grow > g * 0.9).length > list.length * 0.8, 'moving again');
});

test('glide: paused: a next panorama that becomes ready does not start an early fade', () => {
  const road = straightRoad(4, 10, 0);
  const c = manual(road);
  c.g.onState(c.state(0, 8.8), 0, { snap: true }); // 1.2 m short of p1: within one fade length
  c.frame();
  c.g.setStatusOk(0, 'p0', 5);
  c.g.setPaused(true, 0);
  c.g.setStatusOk(1, 'p1', 50); // p1 answers during the pause
  const during = c.frames(1500);
  assert(during.every((f) => !f.fading && f.frontId === 'p0'), 'no fade while paused');
  c.g.setPaused(false, 1500);
  c.g.onState(c.state(0, 8.8), 1500);
  const resumed = c.frames(1500 + 3 * FRAME_MS);
  assert(resumed.some((f) => f.fading), 'fades once moving again');
});

test('glide: time spent paused does not count as movement on resume', () => {
  const road = straightRoad(4, 100, 0);
  const c = manual(road);
  const st = (pending) => c.state(0, pending, { speedMps: 1, stepLengthM: 100 });
  c.g.onState(st(0), 0, { snap: true });
  c.frame();
  for (let t = 100; t <= 1000; t += 100) { c.g.onState(st(0.003 * t), t); c.frames(t); }
  c.g.setPaused(true, 1000);
  c.frames(4000);
  c.g.setPaused(false, 4000);
  const n = c.log.length;
  for (let t = 4100; t <= 4600; t += 100) { c.frames(t); c.g.onState(st(3 + 0.003 * (t - 4000)), t); }
  const typical = steadyGrowth(3);
  const list = growths(c.log.slice(n - 1));
  assert(list.length > 20);
  for (const x of list) assert(x.grow > typical * 0.5 && x.grow < typical * 1.6, `growth ${(x.grow / typical).toFixed(2)}x at t=${x.t.toFixed(0)}`);
});

// ---- reduced motion and looking around ----

test('glide: reducedMotion: scale stays 1, opacity only 0 or 1, swaps on arrival', () => {
  const sim = makeSim({ input: { reducedMotion: true } });
  sim.run(6000);
  for (const f of sim.frames) {
    assert(!f.fading, 'no fades');
    for (const l of f.layers) {
      assertEqual(l.scale, 1);
      assert(l.opacity === 0 || l.opacity === 1, 'opacity ' + l.opacity);
    }
  }
  const swaps = sim.frames.filter((f) => f.swapped && !f.snap);
  assert(swaps.length >= 8, 'panoramas still change, got ' + swaps.length);
  for (const s of swaps) {
    const arrive = sim.arrivalMs(Number(s.frontId.slice(1)));
    assert(s.t >= arrive - 1 && s.t <= arrive + 150, `swap to ${s.frontId} at ${s.t}, arrival ${arrive}`);
  }
});

test('glide: looking sideways stops the magnification; the cone edge is gradual', () => {
  const side = makeSim({ input: { lookOffsetDeg: 90 } });
  side.run(4000);
  for (const f of side.frames) for (const l of f.layers) assertEqual(l.scale, 1);
  assert(fades(side.frames).length >= 4, 'panoramas still fade');
  const back = makeSim({ input: { lookOffsetDeg: -170 } });
  back.run(1000);
  for (const f of back.frames) for (const l of f.layers) assertEqual(l.scale, 1);
  // 5 degrees past the cone: two thirds of the motion.
  const edge = makeSim({ input: { lookOffsetDeg: config.MOTION_ZOOM_CONE_DEG + 5 } });
  edge.run(3000);
  const g = steadyGrowth(16.5) * (2 / 3);
  for (const x of growths(edge.frames).filter((y) => y.t > 0)) assertClose(x.grow, g, g * 0.03);
  // Turning the head away mid-ride eases the motion out over a few frames.
  const turn = makeSim();
  turn.run(1000);
  turn.input = { lookOffsetDeg: 120 };
  const n = turn.frames.length;
  turn.run(1500);
  const list = growths(turn.frames.slice(n - 1));
  assert(list[0].grow > 0 && list[0].grow < steadyGrowth(16.5), 'eases out rather than stopping dead');
  for (let i = 1; i < list.length; i++) assert(list[i].grow >= 0);
  assert(list[list.length - 1].grow < steadyGrowth(16.5) * 0.01, 'and ends still');
});

test('glide: MOTION_REF_DEPTH_M 0 turns the motion off; config overrides apply', () => {
  const off = makeSim({ config: { MOTION_REF_DEPTH_M: 0 } });
  off.run(3000);
  for (const f of off.frames) for (const l of f.layers) assertEqual(l.scale, 1);
  assert(fades(off.frames).length >= 3);
  const capped = makeSim({ config: { MOTION_MAX_SCALE: 1.2, MOTION_REF_DEPTH_M: 10 }, okDelay: Infinity });
  capped.run(2000);
  const last = capped.frames[capped.frames.length - 1];
  assertEqual(last.layers[last.front].scale, 1.2);
  const quick = makeSim({ config: { CROSSFADE_MS: 100, CROSSFADE_MIN_MS: 100 } });
  quick.run(4000);
  for (const fd of fades(quick.frames)) assertClose(fd.end - fd.start, 100, FRAME_MS + 1);
});

// ---- corrections ----

test('glide: corrections are absorbed smoothly (accelerating, states every 250 ms)', () => {
  const sim = makeSim({ stateMs: 250, speedFn: (t) => Math.min(6, 1 + t / 1500) });
  sim.run(10000);
  const list = growths(sim.frames).filter((x) => x.t > 300);
  assert(list.length > 500);
  let moving = 0;
  for (const x of list) {
    const rate = Math.min(6, 1 + x.t / 1500) * 3;
    const typical = steadyGrowth(rate);
    assert(x.grow >= 0, 'stepped backwards at t=' + x.t);
    assert(x.grow <= typical * 2.5, `jump of ${(x.grow / typical).toFixed(2)}x at t=${x.t.toFixed(0)}`);
    if (x.grow > typical * 0.4) moving++;
  }
  assert(moving > list.length * 0.97, 'motion (almost) never pauses: ' + moving + '/' + list.length);
  assert(fades(sim.frames).length >= 8);
});

test('glide: a speed reading that drops out is predicted for PREDICT_MAX_MS, then held', () => {
  const road = straightRoad(40, 100, 0);
  const c = manual(road);
  c.g.onState(c.state(0, 0, { stepLengthM: 100 }), 0, { snap: true });
  c.g.frame(0);
  c.g.onState(c.state(0, 1.65, { stepLengthM: 100 }), 100);
  const made = c.frames(1500);
  const front = (f) => f.layers[f.front].scale;
  const at = (t) => made.filter((f) => f.t <= t).pop();
  assert(front(at(450)) > front(at(200)), 'keeps moving at first');
  assertEqual(front(at(1500)), front(at(700)), 'then holds');
  assertClose(front(at(1500)) - 1, (1.65 + 16.5 * 0.4) / REF, 0.02);
  // A late state that agrees with a stop does not move the picture backwards.
  c.g.onState(c.state(0, 3, { stepLengthM: 100, speedMps: 0 }), 1500);
  const more = c.frames(2000);
  for (const x of growths([at(1500), ...more])) assert(x.grow >= 0);
});

// ---- with the real engine ----

test('glide: driven by the real ride engine', async () => {
  const road = straightRoad(40, 10, 0);
  const engine = createRideEngine({ provider: createFakeProvider(road) });
  engine.setMultiplier(3);
  const g = createGlide();
  let now = 0;
  let snap = true;
  engine.onState((s) => { g.onState(s, now, { snap }); snap = false; });
  engine.begin(road[0], 0);
  const frames = [];
  const oks = [];
  let nextTick = 0;
  for (let n = 0; n * FRAME_MS <= 6000; n++) {
    const t = n * FRAME_MS;
    while (nextTick <= t) {
      now = nextTick;
      await engine.tick(5.5, nextTick);
      nextTick += 100;
    }
    now = t;
    for (const o of oks.filter((x) => x.at <= t && !x.done)) { o.done = true; g.setStatusOk(o.slot, o.panoId, o.at); }
    const f = g.frame(t);
    for (const l of f.loads) oks.push({ at: t + 100, slot: l.slot, panoId: l.panoId });
    frames.push({
      t, front: f.front, top: f.top, fading: f.fading, swapped: f.swapped, snap: f.snap,
      layers: f.layers.map((l) => ({ ...l })), frontId: f.layers[f.front].panoId,
    });
  }
  const state = engine.getState();
  const frontIdx = Number(frames[frames.length - 1].frontId.slice(1));
  const engIdx = Number(state.pano.id.slice(1));
  assert(engIdx >= 9, 'engine rode on, at ' + state.pano.id);
  assert(frontIdx === engIdx || frontIdx === engIdx + 1, `display keeps up: front p${frontIdx}, engine p${engIdx}`);
  const typical = steadyGrowth(16.5);
  for (const x of growths(frames).filter((y) => y.t > 200)) {
    assert(x.grow > typical * 0.9 && x.grow < typical * 1.1, `growth ${(x.grow / typical).toFixed(3)}x at t=${x.t.toFixed(0)}`);
  }
  const done = fades(frames);
  assert(done.length >= 8, 'fades: ' + done.length);
  for (const fd of done) {
    const arrive = (Number(fd.panoId.slice(1)) * 10 / 16.5) * 1000;
    assert(fd.start < arrive && Math.abs(fd.end - arrive) <= 60, `fade to ${fd.panoId}: ${fd.start.toFixed(0)}..${fd.end.toFixed(0)}, arrival ${arrive.toFixed(0)}`);
  }
});
