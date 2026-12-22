// World Tour: the game. A ride is a string of legs. Each leg drops the rider in
// a country and ends in a question: which country is this? On the way she
// passes posts: each one gives a clue and takes a wrong choice away, and a right
// answer is worth a little less. A wrong answer usually gets a second try, for
// half the points. After the answer she flies on to a new country or stays a while.
// A timed ride ends when the clock runs out and the leg in hand is answered.
//
// Pure logic: the UI feeds it the distance pedalled and the riding time, and
// drives the ride engine from the phases it reports.
import * as defaults from '../config.js';

/** @typedef {import('../contracts.js').TourState} TourState */
/** @typedef {import('../contracts.js').Country} Country */

/**
 * @param {Object} deps
 * @param {{drop: (o: {excludeCodes?: string[]}) => Promise<import('../contracts.js').Drop>}} deps.dropper
 * @param {ReturnType<import('./countries.js').createCountryIndex>} deps.countries
 * @param {() => number} deps.rng
 * @param {number} [deps.rideMinutes]  length of the ride; 0 or missing = no limit
 * @param {() => {optionDifficulty: string, tries: number, fits?: (code: string) => boolean}} [deps.rules]
 *   how hard the next question is (src/core/tutor.js); asked at the start of every leg
 * @param {(country: Country) => string[]} [deps.cluesFor]  in the order the posts give them
 * @param {object} [deps.config] overrides for the World Tour constants in src/config.js
 * @returns {import('../contracts.js').TourGame}
 */
