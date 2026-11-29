import { test, assert, assertEqual, assertClose } from './harness.js';
import { mulberry32 } from '../src/core/countries.js';
import { createSprintPlanner, SPRINT_DEFAULTS } from '../src/core/sprint.js';

// Small numbers keep the timelines easy to follow: with rng 0.5 the gap is 15 s,
// so a sprint is ready at 15 s, starts at 17 s, ends at 27 s and clears at 30 s.
const CONFIG = { gapMinMs: 10000, gapMaxMs: 20000, readyMs: 2000, sprintMs: 10000, resultMs: 3000, targetMps: 5, bonusPoints: 100 };
const half = () => 0.5;

/** A rider feeding running totals to the planner, like the ride screen does. */
function rider(planner) {
  const r = { ms: 0, m: 0, canSprint: true };
  const send = () => planner.update({ elapsedMs: r.ms, pedalledM: r.m, canSprint: r.canSprint });
  r.go = (ms, mps = 0, step = 250) => {
    const end = r.ms + ms;
    while (r.ms < end) {
      const dt = Math.min(step, end - r.ms);
      r.ms += dt;
      r.m += (mps * dt) / 1000;
      send();
    }
  };
  // Paused or answering: the totals stand still while updates keep coming.
  r.hold = (n) => { for (let i = 0; i < n; i++) send(); };
  send();
  return r;
}

function newPlanner(opts = {}) {
  const planner = createSprintPlanner({ rng: opts.rng || half, enabled: opts.enabled, config: { ...CONFIG, ...opts.config } });
  const seen = [];
  planner.onState((st) => seen.push(st));
  return { planner, seen };
}

test('sprint: defaults, and a ride never opens with a sprint', () => {
  assertEqual(SPRINT_DEFAULTS, { gapMinMs: 180000, gapMaxMs: 360000, readyMs: 5000, sprintMs: 20000, resultMs: 5000, targetMps: 5.4, bonusPoints: 150 });
  const planner = createSprintPlanner({ rng: mulberry32(3) });
  const r = rider(planner);
  const st = planner.getState();
  assertEqual(st.phase, 'idle');
  assertEqual(st.enabled, true);
  assertEqual(st.targetMps, 5.4);
  assert(st.remainingMs >= 180000 && st.remainingMs <= 360000, `first gap ${st.remainingMs}`);
  r.go(179000, 6, 1000);
  assertEqual(planner.getState().phase, 'idle');
});

test('sprint: a full cycle on target wins the bonus once', () => {
  const { planner } = newPlanner();
  const r = rider(planner);
  r.go(14750);
  assertEqual(planner.getState().phase, 'idle');
  assertEqual(planner.getState().remainingMs, 250);
  r.go(250);
  let st = planner.getState();
  assertEqual([st.phase, st.remainingMs, st.progress], ['ready', 2000, 0]);
  r.go(2000);
  st = planner.getState();
  assertEqual([st.phase, st.remainingMs, st.progress, st.averageMps], ['sprinting', 10000, 0, 0]);
  r.go(5000, 5);
  st = planner.getState();
  assertEqual([st.phase, st.remainingMs, st.progress], ['sprinting', 5000, 0.5]);
  assertClose(st.averageMps, 5, 1e-9);
  assertEqual(st.success, null);
  r.go(5000, 5);
  st = planner.getState();
  assertEqual([st.phase, st.success, st.bonusPoints, st.totalBonus, st.sprintsDone, st.sprintsWon], ['result', true, 100, 100, 1, 1]);
  assertClose(st.averageMps, 5, 1e-9);
  assertEqual(st.remainingMs, 3000);
  r.go(2750);
  assertEqual(planner.getState().totalBonus, 100, 'still awarded once');
  r.go(250);
  st = planner.getState();
  assertEqual([st.phase, st.remainingMs, st.success, st.bonusPoints, st.averageMps, st.totalBonus], ['idle', 15000, null, 0, 0, 100]);
});

test('sprint: a missed sprint costs nothing', () => {
  const { planner } = newPlanner();
  const r = rider(planner);
  r.go(17000, 8);
  r.go(10000, 4.9);
  const st = planner.getState();
  assertEqual([st.phase, st.success, st.bonusPoints, st.totalBonus, st.sprintsDone, st.sprintsWon], ['result', false, 0, 0, 1, 0]);
  assertClose(st.averageMps, 4.9, 1e-9);
  r.go(3000);
  assertEqual(planner.getState().phase, 'idle');
});

