// Journeys: the countries in small sets worth finishing. A stamp counts
// towards its journey; once every country is stamped, the same journey can be
// done again in gold (a country turns gold when it has been guessed right
// GOLD_COUNT times). Pure logic over a rider's passport.
import JOURNEYS from '../data/journeys.js';

export const GOLD_COUNT = 3;
export const JOURNEY_BONUS = 500;

const byCode = new Map(JOURNEYS.flatMap((j) => j.codes.map((c) => [c, j])));
/** The journey a country belongs to. */
export const journeyOf = (code) => byCode.get(code) || null;

/**
 * @typedef {Object} JourneyProgress
 * @property {{id: string, icon: string, name: string, line: string, codes: string[]}} journey
 * @property {boolean} gold    every country is stamped, and she is now turning them gold
 * @property {number} have     countries done, stamped or gold
 * @property {number} total
 * @property {string[]} left   countries still to do
 */

/**
 * @param {(code: string) => number} timesRight  how often she has guessed this country
 * @returns {JourneyProgress}
 */
function progressOf(journey, timesRight) {
  const gold = journey.codes.every((c) => timesRight(c) >= 1);
  const left = journey.codes.filter((c) => timesRight(c) < (gold ? GOLD_COUNT : 1));
  return { journey, gold, have: journey.codes.length - left.length, total: journey.codes.length, left };
}

/** Every journey, in the order of src/data/journeys.js. @returns {JourneyProgress[]} */
export const journeyProgress = (timesRight) => JOURNEYS.map((j) => progressOf(j, timesRight));

/**
 * The journeys to offer her for the next flight: the one nearest to being
 * finished, and one more that suits her.
 * @param {Object} o
 * @param {(code: string) => number} o.timesRight
 * @param {string[]} o.used                      countries already seen on this ride
 * @param {(code: string) => number} o.weigh     how much each country suits her now (src/core/tutor.js)
 * @param {() => number} o.rng
 * @returns {Array<JourneyProgress & {open: string[]}>}  open: the countries a ticket could lead to
 */
export function offerJourneys({ timesRight, used, weigh, rng }) {
  const all = journeyProgress(timesRight)
    .map((p) => {
      const open = p.left.filter((c) => !used.includes(c));
      return { ...p, open, suits: open.length ? Math.max(...open.map(weigh)) : 0, luck: rng() };
    })
    .filter((p) => p.open.length);
  const begun = all.filter((p) => p.have > 0 && p.suits > 0);
  const nearest = begun.sort((a, b) => a.left.length - b.left.length || a.luck - b.luck)[0];
  const others = all.filter((p) => p !== nearest).sort((a, b) => b.suits * b.luck - a.suits * a.luck);
  return [nearest, ...others].filter(Boolean).slice(0, 2).map(({ suits, luck, ...p }) => p);
}

/** Journeys whose last stamp arrived between two passports. */
export function journeysFinished(before, after) {
  const was = journeyProgress(before);
  return journeyProgress(after).filter((p, i) => p.gold && !was[i].gold).map((p) => p.journey);
}
