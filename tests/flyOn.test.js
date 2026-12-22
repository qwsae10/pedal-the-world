import { test, assert, assertEqual } from './harness.js';
import { createFlyOn } from '../src/core/flyOn.js';

function msToFill(speedMps) {
  const f = createFlyOn({ countdownS: 6, pedalM: 40 });
  for (let ms = 100; ms <= 10000; ms += 100) if (f.tick(100, speedMps).done) return ms;
  return null;
}

test('fly on: takes the full countdown with no pedalling', () => {
  assertEqual(msToFill(0), 6000);
  assertEqual(createFlyOn({ countdownS: 6, pedalM: 40 }).tick(0, 0), { frac: 0, secondsLeft: 6, done: false });
});

test('fly on: pedalling gets there sooner, but never too soon to read the answer', () => {
  const easy = msToFill(4);
  const hard = msToFill(6);
  assert(easy < 4000 && hard < easy, `${easy} ${hard}`);
  assert(msToFill(20) >= 2000, `${msToFill(20)}`);
});