test('sprint: each gap is drawn with the rng between min and max', () => {
  assertEqual(createSprintPlanner({ rng: () => 0, config: CONFIG }).getState().remainingMs, 10000);
  assertEqual(createSprintPlanner({ rng: () => 1, config: CONFIG }).getState().remainingMs, 20000);
  const { planner, seen } = newPlanner({ rng: mulberry32(42) });
  const gaps = [planner.getState().remainingMs];
  const r = rider(planner);
  r.go(400000, 6, 500);
  for (let i = 1; i < seen.length; i++) {
    if (seen[i].phase === 'idle' && seen[i - 1].phase === 'result') gaps.push(seen[i].remainingMs);
  }
  assert(gaps.length >= 10, `${gaps.length} gaps`);
  assert(gaps.every((g) => g >= 10000 && g <= 20000), `gaps in range: ${gaps}`);
  assert(new Set(gaps).size > 3, 'gaps vary');
  assertEqual(planner.getState().sprintsWon, planner.getState().sprintsDone);
});

test('sprint: waits while canSprint is false, and a running sprint ignores it', () => {
  const { planner } = newPlanner();
  const r = rider(planner);
  r.canSprint = false;
  r.go(20000);
  let st = planner.getState();
  assertEqual([st.phase, st.remainingMs], ['idle', 0]);
  r.canSprint = true;
  r.go(250);
  st = planner.getState();
  assertEqual([st.phase, st.remainingMs], ['ready', 2000], 'the warning starts in full');
  r.canSprint = false;
  r.go(2000);
  assertEqual(planner.getState().phase, 'sprinting');
  r.go(10000, 6);
  assertEqual([planner.getState().phase, planner.getState().success], ['result', true]);
});

test('sprint: listeners hear phase changes and the countdown, not idle ticks', () => {
  const { planner, seen } = newPlanner();
  const r = rider(planner);
  r.go(14750);
  assertEqual(seen.length, 0, 'quiet while idle');
  r.go(250);
  assertEqual(seen.map((s) => s.phase), ['ready']);
  r.go(2000);
  assertEqual(seen.length, 9, 'every ready update plus the start');
  assertEqual(seen[8].phase, 'sprinting');
  const extra = [];
  const off = planner.onState((s) => extra.push(s));
  r.go(1000, 6);
  assertEqual(extra.length, 4);
  off();
  r.go(1000, 6);
  assertEqual(extra.length, 4, 'unsubscribed');
  assertEqual(seen.length, 17);
});

test('sprint: one long jump passes through every phase in order', () => {
  const { planner, seen } = newPlanner();
  planner.update({ elapsedMs: 0, pedalledM: 0, canSprint: true });
  planner.update({ elapsedMs: 40000, pedalledM: 400, canSprint: true });
  assertEqual(seen.map((s) => s.phase), ['ready', 'sprinting', 'result', 'idle']);
  const result = seen[2];
  assertEqual([result.success, result.bonusPoints, result.remainingMs], [true, 100, 3000]);
  assertClose(result.averageMps, 10, 1e-9, 'distance spread evenly over the jump');
  const st = planner.getState();
  // The next gap counts from when the result cleared (30 s), not from the update.
  assertEqual([st.phase, st.remainingMs, st.totalBonus, st.sprintsDone], ['idle', 5000, 100, 1]);
});

test('sprint: a jump into the middle of a sprint places its start fairly', () => {
  const { planner } = newPlanner();
  planner.update({ elapsedMs: 0, pedalledM: 0, canSprint: true });
  planner.update({ elapsedMs: 14000, pedalledM: 0, canSprint: true });
  planner.update({ elapsedMs: 22000, pedalledM: 80, canSprint: true });
  const st = planner.getState();
  assertEqual([st.phase, st.progress, st.remainingMs], ['sprinting', 0.5, 5000]);
  // 10 m/s over the jump puts the start at 30 m, so 50 m in 5 s.
  assertClose(st.averageMps, 10, 1e-9);
});

test('sprint: a pause mid-sprint freezes it', () => {
  const { planner, seen } = newPlanner();
  const r = rider(planner);
  r.go(17000);
  r.go(4000, 6);
  const before = seen.length;
  r.canSprint = false;
  r.hold(50);
  let st = planner.getState();
  assertEqual([st.phase, st.remainingMs, st.progress], ['sprinting', 6000, 0.4]);
  assertClose(st.averageMps, 6, 1e-9);
  assertEqual(seen.length, before + 50, 'the countdown still redraws');
  r.go(6000, 5);
  st = planner.getState();
  assertEqual([st.phase, st.success], ['result', true]);
  assertClose(st.averageMps, 5.4, 1e-9, 'average over riding time only');
});