export function createTourGame({
  dropper, countries, rng, rideMinutes = 0, config = {},
  rules = () => ({ optionDifficulty: 'normal', tries: 1 }), cluesFor = () => [],
}) {
  const cfg = {
    LEG_LENGTH_M: defaults.LEG_LENGTH_M,
    CHOICES_START: defaults.CHOICES_START,
    CHOICES_END: defaults.CHOICES_END,
    POINTS_BASE: defaults.POINTS_BASE,
    POINTS_PER_EXTRA_CHOICE: defaults.POINTS_PER_EXTRA_CHOICE,
    STREAK_MULTIPLIERS: defaults.STREAK_MULTIPLIERS,
    DISTANCE_POINT_M: defaults.DISTANCE_POINT_M,
    ...config,
  };
  const choicesEnd = Math.max(2, Math.floor(cfg.CHOICES_END));
  const choicesStart = Math.max(choicesEnd, Math.floor(cfg.CHOICES_START));
  const rideLengthMs = rideMinutes > 0 ? rideMinutes * 60000 : null;

  const listeners = new Set();
  let used = [];
  let drop = null;             // this leg's place; the answer stays hidden until the reveal
  let options = [];            // every choice this leg started with, in display order
  let dropOrder = [];          // wrong choices in the order they fall away
  let legBaseM = 0;
  let starting = false;
  let next = null;             // the next place, being found or already found
  let legRules = rules();
  let clues = [];              // every clue for this country; the posts passed so far decide how many show
  let struck = [];             // wrong picks for the question in hand

  let phase = 'travelling';
  let legIndex = -1;
  let legProgressM = 0;
  let pedalledM = 0;
  let elapsedMs = 0;
  let answerPoints = 0;
  let bonusPoints = 0;
  let streak = 0;
  let bestStreak = 0;
  let guess = null;
  let lastPoints = 0;
  const results = [];

  const multiplierFor = (n) => {
    for (const [need, mult] of cfg.STREAK_MULTIPLIERS) if (n >= need) return mult;
    return 1;
  };
  const timeUp = () => rideLengthMs !== null && elapsedMs >= rideLengthMs;
  const distancePoints = () => Math.floor(pedalledM / cfg.DISTANCE_POINT_M);

  function choicesLeft() {
    const drops = choicesStart - choicesEnd;
    if (drops <= 0 || !(cfg.LEG_LENGTH_M > 0)) return choicesEnd;
    const fallen = Math.floor((legProgressM / cfg.LEG_LENGTH_M) * drops + 1e-9);
    return Math.max(choicesEnd, choicesStart - fallen);
  }
  const postsPassed = () => choicesStart - choicesLeft();
  function choices() {
    const gone = new Set(dropOrder.slice(0, postsPassed()).map((c) => c.code));
    return options.filter((c) => !gone.has(c.code));
  }
  /** What a right answer would score now, streak included. */
  function pointsNow() {
    const raw = cfg.POINTS_BASE + cfg.POINTS_PER_EXTRA_CHOICE * (choicesLeft() - choicesEnd);
    return Math.round((struck.length ? raw / 2 : raw) * multiplierFor(streak + 1));
  }

  /** Finds the next place once, however many times it is asked for. */
  function findNext() {
    if (!next) {
      // Once nearly every country has been used, start the list again.
      if (used.length >= countries.playableCodes.length - 1) used = used.slice(-1);
      const p = dropper.drop({ excludeCodes: used });
      next = p;
      p.catch(() => { if (next === p) next = null; });   // a failed search is tried again
    }
    return next;
  }

  /** @returns {TourState} */
  function snapshot() {
    const revealed = phase === 'reveal' || phase === 'staying';
    const onLeg = phase === 'riding' || phase === 'question' || revealed;
    return {
      phase,
      legIndex,
      legLengthM: cfg.LEG_LENGTH_M,
      legProgressM,
      choices: onLeg ? choices() : [],
      clues: onLeg ? clues.slice(0, postsPassed()) : [],
      struck: onLeg ? struck.slice() : [],
      place: revealed && drop ? drop.place || '' : '',
      pointsNow: phase === 'riding' || phase === 'question' ? pointsNow() : 0,
      answer: revealed && drop ? drop.country : null,
      guess: revealed ? guess : null,
      correct: revealed && drop && guess ? guess.code === drop.country.code : null,
      lastPoints: revealed ? lastPoints : 0,
      score: answerPoints + distancePoints() + bonusPoints,
      answerPoints,
      bonusPoints,
      distancePoints: distancePoints(),
      streak,
      bestStreak,
      multiplier: multiplierFor(streak + 1),
      pedalledM,
      elapsedMs,
      rideLengthMs,
      remainingMs: rideLengthMs === null ? null : Math.max(0, rideLengthMs - elapsedMs),
      timeUp: timeUp(),
      results: results.slice(),
    };
  }
  const emit = () => { const st = snapshot(); for (const l of [...listeners]) l(st); };

  return {
    getState: snapshot,

    onState(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    /**
     * Looks for the next place ahead of time, while a question or its answer is
     * up. Resolves with its panorama so the picture can load out of sight, or
     * null when there is no next place or none was found (startLeg tries again).
     */
    async prepareLeg() {
      if ((phase !== 'question' && phase !== 'reveal') || timeUp()) return null;
      try { return (await findNext()).pano; } catch (e) { return null; }
    },

    /** Finds the next place. Resolves with the drop, or null if the ride ended meanwhile. */
    async startLeg() {
      if (phase !== 'travelling' || starting) throw new Error('Cannot start a leg now');
      starting = true;
      try {
        const d = await findNext();
        next = null;
        if (phase !== 'travelling') return null;
        drop = d;
        used.push(d.country.code);
        legRules = rules();
        options = countries.pickOptions(d.country, choicesStart, rng, legRules.optionDifficulty, legRules.fits);
        clues = cluesFor(d.country);
        struck = [];
        const wrong = options.filter((c) => c.code !== d.country.code);
        for (let i = wrong.length - 1; i > 0; i--) {
          const j = Math.floor(rng() * (i + 1));
          [wrong[i], wrong[j]] = [wrong[j], wrong[i]];
        }
        dropOrder = wrong;
        legIndex++;
        legBaseM = pedalledM;
        legProgressM = 0;
        guess = null;
        lastPoints = 0;
        phase = 'riding';
        emit();
        return d;
      } finally {
        starting = false;
      }
    },

    /**
     * Feed the ride's running totals: metres really pedalled and time spent
     * pedalling. Both only ever go up, and count during questions too.
     */
    update({ pedalledM: m, elapsedMs: ms }) {
      if (phase === 'finished') return;
      if (m > pedalledM) pedalledM = m;
      if (ms > elapsedMs) elapsedMs = ms;
      if (phase !== 'riding' && phase !== 'staying') return;
      if (phase === 'staying') {
        // Nothing left to answer here, so the ride ends as soon as the clock does.
        if (timeUp()) phase = 'finished';
      } else {
        legProgressM = Math.min(cfg.LEG_LENGTH_M, Math.max(0, pedalledM - legBaseM));
        if (legProgressM >= cfg.LEG_LENGTH_M) phase = 'question';
      }
      emit();
    },

    /** "I know it!": answer before the milestone, with more choices and more points. */
    guessNow() {
      if (phase !== 'riding') return false;
      phase = 'question';
      emit();
      return true;
    },

    submitGuess(code) {
      if (phase !== 'question') return false;
      const board = choices();
      const picked = board.find((c) => c.code === code);
      if (!picked || struck.includes(code)) return false;
      const correct = picked.code === drop.country.code;
      const tries = struck.length + 1;
      if (!correct) {
        streak = 0;
        struck.push(code);
        // Another go, unless only one choice would be left to pick.
        if (tries < legRules.tries && board.length - struck.length > 1) { emit(); return true; }
      }
      lastPoints = correct ? pointsNow() : 0;
      if (correct && tries === 1) streak++;
      if (streak > bestStreak) bestStreak = streak;
      answerPoints += lastPoints;
      guess = picked;
      results.push({ answer: drop.country, guess: picked, correct, points: lastPoints, choices: board.length, legM: legProgressM, tries, place: drop.place || '', at: { lat: drop.pano.lat, lng: drop.pano.lng } });
      phase = 'reveal';
      emit();
      return true;
    },

    /** The road ran out: carry on from another place in the same country. */
    async moveOn() {
      if (phase !== 'riding' && phase !== 'staying') return null;
      const from = drop;
      const d = await dropper.drop({ code: from.country.code });
      if (drop !== from) return null;   // she has answered or flown on meanwhile
      drop = d;
      return d;
    },

    /** Keep riding this road. No more questions here; distance still scores. */
    stay() {
      if (phase !== 'reveal' || timeUp()) return false;
      phase = 'staying';
      emit();
      return true;
    },

    /** On to a new country (call startLeg next), or to the end if the clock has run out. */
    flyOn() {
      if (phase !== 'reveal' && phase !== 'staying') return false;
      phase = timeUp() ? 'finished' : 'travelling';
      drop = null;
      options = [];
      dropOrder = [];
      emit();
      return true;
    },

    /** Extra points from outside the questions (a sprint won). */
    addBonus(points) {
      if (phase === 'finished' || !(points > 0)) return false;
      bonusPoints += Math.round(points);
      emit();
      return true;
    },

    /** End the ride now. */
    finish() {
      if (phase === 'finished') return false;
      phase = 'finished';
      emit();
      return true;
    },
  };
}
