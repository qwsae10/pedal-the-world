// Split times: how long each full mile (or kilometre) of the ride took.
//
// Pure logic: the UI feeds running totals of metres pedalled and riding time,
// a few times a second, and gets back the splits each update completed.

/**
 * @typedef {Object} Split
 * @property {number} index  0-based: 0 is the first mile or kilometre
 * @property {number} ms     riding time that split took
 */

/**
 * @typedef {Object} SplitProgress
 * @property {number} index      the split in progress
 * @property {number} distanceM  distance into it so far
 * @property {number} ms         riding time spent on it so far
 */

/**
 * @typedef {Object} SplitTracker
 * @property {(pedalledM: number, elapsedMs: number) => Split[]} update
 * @property {() => Split[]} getSplits
 * @property {() => SplitProgress} current
 * @property {() => Split | null} fastest
 */

export const M_PER_MILE = 1609.344;

/**
 * @param {string} units  'mi' or 'km'
 * @returns {number} metres in one split
 */
export function splitLengthFor(units) {
  return units === 'mi' ? M_PER_MILE : 1000;
}

// A split that took no time can only come from a glitch in the samples, and as
// a best it could never be beaten, so it never counts as fastest.
const countsAsTime = (s) => Number.isFinite(s.ms) && s.ms > 0;

/** The split with the lowest time (the earliest on a tie), or null. */
function fastestOf(splits) {
  let best = null;
  for (const s of splits) {
    if (countsAsTime(s) && (best === null || s.ms < best.ms)) best = s;
  }
  return best ? { index: best.index, ms: best.ms } : null;
}

/**
 * The tracker starts at the start of the ride (0 m, 0 ms), since the totals it
 * is fed count from there. A split length that is not a positive number gives
 * a tracker that follows the totals but never completes a split.
 *
 * @param {Object} opts
 * @param {number} opts.splitLengthM  metres in one split
 * @returns {SplitTracker}
 */
export function createSplitTracker({ splitLengthM }) {
  const length = Number.isFinite(splitLengthM) && splitLengthM > 0 ? splitLengthM : null;
  /** @type {Split[]} */
  const splits = [];
  let lastM = 0;
  let lastMs = 0;
  let splitStartMs = 0;  // riding time when the split in progress began

  function update(pedalledM, elapsedMs) {
    /** @type {Split[]} */
    const done = [];
    if (!Number.isFinite(pedalledM) || !Number.isFinite(elapsedMs)) return done;
    // Totals only go up; anything else is a stale or bad sample.
    if (pedalledM < lastM || elapsedMs < lastMs) return done;

    if (length !== null) {
      // Boundaries from the split count, not a running sum, so they never drift.
      let boundaryM = (splits.length + 1) * length;
      while (pedalledM >= boundaryM) {
        // pedalledM > lastM here, so the division is safe.
        const t = (boundaryM - lastM) / (pedalledM - lastM);
        const atMs = lastMs + t * (elapsedMs - lastMs);
        const split = { index: splits.length, ms: atMs - splitStartMs };
        splits.push(split);
        done.push({ ...split });
        splitStartMs = atMs;
        boundaryM = (splits.length + 1) * length;
      }
    }
    lastM = pedalledM;
    lastMs = elapsedMs;
    return done;
  }

  return {
    update,
    getSplits: () => splits.map((s) => ({ ...s })),
    current: () => ({
      index: splits.length,
      distanceM: length === null ? lastM : lastM - splits.length * length,
      ms: lastMs - splitStartMs,
    }),
    fastest: () => fastestOf(splits),
  };
}

/**
 * Did this ride beat the rider's best split? A tie is not a new best.
 *
 * @param {number | null | undefined} bestMs  previous best split time, if any
 * @param {Split[]} splits  splits from this ride
 * @returns {Split | null} the new best, or null
 */
export function isNewBest(bestMs, splits) {
  const best = fastestOf(splits || []);
  if (best === null) return null;
  const hadBest = Number.isFinite(bestMs) && /** @type {number} */ (bestMs) > 0;
  return !hadBest || best.ms < /** @type {number} */ (bestMs) ? best : null;
}