test('sprint: a target of 0 or a non-number falls back to the default', () => {
  for (const targetMps of [0, -2, NaN, Infinity, '6', null, undefined]) {
    const planner = createSprintPlanner({ rng: half, config: { ...CONFIG, targetMps } });
    assertEqual(planner.getState().targetMps, 5.4, `target ${String(targetMps)}`);
  }
  // So standing still never wins.
  const { planner } = newPlanner({ config: { targetMps: 0 } });
  const r = rider(planner);
  r.go(27000);
  assertEqual([planner.getState().phase, planner.getState().success], ['result', false]);
});

test('sprint: gapMaxMs below gapMinMs gives a fixed gap; bad durations use defaults', () => {
  const fixed = createSprintPlanner({ rng: () => 0.99, config: { gapMinMs: 20000, gapMaxMs: 5000 } });
  assertEqual(fixed.getState().remainingMs, 20000);
  const { planner } = newPlanner({ config: { gapMinMs: 0, gapMaxMs: 0, readyMs: -5, sprintMs: 0, resultMs: NaN, bonusPoints: 'lots' } });
  const r = rider(planner);
  assertEqual([planner.getState().phase, planner.getState().remainingMs], ['ready', 5000]);
  r.go(5000);
  assertEqual([planner.getState().phase, planner.getState().remainingMs], ['sprinting', 20000]);
  r.go(20000, 6);
  const st = planner.getState();
  assertEqual([st.phase, st.bonusPoints, st.remainingMs], ['result', 150, 5000]);
});

test('sprint: totals that go backwards or are not finite are ignored', () => {
  const { planner } = newPlanner();
  planner.update({ elapsedMs: NaN, pedalledM: 0, canSprint: true });
  planner.update({ elapsedMs: 5000, pedalledM: 0, canSprint: true });
  assertEqual(planner.getState().remainingMs, 15000, 'the gap counts from the first good update');
  planner.update({ elapsedMs: 22000, pedalledM: 0, canSprint: true });
  assertEqual(planner.getState().phase, 'sprinting');
  planner.update({ elapsedMs: 23000, pedalledM: 10, canSprint: true });
  planner.update({ elapsedMs: 1000, pedalledM: 2, canSprint: true });
  planner.update({ elapsedMs: Infinity, pedalledM: NaN, canSprint: true });
  planner.update({ elapsedMs: '99999', pedalledM: Infinity, canSprint: true });
  let st = planner.getState();
  assertEqual([st.phase, st.remainingMs], ['sprinting', 9000]);
  assertClose(st.averageMps, 10, 1e-9);
  planner.update({ elapsedMs: 24000, pedalledM: 15, canSprint: true });
  st = planner.getState();
  assertClose(st.averageMps, 7.5, 1e-9, 'distance counts from the highest total seen');
});

test('sprint: switching off mid-sprint abandons it with no bonus', () => {
  let draws = 0;
  const { planner, seen } = newPlanner({ rng: () => { draws++; return 0.5; } });
  const r = rider(planner);
  r.go(20000, 8);
  assertEqual(planner.getState().phase, 'sprinting');
  const before = seen.length;
  planner.setEnabled(false);
  let st = planner.getState();
  assertEqual([st.phase, st.enabled, st.remainingMs, st.totalBonus, st.sprintsDone], ['idle', false, 0, 0, 0]);
  assertEqual(seen.length, before + 1);
  r.go(60000, 8);
  assertEqual(planner.getState().phase, 'idle', 'does nothing while off');
  assertEqual(seen.length, before + 1);
  planner.setEnabled(false);
  assertEqual(seen.length, before + 1, 'no change, no call');
  planner.setEnabled(true);
  assertEqual(draws, 2, 'a fresh gap');
  r.go(250);
  assertEqual(planner.getState().remainingMs, 15000, 'the gap counts from the first update after switching on');
  r.go(1000);
  st = planner.getState();
  assertEqual([st.phase, st.enabled, st.remainingMs], ['idle', true, 14000]);
});

test('sprint: switching off during a result keeps the bonus already won', () => {
  const { planner } = newPlanner();
  const r = rider(planner);
  r.go(27000, 6);
  assertEqual(planner.getState().phase, 'result');
  planner.setEnabled(false);
  const st = planner.getState();
  assertEqual([st.phase, st.success, st.bonusPoints, st.totalBonus, st.sprintsWon], ['idle', null, 0, 100, 1]);
});

test('sprint: created switched off, it stays idle and draws nothing', () => {
  let draws = 0;
  const { planner, seen } = newPlanner({ enabled: false, rng: () => { draws++; return 0.5; } });
  const r = rider(planner);
  r.go(100000, 8);
  const st = planner.getState();
  assertEqual([st.phase, st.enabled, st.remainingMs, st.sprintsDone], ['idle', false, 0, 0]);
  assertEqual([draws, seen.length], [0, 0]);
});
