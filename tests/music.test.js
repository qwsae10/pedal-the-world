import { test, assertEqual, assert } from './harness.js';
import { mixFor } from '../src/ui/music.js';

test('music: resting she hears the base alone, and each layer joins as she speeds up', () => {
  assertEqual([mixFor('ride', 0).beat, mixFor('ride', 0).tune], [0, 0]);
  assert(mixFor('ride', 0).base > 0, 'never silent');
  const half = mixFor('ride', 0.45);
  assert(half.beat === 1 && half.tune > 0 && half.tune < 1, 'the beat is in before the melody');
  assertEqual(mixFor('ride', 1), { base: 1, beat: 1, tune: 1 });
});

test('music: a question hushes it however hard she pedals', () => {
  assertEqual(mixFor('question', 1), mixFor('question', 0));
  assertEqual(mixFor('question', 1).beat, 0);
});
