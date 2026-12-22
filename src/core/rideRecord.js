// What a finished ride adds to a rider's profile: totals, bests, passport
// stamps, badges and the ride history. Pure: returns a new profile and a list
// of what is new, for the summary screen to celebrate.
import { addRideToPassport, addNewBadges } from './passport.js';
import { isNewBest } from './splits.js';
import { journeysFinished } from './journeys.js';
import { travellerLevel } from './traveller.js';

/** How often she has guessed each country right, as the journeys want it. */
export const timesRight = (passport) => (code) => (passport[code] ? passport[code].count : 0);

/** Rides shorter than this are not kept: starting and stopping at once is not a ride. */
export const MIN_RIDE_M = 100;

/**
 * @typedef {Object} FinishedRide
 * @property {number} minutes     ride length chosen, 0 = no limit
 * @property {number} score
 * @property {number} distanceM   metres really pedalled
 * @property {number} elapsedMs   time spent riding
 * @property {number} bestStreak
 * @property {import('../contracts.js').LegResult[]} results
 * @property {Array<{index: number, ms: number}>} splits   completed miles or kilometres
 * @property {'mi'|'km'} splitUnit
 * @property {import('./profiles.js').Profile['learning']} [learning]  what the tutor learned
 */

/**
 * @typedef {Object} RideNews
 * @property {boolean} isNewHighScore        for this ride length
 * @property {number} previousHighScore
 * @property {import('../contracts.js').Country[]} newStamps
 * @property {Array<{id: string, name: string, text: string}>} newBadges
 * @property {{index: number, ms: number}|null} bestSplit   her fastest mile or kilometre ever, if this ride set it
 * @property {boolean} isBestStreak
 * @property {Array<{id: string, icon: string, name: string}>} journeys   journeys this ride finished
 * @property {{before: number, after: number, isNewLevel: boolean}} points   every point she has scored, up to this ride and with it
 */

/**
 * @param {import('./profiles.js').Profile} profile  not changed
 * @param {FinishedRide} ride
 * @param {ReturnType<import('./countries.js').createCountryIndex>} countries
 * @param {number} atMs  when the ride ended
 * @returns {{profile: import('./profiles.js').Profile, news: RideNews|null}}  news is null when the ride was too short to keep
 */
export function recordRide(profile, ride, countries, atMs) {
  if (!(ride.distanceM >= MIN_RIDE_M)) return { profile, news: null };
  const p = JSON.parse(JSON.stringify(profile));
  const results = Array.isArray(ride.results) ? ride.results : [];
  const splits = Array.isArray(ride.splits) ? ride.splits : [];
  const unit = ride.splitUnit === 'km' ? 'km' : 'mi';

  p.stats.totalDistanceM += ride.distanceM;
  p.stats.totalTimeMs += ride.elapsedMs;
  p.stats.totalPoints += ride.score;
  p.stats.ridesCompleted += 1;
  p.stats.countriesVisited = [...new Set([...p.stats.countriesVisited, ...results.map((r) => r.answer.code)])];

  const lengthKey = String(ride.minutes || 0);
  const previousHighScore = p.bests.highScores[lengthKey] || 0;
  const isNewHighScore = ride.score > previousHighScore;
  if (isNewHighScore) p.bests.highScores[lengthKey] = ride.score;

  const isBestStreak = ride.bestStreak > p.bests.bestStreak;
  if (isBestStreak) p.bests.bestStreak = ride.bestStreak;

  const bestSplit = isNewBest(p.bests.fastestSplitMs[unit], splits);
  if (bestSplit) p.bests.fastestSplitMs[unit] = bestSplit.ms;

  const stamped = addRideToPassport(p.passport, results, atMs);
  p.passport = stamped.passport;

  const badged = addNewBadges(p.badges, {
    totalDistanceM: p.stats.totalDistanceM,
    ridesCompleted: p.stats.ridesCompleted,
    bestStreak: p.bests.bestStreak,
    passport: p.passport,
  }, countries, atMs);
  p.badges = badged.badges;

  if (ride.learning) p.learning = ride.learning;

  p.rides.push({
    at: atMs,
    minutes: ride.minutes || 0,
    score: ride.score,
    distanceM: ride.distanceM,
    elapsedMs: ride.elapsedMs,
    right: results.filter((r) => r.correct).length,
    total: results.length,
    bestStreak: ride.bestStreak,
    splitsMs: splits.map((s) => s.ms),
    splitUnit: unit,
  });

  return {
    profile: p,
    news: {
      isNewHighScore, previousHighScore, newStamps: stamped.newStamps, newBadges: badged.newBadges, bestSplit, isBestStreak,
      journeys: journeysFinished(timesRight(profile.passport), timesRight(p.passport)),
      points: {
        before: profile.stats.totalPoints, after: p.stats.totalPoints,
        isNewLevel: travellerLevel(p.stats.totalPoints).number > travellerLevel(profile.stats.totalPoints).number,
      },
    },
  };
}

/** The rider's best score over every ride length. */
export function topScore(profile) {
  return Math.max(0, ...Object.values(profile.bests.highScores));
}
