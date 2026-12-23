import { test, assert, assertEqual } from './harness.js';
import data from '../src/data/countries.js';
import { createCountryIndex, mulberry32 } from '../src/core/countries.js';
import { createTourGame } from '../src/core/tourGame.js';

const countries = createCountryIndex(data);
const CONFIG = {
  LEG_LENGTH_M: 300, CHOICES_START: 6, CHOICES_END: 3,
  POINTS_BASE: 100, POINTS_PER_EXTRA_CHOICE: 50,
  STREAK_MULTIPLIERS: [[5, 2], [3, 1.5]], DISTANCE_POINT_M: 10, GOLDEN_CHANCE: 0,
};

/** Drops the rider in the given countries, in order, and records what was excluded. */
function fakeDropper(codes) {
  let i = 0;
  const calls = [];
  return {
    calls,
    async drop({ excludeCodes = [], among = null } = {}) {
      calls.push(excludeCodes.slice());
      const country = countries.getCountry(among ? among[0] : codes[i++ % codes.length]);
      return { pano: { id: `p-${country.code}`, lat: 0, lng: 0, links: [{ id: 'n', heading: 0 }] }, country };
    },
  };
}

function newGame(opts = {}) {
  const dropper = fakeDropper(opts.codes || ['FR', 'JP', 'BR', 'KE', 'AU', 'US', 'IN', 'ES']);
  const game = createTourGame({ dropper, countries, rng: mulberry32(7), rideMinutes: opts.rideMinutes || 0, config: { ...CONFIG, ...opts.config }, ...opts.deps });
  return { game, dropper };
}

/** Answers the current question right or wrong. */
function answer(game, answerCode, right) {
  const st = game.getState();
  const pick = right ? answerCode : st.choices.find((c) => c.code !== answerCode).code;
  assert(game.submitGuess(pick), 'guess accepted');
  return game.getState();
}

test('tour: the next place can be found early, once, without giving it away', async () => {
  const { game, dropper } = newGame();
  assertEqual(await game.prepareLeg(), null, 'not before the first leg');
  await game.startLeg();
  assertEqual(await game.prepareLeg(), null, 'not while riding');
  game.guessNow();
  assertEqual((await game.prepareLeg()).id, 'p-JP');
  await game.prepareLeg();
  assertEqual(game.getState().answer, null);
  answer(game, 'FR', true);
  game.stay();
  game.flyOn();
  assertEqual((await game.startLeg()).country.code, 'JP');
  assertEqual(dropper.calls, [[], ['FR']], 'one search a leg, and never the country she is in');
});

test('tour: a failed early search is tried again when the leg starts', async () => {
  let fail = false;
  const inner = fakeDropper(['FR', 'JP']);
  const game = createTourGame({ dropper: { drop: async (o) => { if (fail) throw new Error('offline'); return inner.drop(o); } }, countries, rng: mulberry32(7), config: CONFIG });
  await game.startLeg();
  game.guessNow();
  fail = true;
  assertEqual(await game.prepareLeg(), null);
  fail = false;
  answer(game, 'FR', false);
  game.flyOn();
  assertEqual((await game.startLeg()).country.code, 'JP');
});

test('tour: a leg starts with every choice and hides the answer', async () => {
  const { game } = newGame();
  assertEqual(game.getState().phase, 'travelling');
  const drop = await game.startLeg();
  const st = game.getState();
  assertEqual(drop.country.code, 'FR');
  assertEqual(st.phase, 'riding');
  assertEqual(st.choices.length, 6);
  assert(st.choices.some((c) => c.code === 'FR'), 'the answer is among the choices');
  assertEqual(st.answer, null);
  assertEqual(st.pointsNow, 250);
});

