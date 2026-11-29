import { test, assert, assertEqual, assertClose } from './harness.js';
import { M_PER_MILE, splitLengthFor, createSplitTracker, isNewBest } from '../src/core/splits.js';

test('splits: split length is a mile for mi and a kilometre otherwise', () => {
  assertEqual(M_PER_MILE, 1609.344);
  assertEqual(splitLengthFor('mi'), 1609.344);
  assertEqual(splitLengthFor('km'), 1000);
  assertEqual(splitLengthFor(undefined), 1000);
});

test('splits: no split until a boundary is reached, then it is reported once', () => {
  const tr = createSplitTracker({ splitLengthM: 1000 });
  assertEqual(tr.update(400, 40000), []);
  assertEqual(tr.update(999, 99900), []);
  assertEqual(tr.update(1000, 100000), [{ index: 0, ms: 100000 }]);
  assertEqual(tr.update(1000, 101000), [], 'standing on the boundary does not repeat it');
  assertEqual(tr.getSplits(), [{ index: 0, ms: 100000 }]);
});

test('splits: the time at a boundary is interpolated between samples', () => {
  const tr = createSplitTracker({ splitLengthM: 1000 });
  tr.update(900, 90000);
  // 1000 m is a quarter of the way from 900 m to 1300 m: 90 s + 0.25 * 40 s.
  const done = tr.update(1300, 130000);
  assertEqual(done.length, 1);
  assertClose(done[0].ms, 100000, 1e-6);
  const cur = tr.current();
  assertEqual(cur.index, 1);
  assertClose(cur.distanceM, 300, 1e-9);
  assertClose(cur.ms, 30000, 1e-6);
});

test('splits: each split is timed from the end of the one before', () => {
  const tr = createSplitTracker({ splitLengthM: 1000 });
  tr.update(1000, 120000);
  tr.update(2000, 210000);
  tr.update(3000, 310000);
  assertEqual(tr.getSplits(), [
    { index: 0, ms: 120000 },
    { index: 1, ms: 90000 },
    { index: 2, ms: 100000 },
  ]);
});

test('splits: one update can complete several splits', () => {
  const tr = createSplitTracker({ splitLengthM: 1000 });
  tr.update(500, 50000);
  const done = tr.update(3500, 350000);
  assertEqual(done.map((s) => s.index), [0, 1, 2]);
  for (const s of done) assertClose(s.ms, 100000, 1e-6);
  assertClose(tr.current().distanceM, 500, 1e-9);
  assertClose(tr.current().ms, 50000, 1e-6);
});

test('splits: mile splits land on mile boundaries without drift', () => {
  const tr = createSplitTracker({ splitLengthM: splitLengthFor('mi') });
  // A steady 5 m/s, sampled every 250 ms, for just over ten miles.
  let count = 0;
  for (let i = 1; i <= 13000; i++) count += tr.update(i * 1.25, i * 250).length;
  assertEqual(count, 10);
  for (const s of tr.getSplits()) assertClose(s.ms, (M_PER_MILE / 5) * 1000, 1e-3);
});

test('splits: backwards and non-finite samples are ignored', () => {
  const tr = createSplitTracker({ splitLengthM: 1000 });
  tr.update(800, 80000);
  assertEqual(tr.update(700, 90000), [], 'distance went backwards');
  assertEqual(tr.update(900, 70000), [], 'time went backwards');
  assertEqual(tr.update(NaN, 95000), []);
  assertEqual(tr.update(1200, Infinity), []);
  assertEqual(tr.update('1200', 95000), [], 'strings are not numbers');
  assertEqual(tr.current(), { index: 0, distanceM: 800, ms: 80000 });
  // The bad samples left no trace: 1000 m is halfway from 800 m to 1200 m.
  assertClose(tr.update(1200, 120000)[0].ms, 100000, 1e-6);
});

test('splits: the first sample is measured from the start of the ride', () => {
  const tr = createSplitTracker({ splitLengthM: 1000 });
  assertEqual(tr.current(), { index: 0, distanceM: 0, ms: 0 });
  // First sample already past a boundary: interpolate from 0 m at 0 ms.
  const done = tr.update(1500, 150000);
  assertEqual(done.length, 1);
  assertClose(done[0].ms, 100000, 1e-6);
});

test('splits: no time between samples gives a zero split that is never the fastest', () => {
  const tr = createSplitTracker({ splitLengthM: 1000 });
  tr.update(1000, 200000);
  const done = tr.update(2000, 200000);
  assertEqual(done, [{ index: 1, ms: 0 }]);
  assertEqual(tr.fastest(), { index: 0, ms: 200000 });
  assertEqual(isNewBest(300000, tr.getSplits()), { index: 0, ms: 200000 });
});

test('splits: a split length that is not positive never completes a split', () => {
  for (const splitLengthM of [0, -1000, NaN, undefined]) {
    const tr = createSplitTracker({ splitLengthM });
    assertEqual(tr.update(5000, 500000), []);
    assertEqual(tr.getSplits(), []);
    assertEqual(tr.fastest(), null);
    assertEqual(tr.current(), { index: 0, distanceM: 5000, ms: 500000 });
  }
});

test('splits: fastest picks the lowest time, the earliest on a tie, and splits are copies', () => {
  const tr = createSplitTracker({ splitLengthM: 1000 });
  assertEqual(tr.fastest(), null);
  tr.update(1000, 100000);
  tr.update(2000, 190000);
  tr.update(3000, 280000);
  assertEqual(tr.fastest(), { index: 1, ms: 90000 });
  tr.getSplits()[0].ms = 1;
  tr.fastest().ms = 1;
  assertEqual(tr.getSplits()[0], { index: 0, ms: 100000 }, 'outside changes do not leak in');
  assertEqual(tr.fastest(), { index: 1, ms: 90000 });
});

test('splits: isNewBest needs a strictly faster split, or any split when there is no best', () => {
  const splits = [{ index: 0, ms: 300000 }, { index: 1, ms: 280000 }];
  assertEqual(isNewBest(null, splits), { index: 1, ms: 280000 });
  assertEqual(isNewBest(undefined, splits), { index: 1, ms: 280000 });
  assertEqual(isNewBest(290000, splits), { index: 1, ms: 280000 });
  assertEqual(isNewBest(280000, splits), null, 'a tie is not a new best');
  assertEqual(isNewBest(250000, splits), null);
  assertEqual(isNewBest(null, []), null);
  assert(isNewBest(250000, null) === null, 'no splits at all');
});
