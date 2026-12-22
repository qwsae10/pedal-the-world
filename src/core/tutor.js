// The tutor: keeps the questions at the right level for one rider. It watches
// how she answers and settles where she gets most of them right, picks
// countries she is ready for, and brings back the ones she missed.
// Pure logic; what it learns is saved with her profile (see blankLearning).

const START = 1;
const MAX_SKILL = 3;
/** Saved with each rider. grade runs from 0 (needs it easy) to 3 (a geography champion). */
export const blankLearning = () => ({ grade: START, missed: [], places: [] });

const PLACES_KEPT = 150;     // places not to repeat for a while
const MISSED_KEPT = 12;

// Right first time is worth +0.2 and a miss -0.6, so the level settles where
// about three answers in four are right.
const STEP = { first: 0.2, early: 0.35, second: -0.2, missed: -0.6 };

/**
 * One entry per level. options: how alike the wrong choices are. known: how much
 * countries of each familiarity (1 to 3, src/data/facts.js) are wanted.
 * among: the least familiar country allowed as a wrong choice. tries: guesses per question.
 */
export const LEVELS = [
  { options: 'easy', known: [1, 0.12, 0], among: 2, tries: 2 },
  { options: 'normal', known: [1, 0.7, 0.1], among: 2, tries: 2 },
  { options: 'normal', known: [1, 1, 0.7], among: 3, tries: 2 },
  { options: 'hard', known: [0.7, 1, 1], among: 3, tries: 1 },
];
const FIXED = { easy: 0, medium: 2, hard: 3 };

/** Whatever was saved, made safe. */
export function cleanLearning(saved) {
  const o = saved && typeof saved === 'object' ? saved : {};
  const strings = (v, keep) => (Array.isArray(v) ? [...new Set(v.filter((x) => typeof x === 'string'))].slice(-keep) : []);
  // Until 22 December 2026 this was called skill and everyone started at 0.
  const grade = Number.isFinite(o.grade) ? o.grade : START + (Number.isFinite(o.skill) ? o.skill : 0);
  return {
    grade: Math.min(MAX_SKILL, Math.max(0, grade)),
    missed: strings(o.missed, MISSED_KEPT),
    places: strings(o.places, PLACES_KEPT),
  };
}

/**
 * @param {Object} o
 * @param {ReturnType<typeof blankLearning>} o.learning  from her profile; not changed
 * @param {'auto'|'easy'|'medium'|'hard'} o.questions     her setting
 * @param {Object<string, {known: number}>} o.facts
 * @param {(code: string) => boolean} [o.isStamped]        countries already in her passport
 */
export function createTutor({ learning, questions, facts, isStamped = () => false }) {
  let now = cleanLearning(learning);
  const level = () => (questions in FIXED ? FIXED[questions] : Math.min(MAX_SKILL, Math.floor(now.grade + 1e-9)));
  const knownOf = (code) => (facts[code] ? facts[code].known : 3);

  return {
    level,
    /** The rules for the next question, in the shape src/core/tourGame.js takes. */
    rules() {
      const l = LEVELS[level()];
      return { optionDifficulty: l.options, tries: l.tries, fits: (code) => knownOf(code) <= l.among };
    },
    /** How much a country is wanted next: familiar enough, new to her, or one she missed before. */
    weigh(code) {
      if (now.missed.includes(code)) return 3;
      return LEVELS[level()].known[knownOf(code) - 1] * (isStamped(code) ? 0.5 : 1);
    },
    isStale: (place) => now.places.includes(place),
    wasMissed: (code) => now.missed.includes(code),
    /** @param {{answer: {code: string}, correct: boolean, tries: number, early: boolean}} result */
    learn({ answer, correct, tries, early }) {
      const step = !correct ? STEP.missed : tries > 1 ? STEP.second : early ? STEP.early : STEP.first;
      const others = now.missed.filter((c) => c !== answer.code);
      now = cleanLearning({ ...now, grade: now.grade + step, missed: correct && tries === 1 ? others : [...others, answer.code] });
    },
    visited(place) { now = cleanLearning({ ...now, places: [...now.places.filter((p) => p !== place), place] }); },
    /** What to save with the rider. */
    learning: () => ({ ...now }),
  };
}