test('tour: pedalling removes wrong choices and lowers the prize, never the answer', async () => {
  const { game } = newGame();
  await game.startLeg();
  const seen = [];
  for (const m of [0, 50, 99, 100, 150, 200, 299]) {
    game.update({ pedalledM: m, elapsedMs: m * 100 });
    const st = game.getState();
    assert(st.choices.some((c) => c.code === 'FR'), `answer still there at ${m} m`);
    seen.push([st.choices.length, st.pointsNow]);
  }
  assertEqual(seen, [[6, 250], [6, 250], [6, 250], [5, 200], [5, 200], [4, 150], [4, 150]]);
  assertEqual(game.getState().phase, 'riding');
});

test('tour: the milestone asks the question with the fewest choices', async () => {
  const { game } = newGame();
  await game.startLeg();
  game.update({ pedalledM: 300, elapsedMs: 60000 });
  let st = game.getState();
  assertEqual(st.phase, 'question');
  assertEqual(st.choices.length, 3);
  assertEqual(st.pointsNow, 100);
  st = answer(game, 'FR', true);
  assertEqual(st.phase, 'reveal');
  assertEqual(st.correct, true);
  assertEqual(st.answer.code, 'FR');
  assertEqual(st.lastPoints, 100);
  assertEqual(st.score, 100 + 30, 'answer points plus 1 per 10 m');
});

test('tour: guessing early scores more', async () => {
  const { game } = newGame();
  await game.startLeg();
  game.update({ pedalledM: 20, elapsedMs: 4000 });
  assert(game.guessNow());
  assertEqual(game.getState().phase, 'question');
  const st = answer(game, 'FR', true);
  assertEqual(st.lastPoints, 250);
  assertEqual(st.results[0].choices, 6);
});

test('tour: a wrong answer scores nothing and resets the streak, and the ride goes on', async () => {
  const { game } = newGame();
  let m = 0;
  const codes = ['FR', 'JP', 'BR', 'KE'];
  const points = [];
  for (let i = 0; i < 4; i++) {
    await game.startLeg();
    m += 300;
    game.update({ pedalledM: m, elapsedMs: m * 100 });
    const st = answer(game, codes[i], i !== 2);
    points.push([st.lastPoints, st.streak]);
    assert(game.flyOn());
    assertEqual(game.getState().phase, 'travelling');
  }
  // third right answer in a row would be x1.5; here the third is wrong
  assertEqual(points, [[100, 1], [100, 2], [0, 0], [100, 1]]);
  assertEqual(game.getState().bestStreak, 2);
});

test('tour: streaks multiply the prize at 3 and 5 in a row', async () => {
  const { game } = newGame();
  const codes = ['FR', 'JP', 'BR', 'KE', 'AU', 'US'];
  let m = 0;
  const got = [];
  for (const code of codes) {
    await game.startLeg();
    m += 300;
    game.update({ pedalledM: m, elapsedMs: m * 100 });
    got.push(answer(game, code, true).lastPoints);
    game.flyOn();
  }
  assertEqual(got, [100, 100, 150, 150, 200, 200]);
});

test('tour: each leg avoids countries already visited', async () => {
  const { game, dropper } = newGame();
  let m = 0;
  for (const code of ['FR', 'JP', 'BR']) {
    await game.startLeg();
    m += 300;
    game.update({ pedalledM: m, elapsedMs: m * 100 });
    answer(game, code, true);
    game.flyOn();
  }
  assertEqual(dropper.calls, [[], ['FR'], ['FR', 'JP']]);
});

test('tour: staying keeps the country, scores distance and asks nothing more', async () => {
  const { game } = newGame();
  await game.startLeg();
  game.update({ pedalledM: 300, elapsedMs: 60000 });
  answer(game, 'FR', true);
  assert(game.stay());
  let st = game.getState();
  assertEqual(st.phase, 'staying');
  assertEqual(st.answer.code, 'FR');
  game.update({ pedalledM: 2300, elapsedMs: 400000 });
  st = game.getState();
  assertEqual(st.phase, 'staying');
  assertEqual(st.score, 100 + 230);
  assert(!game.guessNow());
  assert(game.flyOn());
  assertEqual(game.getState().phase, 'travelling');
  await game.startLeg();
  assertEqual(game.getState().legProgressM, 0, 'the new leg counts from where she is now');
  game.update({ pedalledM: 2400, elapsedMs: 420000 });
  assertEqual(game.getState().legProgressM, 100);
});

