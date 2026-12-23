import { test, assert, assertEqual } from './harness.js';
import { weekStartMs, weekProgress, weekStreak, weekHistory, rodeToday } from '../src/core/weeklyGoal.js';

// Date.UTC is machine-independent, so it is safe for building fixtures.
const H = 3600000;
const D = 24 * H;
const W = 7 * D;
const MON = Date.UTC(2024, 0, 1); // Monday 1 January 2024, 00:00 UTC
const TOKYO = 540;   // UTC+9
const NEW_YORK = -300; // UTC-5

test('weekly: week starts on Monday 00:00 by default, in UTC', () => {
  assertEqual(weekStartMs(MON + 2 * D + 12 * H), MON, 'Wednesday noon');
  assertEqual(weekStartMs(MON), MON, 'Monday midnight is the start');
  assertEqual(weekStartMs(MON + W - 1), MON, 'Sunday 23:59:59.999 is the same week');
  assertEqual(weekStartMs(MON + W), MON + W, 'next Monday starts a new week');
});

test('weekly: the first day of the week is an option', () => {
  const wed = MON + 2 * D + 12 * H;
  assertEqual(weekStartMs(wed, 0, 0), MON - D, 'Sunday start');
  assertEqual(weekStartMs(wed, 0, 6), MON - 2 * D, 'Saturday start');
  assertEqual(weekStartMs(wed, 0, 3), MON + 2 * D, 'Wednesday start, on a Wednesday');
  assertEqual(weekStartMs(wed, 0, 8), MON, 'out of range wraps: 8 is Monday');
  assertEqual(weekStartMs(wed, 0, NaN), MON, 'not a number falls back to Monday');
});

test('weekly: east of UTC, a ride either side of local midnight on the boundary', () => {
  // Tokyo's Monday 8 Jan 00:00 is Sunday 7 Jan 15:00 UTC.
  const boundary = MON + W - 9 * H;
  assertEqual(weekStartMs(boundary - 60000, TOKYO), MON - 9 * H, '23:59 Sunday is last week');
  assertEqual(weekStartMs(boundary, TOKYO), boundary, '00:00 Monday starts the week');
  assertEqual(weekStartMs(boundary + 60000, TOKYO), boundary, '00:01 Monday is this week');
});

test('weekly: west of UTC, a ride either side of local midnight on the boundary', () => {
  // New York's Monday 8 Jan 00:00 is Monday 8 Jan 05:00 UTC.
  const boundary = MON + W + 5 * H;
  assertEqual(weekStartMs(boundary - 60000, NEW_YORK), MON + 5 * H, '23:59 Sunday is last week');
  assertEqual(weekStartMs(boundary + 60000, NEW_YORK), boundary, '00:01 Monday is this week');
  assertEqual(weekStartMs(MON + W + 4 * H, 0), MON + W, 'the same instant is already next week in UTC');
});

test('weekly: works before 1970 and rejects non-finite times', () => {
  assertEqual(weekStartMs(0), Date.UTC(1969, 11, 29), 'the epoch fell in the week of Monday 29 Dec 1969');
  assertEqual(weekStartMs(Date.UTC(1969, 6, 20, 20, 17)), Date.UTC(1969, 6, 14), 'a Sunday in July 1969');
  assert(Number.isNaN(weekStartMs(NaN)), 'NaN in, NaN out');
  assert(Number.isNaN(weekStartMs(Infinity)), 'Infinity in, NaN out');
});

test('weekly: progress counts this week only and the days left', () => {
  const rides = [MON - D, MON + 2 * H, MON + D + 9 * H]; // last Sunday, Monday, Tuesday
  const now = MON + 2 * D + 18 * H; // Wednesday evening
  assertEqual(weekProgress(rides, now, 3),
    { rides: 2, goal: 3, met: false, remaining: 1, daysLeft: 5, weekStartMs: MON });
  const done = weekProgress([...rides, now - H, now - 2 * H], now, 3);
  assertEqual([done.rides, done.met, done.remaining], [4, true, 0], 'beyond the goal, nothing remaining');
});

test('weekly: days left runs from 7 on the first day to 1 on the last, in local time', () => {
  const nyMonday = MON + 5 * H; // 00:00 Monday in New York
  assertEqual(weekProgress([], nyMonday, 3, { tzOffsetMin: NEW_YORK }).daysLeft, 7, 'Monday 00:00');
  assertEqual(weekProgress([], nyMonday - 1, 3, { tzOffsetMin: NEW_YORK }).daysLeft, 1, 'Sunday 23:59');
  assertEqual(weekProgress([], nyMonday - 1, 3).daysLeft, 7, 'that instant is already Monday in UTC');
  assertEqual(weekProgress([], MON + 3 * D, 3, { weekStartsOn: 0 }).daysLeft, 3, 'Thursday with Sunday weeks');
});

