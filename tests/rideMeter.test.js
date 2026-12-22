import { test, assertClose, assertEqual } from './harness.js';
import { createRideMeter } from '../src/core/rideMeter.js';

function ride(meter, fromMs, seconds, mps, step = 250) {
  let t = fromMs;
  for (; t < fromMs + seconds * 1000; t += step) meter.tick(mps, t);
  return t;
}

test('meter: distance is speed times time, and the clock runs while she pedals', () => {
  const m = createRideMeter();
  m.tick(5, 0);
  ride(m, 250, 60, 5);
  assertClose(m.totals().pedalledM, 300, 0.01);
  assertClose(m.totals().elapsedMs, 60000, 1);
});

test('meter: the clock waits when she rests, after a short breather', () => {
  const m = createRideMeter();
  let t = ride(m, 0, 10, 5);
  t = ride(m, t, 60, 0);
  assertClose(m.totals().elapsedMs, 12750, 300);
  ride(m, t, 10, 5);
  assertClose(m.totals().elapsedMs, 22750, 300);
});

test('meter: a pause and a long gap in the readings add nothing', () => {
  const m = createRideMeter();
  let t = ride(m, 0, 10, 5);
  const before = { ...m.totals() };
  m.pause();
  m.tick(5, t + 60000);
  assertEqual(m.totals(), before);
  m.tick(5, t + 120000);
  assertEqual(m.totals(), before);
});