test('tour: when the clock runs out she finishes the leg in hand, then the ride ends', async () => {
  const { game } = newGame({ rideMinutes: 1 });
  await game.startLeg();
  game.update({ pedalledM: 150, elapsedMs: 59000 });
  let st = game.getState();
  assertEqual(st.remainingMs, 1000);
  assertEqual(st.timeUp, false);
  game.update({ pedalledM: 200, elapsedMs: 61000 });
  st = game.getState();
  assertEqual(st.timeUp, true);
  assertEqual(st.remainingMs, 0);
  assertEqual(st.phase, 'riding', 'still riding to the question');
  game.update({ pedalledM: 300, elapsedMs: 90000 });
  answer(game, 'FR', true);
  assert(!game.stay(), 'no staying after time is up');
  assert(game.flyOn());
  assertEqual(game.getState().phase, 'finished');
});

test('tour: the clock ends a stay at once', async () => {
  const { game } = newGame({ rideMinutes: 2 });
  await game.startLeg();
  game.update({ pedalledM: 300, elapsedMs: 60000 });
  answer(game, 'FR', false);
  game.stay();
  game.update({ pedalledM: 500, elapsedMs: 119000 });
  assertEqual(game.getState().phase, 'staying');
  game.update({ pedalledM: 520, elapsedMs: 120000 });
  assertEqual(game.getState().phase, 'finished');
});

test('tour: a ride with no limit never runs out, and End ride finishes it', async () => {
  const { game } = newGame();
  await game.startLeg();
  game.update({ pedalledM: 100, elapsedMs: 5 * 3600000 });
  const st = game.getState();
  assertEqual(st.remainingMs, null);
  assertEqual(st.timeUp, false);
  assert(game.finish());
  assertEqual(game.getState().phase, 'finished');
  assert(!game.finish());
});

test('tour: ending the ride while a place is loading leaves it ended', async () => {
  const { game } = newGame();
  const loading = game.startLeg();
  game.finish();
  assertEqual(await loading, null);
  assertEqual(game.getState().phase, 'finished');
});

test('tour: the choices settings are honoured', async () => {
  const { game } = newGame({ config: { CHOICES_START: 4, CHOICES_END: 2, LEG_LENGTH_M: 200 } });
  await game.startLeg();
  assertEqual(game.getState().choices.length, 4);
  game.update({ pedalledM: 100, elapsedMs: 1000 });
  assertEqual(game.getState().choices.length, 3);
  game.update({ pedalledM: 200, elapsedMs: 2000 });
  assertEqual(game.getState().choices.length, 2);
  assertEqual(game.getState().phase, 'question');
});

test('tour: listeners hear every change and never see the answer early', async () => {
  const { game } = newGame();
  const phases = [];
  let leaked = false;
  game.onState((st) => {
    phases.push(st.phase);
    if ((st.phase === 'riding' || st.phase === 'question') && st.answer) leaked = true;
  });
  await game.startLeg();
  game.update({ pedalledM: 300, elapsedMs: 60000 });
  answer(game, 'FR', true);
  game.flyOn();
  assertEqual(phases, ['riding', 'question', 'reveal', 'travelling']);
  assert(!leaked);
});

test('tour: the wrong-answer difficulty setting reaches the choices', async () => {
  const continents = async (difficulty) => {
    const { game } = newGame({ deps: { rules: () => ({ optionDifficulty: difficulty, tries: 1 }) } });
    await game.startLeg();
    return game.getState().choices.filter((c) => c.code !== 'FR').map((c) => c.continent);
  };
  assert((await continents('easy')).every((c) => c !== 'Europe'), 'easy: nothing else from Europe');
  assert((await continents('hard')).every((c) => c === 'Europe'), 'hard: France\'s neighbours');
});