test('weekly: a ride just before local midnight belongs to last week', () => {
  const boundary = MON + W - 9 * H; // Monday 00:00 in Tokyo
  const opts = { tzOffsetMin: TOKYO };
  const now = boundary + 6 * H; // Monday 06:00 in Tokyo, still Sunday in UTC
  assertEqual(weekProgress([boundary - 60000], now, 1, opts).rides, 0, '23:59 Sunday');
  assertEqual(weekProgress([boundary + 60000], now, 1, opts).rides, 1, '00:01 Monday');
  assertEqual(weekProgress([boundary - 60000], now, 1).rides, 1, 'both are Sunday in UTC');
});

test('weekly: duplicates, future rides and bad timestamps are ignored', () => {
  const now = MON + 3 * D;
  const rides = [MON + H, MON + H, MON + H, now + 1, now + W, NaN, Infinity, null, '12', undefined];
  assertEqual(weekProgress(rides, now, 3).rides, 1, 'one real ride');
  assertEqual(weekProgress([now], now, 1).rides, 1, 'a ride at exactly now counts');
  assertEqual(weekProgress(undefined, now, 3).rides, 0, 'no history at all');
  assertEqual(weekProgress([], now, 3).remaining, 3, 'empty history');
});

test('weekly: a goal of 0 or not a number becomes one ride; fractions round down', () => {
  const now = MON + 3 * D;
  for (const bad of [0, -2, NaN, undefined, '3', Infinity]) {
    const p = weekProgress([], now, bad);
    assertEqual([p.goal, p.met, p.remaining], [1, false, 1], `goal ${String(bad)}`);
  }
  assertEqual(weekProgress([], now, 2.7).goal, 2, 'fraction');
});

test('weekly: streak counts met weeks back from now; an unfinished week does not break it', () => {
  const now = MON + 3 * W + 2 * D; // Wednesday of the fourth week
  const twoIn = (week) => [MON + week * W + H, MON + week * W + D];
  const past = [...twoIn(1), ...twoIn(2)]; // weeks 1 and 2 met, week 0 missed
  assertEqual(weekStreak(past, now, 2), 2, 'this week not met yet: neither counts nor breaks');
  assertEqual(weekStreak([...past, ...twoIn(3)], now, 2), 3, 'this week met: it counts');
  assertEqual(weekStreak([...past, ...twoIn(0)], now, 2), 3, 'week 0 met too');
  assertEqual(weekStreak(twoIn(1), now, 2), 0, 'last week missed: the streak is over');
  assertEqual(weekStreak(past, now, 3), 0, 'a higher goal misses every week');
});

test('weekly: streak is zero with no rides, and follows the timezone', () => {
  const now = MON + W + 12 * H; // Monday noon, UTC
  assertEqual(weekStreak([], now, 3), 0);
  assertEqual(weekStreak([MON + 6 * D + 20 * H], now, 1), 1, 'Sunday 20:00 UTC is last week');
  // In Tokyo that ride is Monday 05:00, so it fills this week instead.
  assertEqual(weekStreak([MON + 6 * D + 20 * H], now, 1, { tzOffsetMin: TOKYO }), 1, 'this week met');
  assertEqual(weekStreak([MON + 6 * D + 20 * H], MON + W + 12 * H, 2, { tzOffsetMin: TOKYO }), 0);
});

test('weekly: history lists the last weeks oldest first', () => {
  const now = MON + 2 * W + D;
  const rides = [MON + H, MON + 2 * H, MON + W + H, now - H];
  assertEqual(weekHistory(rides, now, 2, 4), [
    { weekStartMs: MON - W, rides: 0, met: false },
    { weekStartMs: MON, rides: 2, met: true },
    { weekStartMs: MON + W, rides: 1, met: false },
    { weekStartMs: MON + 2 * W, rides: 1, met: false },
  ]);
  assertEqual(weekHistory(rides, now, 2, 0), [], 'zero weeks');
  assertEqual(weekHistory(rides, now, 2, NaN), [], 'not a number');
  assertEqual(weekHistory(rides, now, 2, 1.9).length, 1, 'fraction rounds down');
});

test('weekly: a bad "now" throws, bad options fall back to defaults', () => {
  for (const fn of [
    () => weekProgress([], NaN, 3),
    () => weekStreak([], undefined, 3),
    () => weekHistory([], Infinity, 3, 4),
  ]) {
    let threw = false;
    try { fn(); } catch (e) { threw = e instanceof RangeError; }
    assert(threw, 'RangeError for a non-finite now');
  }
  const p = weekProgress([MON + H], MON + D, 1, { tzOffsetMin: NaN, weekStartsOn: 'x' });
  assertEqual([p.weekStartMs, p.rides], [MON, 1], 'UTC, Monday weeks');
  assertEqual(weekProgress([MON + H], MON + D, 1).weekStartMs, MON, 'opts omitted');
});

test('today: goes by the rider\'s own midnight', () => {
  const late = Date.UTC(2026, 11, 22, 23, 30);
  const early = Date.UTC(2026, 11, 23, 0, 30);
  assertEqual([rodeToday([late], early), rodeToday([late], early, { tzOffsetMin: -480 }), rodeToday([], early)], [false, true, false]);
});
