import { test, assert, assertEqual } from './harness.js';
import { mulberry32 } from '../src/core/countries.js';
import { createTutor, blankLearning, cleanLearning } from '../src/core/tutor.js';
import facts from '../src/data/facts.js';

const make = (o = {}) => createTutor({ learning: blankLearning(), questions: 'auto', facts, ...o });
const result = (code, correct, tries = 1, early = false) => ({ answer: { code }, correct, tries, early });

test('tutor: starts a step up, gets harder with right answers and easier with misses', () => {
  const t = make();
  assertEqual([t.level(), t.rules().optionDifficulty, t.rules().tries], [1, 'normal', 2]);
  for (let i = 0; i < 5; i++) t.learn(result('FR', true));
  assertEqual(t.level(), 2);
  for (let i = 0; i < 20; i++) t.learn(result('FR', true));
  assertEqual([t.level(), t.rules().optionDifficulty], [3, 'hard']);
  t.learn(result('FR', false));
  t.learn(result('FR', false));
  assertEqual(t.level(), 1);
  for (let i = 0; i < 3; i++) t.learn(result('FR', false));
  assertEqual([t.level(), t.rules().optionDifficulty], [0, 'easy']);
});

test('tutor: settles where most answers are right', () => {
  // A rider who gets 95, 85, 65 and 40 in 100 right at the four levels.
  const chance = [0.95, 0.85, 0.65, 0.4];
  const t = make();
  const rng = mulberry32(8);
  let right = 0;
  const n = 4000;
  for (let i = 0; i < n; i++) {
    const ok = rng() < chance[t.level()];
    if (ok) right++;
    t.learn(result('FR', ok));
  }
  assert(right / n > 0.7 && right / n < 0.82, `${right / n}`);
});

test('tutor: a setting fixes the level', () => {
  assertEqual(['easy', 'medium', 'hard'].map((questions) => make({ questions }).level()), [0, 2, 3]);
});

test('tutor: familiar countries first, new ones before old, missed ones again', () => {
  const t = make({ isStamped: (c) => c === 'FR' });
  assert(t.weigh('IT') > t.weigh('FR'), 'a new stamp is more fun');
  assert(t.weigh('KG') < t.weigh('IT') / 5, 'seldom on a first ride');
  t.learn(result('FR', false));
  assert(t.wasMissed('FR') && t.weigh('FR') > t.weigh('IT'));
  t.learn(result('FR', true, 2));
  assert(t.wasMissed('FR'), 'a second try is not quite knowing it');
  t.learn(result('FR', true));
  assert(!t.wasMissed('FR'));
});

test('tutor: what it learnt survives a save, and a bad save does no harm', () => {
  const t = make();
  t.learn(result('JP', false));
  t.learn(result('IT', true));
  t.visited('Rome');
  const again = make({ learning: JSON.parse(JSON.stringify(t.learning())) });
  assertEqual(again.learning(), t.learning());
  assert(again.isStale('Rome') && again.wasMissed('JP'));
  assertEqual(cleanLearning({ grade: 'x', missed: 7, places: [1, 'Oslo', 'Oslo'] }), { grade: 1, missed: [], places: ['Oslo'] });
  assertEqual(cleanLearning(undefined), blankLearning());
  assertEqual(cleanLearning({ skill: 0.6 }).grade, 1.6, 'a level saved by the older game counts from the new start');
});