test('tour: bonus points add to the score until the ride is over', async () => {
  const { game } = newGame();
  await game.startLeg();
  game.update({ pedalledM: 100, elapsedMs: 20000 });
  assert(game.addBonus(150));
  assert(!game.addBonus(0));
  assert(!game.addBonus(-5));
  let st = game.getState();
  assertEqual([st.bonusPoints, st.score], [150, 160]);
  game.finish();
  assert(!game.addBonus(150));
  assertEqual(game.getState().score, 160);
});

test('tour: each post gives a clue, and the question keeps them', async () => {
  const { game } = newGame({ deps: { cluesFor: (c) => ({ posts: [`one ${c.code}`, `two ${c.code}`], bonus: `three ${c.code}` }) } });
  await game.startLeg();
  const at = (m) => { game.update({ pedalledM: m, elapsedMs: m }); return game.getState().clues; };
  assertEqual(at(99), []);
  assertEqual(at(100), ['one FR']);
  assertEqual(at(200), ['one FR', 'two FR']);
  assertEqual(at(300), ['one FR', 'two FR']);
  assertEqual(game.getState().phase, 'question');
});

test('tour: a second try is worth half and does not feed the streak', async () => {
  const { game } = newGame({ deps: { rules: () => ({ optionDifficulty: 'normal', tries: 2 }) } });
  await game.startLeg();
  game.update({ pedalledM: 300, elapsedMs: 60000 });
  const wrong = game.getState().choices.find((c) => c.code !== 'FR').code;
  assert(game.submitGuess(wrong));
  let st = game.getState();
  assertEqual([st.phase, st.struck, st.answer, st.pointsNow], ['question', [wrong], null, 50]);
  assert(!game.submitGuess(wrong), 'not the same one again');
  assert(game.submitGuess('FR'));
  st = game.getState();
  assertEqual([st.phase, st.correct, st.lastPoints, st.streak], ['reveal', true, 50, 0]);
  assertEqual([st.results[0].tries, st.results[0].correct], [2, true]);
});

test('tour: two wrong tries is a miss', async () => {
  const { game } = newGame({ deps: { rules: () => ({ optionDifficulty: 'normal', tries: 2 }) } });
  await game.startLeg();
  game.update({ pedalledM: 300, elapsedMs: 60000 });
  for (const c of game.getState().choices.filter((x) => x.code !== 'FR').slice(0, 2)) game.submitGuess(c.code);
  const st = game.getState();
  assertEqual([st.phase, st.correct, st.lastPoints, st.answer.code], ['reveal', false, 0, 'FR']);
});

test('tour: pedalling through the question counts for the ride, not for the next leg', async () => {
  const { game } = newGame();
  await game.startLeg();
  game.update({ pedalledM: 300, elapsedMs: 60000 });
  game.update({ pedalledM: 380, elapsedMs: 75000 });
  assertEqual([game.getState().pedalledM, game.getState().distancePoints], [380, 38]);
  answer(game, 'FR', true);
  game.flyOn();
  await game.startLeg();
  assertEqual(game.getState().legProgressM, 0);
});

test('tour: when a road runs out she carries on in the same country', async () => {
  const asked = [];
  const pano = { id: 'x', lat: 0, lng: 0, links: [] };
  const dropper = { async drop(o) { asked.push(o); return { pano, country: countries.getCountry('FR'), place: asked.length > 1 ? 'Nice' : 'Paris' }; } };
  const { game } = newGame({ deps: { dropper } });
  await game.startLeg();
  game.update({ pedalledM: 120, elapsedMs: 9000 });
  await game.moveOn();
  assertEqual(asked[1], { code: 'FR' });
  assertEqual(game.getState().legProgressM, 120, 'the leg goes on from where it was');
  game.guessNow();
  assertEqual(await game.moveOn(), null, 'not during a question');
  answer(game, 'FR', true);
  assertEqual(game.getState().place, 'Nice');
});

