import { test, assertEqual, assert } from './harness.js';
import { mixFor } from '../src/ui/music.js';
import { MUSIC_TRACKS } from '../src/config.js';

test('music: resting it is soft and muffled, and pedalling opens it up', () => {
  const [rest, easy, brisk] = [0, 0.25, 0.6].map((e) => mixFor('ride', e));
  assert(rest.volume > 0.3, 'never silent');
  assert(rest.volume < easy.volume && easy.volume < brisk.volume);
  assert(rest.cutoffHz < 1000 && easy.cutoffHz > rest.cutoffHz && brisk.cutoffHz === 18000);
  assertEqual(mixFor('ride', 1), brisk);
});

test('music: a wind behind her gives it a lift, without going past full volume', () => {
  assert(mixFor('ride', 1, true).volume > mixFor('ride', 1).volume);
  assert(mixFor('ride', 1, true).volume <= 1);
  assert(mixFor('ride', 1, true).bassDb > 0);
});

test('music: a question hushes it however hard she pedals', () => {
  assertEqual(mixFor('question', 1, true), mixFor('question', 0));
  assert(mixFor('question', 1).volume < mixFor('ride', 0.5).volume);
});

test('music: every track has its credit, and its file', async () => {
  const fs = typeof process === 'undefined' ? null : await import('node:fs');   // the browser test page cannot look at files
  for (const t of MUSIC_TRACKS) {
    assert(t.title && t.by && /^CC/.test(t.licence) && /^https:/.test(t.from), t.title);
    if (fs) assert(fs.existsSync(new URL(`../assets/music/ride/${t.file}.mp3`, import.meta.url)), t.file);
  }
});
