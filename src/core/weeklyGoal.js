// Weekly ride goal: "3 rides a week" instead of a daily streak, so rest days
// never cost the rider anything. Missing a week ends the streak, but the week
// in progress never does: it is not over yet.
//
// Pure logic. Ride times and "now" arrive as UTC milliseconds; the rider's
// clock is a fixed offset in minutes east of UTC (-new Date().getTimezoneOffset()).
// Calendar arithmetic uses plain numbers, not local-time Date methods, so the
// answer does not depend on the machine running it. A fixed offset means a
// daylight-saving change inside a week shifts that week's edges by an hour;
// that is close enough for counting rides.

const DAY_MS = 86400000;
const WEEK_MS = 7 * DAY_MS;
const EPOCH_WEEKDAY = 4; // 1 January 1970 was a Thursday (0 = Sunday)

/**
 * @typedef {Object} WeekOptions
 * @property {number} [tzOffsetMin]  rider's offset in minutes east of UTC; default 0
 * @property {number} [weekStartsOn] first day of the week, 0 = Sunday ... 6 = Saturday; default 1
 */

/**
 * @typedef {Object} WeekProgress
 * @property {number} rides       rides so far this week
 * @property {number} goal        the goal actually used (at least 1)
 * @property {boolean} met        rides >= goal
 * @property {number} remaining   rides still needed, never negative
 * @property {number} daysLeft    local calendar days left in the week, today included (1-7)
 * @property {number} weekStartMs UTC time of this week's local start
 */

/**
 * @typedef {Object} WeekRecord
 * @property {number} weekStartMs
 * @property {number} rides
 * @property {boolean} met
 */

// Bad settings fall back to defaults rather than throwing: a wrong offset
// should not take the whole home screen down.
const cleanOffset = (min) => (Number.isFinite(min) ? min : 0);
const cleanStartDay = (d) => (Number.isFinite(d) ? ((Math.floor(d) % 7) + 7) % 7 : 1);
// A goal of 0 would make every week a success, so the smallest goal is one ride.
const cleanGoal = (g) => (Number.isFinite(g) ? Math.max(1, Math.floor(g)) : 1);

/**
 * UTC timestamp of the start of the local week containing timeMs.
 * @param {number} timeMs
 * @param {number} [tzOffsetMin]
 * @param {number} [weekStartsOn]
 * @returns {number} NaN if timeMs is not finite
 */
export function weekStartMs(timeMs, tzOffsetMin = 0, weekStartsOn = 1) {
  if (!Number.isFinite(timeMs)) return NaN;
  const shift = cleanOffset(tzOffsetMin) * 60000;
  const day = Math.floor((timeMs + shift) / DAY_MS);
  const weekday = (((day + EPOCH_WEEKDAY) % 7) + 7) % 7;
  const intoWeek = (weekday - cleanStartDay(weekStartsOn) + 7) % 7;
  return (day - intoWeek) * DAY_MS - shift;
}

/**
 * Counts rides per week, keyed by week start. Bad and future timestamps are
 * dropped, and the same timestamp saved twice counts once.
 * @param {number[]} rideTimes
 * @param {number} nowMs
 * @param {number} tz
 * @param {number} startDay
 * @returns {Map<number, number>}
 */
function ridesByWeek(rideTimes, nowMs, tz, startDay) {
  const counts = new Map();
  if (!Array.isArray(rideTimes)) return counts;
  for (const t of new Set(rideTimes)) {
    if (!Number.isFinite(t) || t > nowMs) continue;
    const key = weekStartMs(t, tz, startDay);
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return counts;
}

/** @param {number} nowMs */
function checkNow(nowMs) {
  // "Now" comes from the caller's clock; a bad one is a bug worth hearing about.
  if (!Number.isFinite(nowMs)) throw new RangeError('weeklyGoal: nowMs must be a finite number');
}

/**
 * Progress towards the goal in the current week.
 * @param {number[]} rideTimes
 * @param {number} nowMs
 * @param {number} goal rides per week
 * @param {WeekOptions} [opts]
 * @returns {WeekProgress}
 */
export function weekProgress(rideTimes, nowMs, goal, opts = {}) {
  checkNow(nowMs);
  const tz = cleanOffset(opts.tzOffsetMin);
  const startDay = cleanStartDay(opts.weekStartsOn);
  const g = cleanGoal(goal);
  const start = weekStartMs(nowMs, tz, startDay);
  const rides = ridesByWeek(rideTimes, nowMs, tz, startDay).get(start) || 0;
  const dayIndex = Math.floor((nowMs - start) / DAY_MS);
  return {
    rides,
    goal: g,
    met: rides >= g,
    remaining: Math.max(0, g - rides),
    daysLeft: 7 - dayIndex,
    weekStartMs: start,
  };
}

/**
 * Weeks in a row the goal was met, counting back from now. The current week
 * adds one once it is met and otherwise is skipped; a missed past week ends it.
 * @param {number[]} rideTimes
 * @param {number} nowMs
 * @param {number} goal
 * @param {WeekOptions} [opts]
 * @returns {number}
 */
export function weekStreak(rideTimes, nowMs, goal, opts = {}) {
  checkNow(nowMs);
  const tz = cleanOffset(opts.tzOffsetMin);
  const startDay = cleanStartDay(opts.weekStartsOn);
  const g = cleanGoal(goal);
  const counts = ridesByWeek(rideTimes, nowMs, tz, startDay);
  let week = weekStartMs(nowMs, tz, startDay);
  let streak = (counts.get(week) || 0) >= g ? 1 : 0;
  // Every met week holds at least one ride, so this stops within counts.size steps.
  for (;;) {
    week -= WEEK_MS;
    if ((counts.get(week) || 0) < g) break;
    streak++;
  }
  return streak;
}

/**
 * The last `weeks` weeks, oldest first, the current week last.
 * @param {number[]} rideTimes
 * @param {number} nowMs
 * @param {number} goal
 * @param {number} weeks how many weeks to return; 0 or not a number gives []
 * @param {WeekOptions} [opts]
 * @returns {WeekRecord[]}
 */
export function weekHistory(rideTimes, nowMs, goal, weeks, opts = {}) {
  checkNow(nowMs);
  const n = Number.isFinite(weeks) ? Math.max(0, Math.floor(weeks)) : 0;
  const tz = cleanOffset(opts.tzOffsetMin);
  const startDay = cleanStartDay(opts.weekStartsOn);
  const g = cleanGoal(goal);
  const counts = ridesByWeek(rideTimes, nowMs, tz, startDay);
  const current = weekStartMs(nowMs, tz, startDay);
  const out = [];
  for (let i = n - 1; i >= 0; i--) {
    const start = current - i * WEEK_MS;
    const rides = counts.get(start) || 0;
    out.push({ weekStartMs: start, rides, met: rides >= g });
  }
  return out;
}

/** Whether any of these rides ended on the rider's own calendar day today. */
export function rodeToday(rideTimesMs, nowMs, { tzOffsetMin } = {}) {
  const day = (ms) => Math.floor((ms + cleanOffset(tzOffsetMin) * 60000) / DAY_MS);
  return rideTimesMs.some((t) => day(t) === day(nowMs));
}