test('tour: a clue earned by pedalling comes on top of the ones along the road, once', async () => {
  const { game } = newGame({ deps: { cluesFor: () => ({ posts: ['one', 'two'], bonus: 'three' }) } });
  await game.startLeg();
  game.update({ pedalledM: 110, elapsedMs: 1000 });
  assert(game.giveClue());
  assert(!game.giveClue(), 'there is only one');
  game.update({ pedalledM: 300, elapsedMs: 3000 });
  assertEqual(game.getState().clues, ['one', 'three', 'two']);
  assert(!game.giveClue(), 'not during a question');
});

test('tour: a golden stop counts double, and there are never two running', async () => {
  const { game } = newGame({ config: { GOLDEN_CHANCE: 1 } });
  const golden = [];
  let points = 0;
  for (const code of ['FR', 'JP', 'BR', 'KE']) {
    await game.startLeg();
    golden.push(game.getState().golden);
    game.update({ pedalledM: game.getState().pedalledM + 300, elapsedMs: 0 });
    points = game.getState().pointsNow;
    answer(game, code, false);
    game.flyOn();
  }
  assertEqual(golden, [null, 'luck', null, 'luck']);
  assertEqual(points, 200);
});

test('tour: the first ride of the day starts golden', async () => {
  const { game } = newGame({ deps: { welcomeGold: true } });
  await game.startLeg();
  assertEqual([game.getState().golden, game.getState().pointsNow], ['welcome', 500]);
});

test('tour: the last country is golden, and she may add another that is not', async () => {
  const { game } = newGame({ rideMinutes: 1 });
  await game.startLeg();
  game.update({ pedalledM: 100, elapsedMs: 59000 });
  assertEqual([game.getState().golden, game.getState().finaleDone], [null, false]);
  game.update({ pedalledM: 300, elapsedMs: 61000 });
  assertEqual([game.getState().golden, game.getState().pointsNow], ['finale', 200]);
  answer(game, 'FR', true);
  assert(game.flyOn({ encore: true }));
  await game.startLeg();
  game.update({ pedalledM: 310, elapsedMs: 62000 });
  assertEqual([game.getState().phase, game.getState().golden, game.getState().finaleDone], ['riding', null, true]);
  game.guessNow();
  answer(game, 'JP', true);
  game.flyOn();
  assertEqual(game.getState().phase, 'finished');
});

test('tour: when the clock ran out during a question, one more country is the golden one', async () => {
  const { game } = newGame({ rideMinutes: 1 });
  await game.startLeg();
  game.update({ pedalledM: 300, elapsedMs: 59000 });
  game.update({ pedalledM: 340, elapsedMs: 61000 });
  answer(game, 'FR', true);
  assertEqual([game.getState().timeUp, game.getState().finaleDone], [true, false]);
  game.flyOn({ encore: true });
  await game.startLeg();
  game.update({ pedalledM: 350, elapsedMs: 62000 });
  assertEqual(game.getState().golden, 'finale');
});

test('tour: a ticket leads to its journey, among neighbours, and keeps the place already found', async () => {
  const region = ['IS', 'NO', 'SE', 'FI', 'DK'];
  for (let i = 0; i < 8; i++) {
    const { game } = newGame({ deps: { rng: mulberry32(i) } });
    await game.startLeg();
    game.guessNow();
    assertEqual((await game.prepareLeg()).id, 'p-JP');
    answer(game, 'FR', true);
    game.flyOn({ ticket: { journey: 'northern-lights', among: ['SE', 'DK'], region } });
    assertEqual((await game.startLeg()).country.code, 'SE');
    assertEqual(game.getState().journey, 'northern-lights');
    game.update({ pedalledM: 300, elapsedMs: 1 });
    const left = game.getState().choices.map((c) => c.code);
    assert(left.length === 3 && left.every((c) => region.includes(c)), `${left}`);
    answer(game, 'SE', true);
    game.flyOn();
    assertEqual((await game.startLeg()).country.code, 'JP');
    assertEqual(game.getState().journey, null);
  }
});
