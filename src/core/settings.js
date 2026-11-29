// Every setting a rider can change, as data: the settings screen draws itself
// from this list and the profile store checks saved values against it. There is
// no typing in this app, so each setting is a short list of choices.
import * as config from '../config.js';

const M_PER_MILE = 1609.344;
const MPS_PER_MPH = 0.44704;
const MPS_PER_KMH = 1 / 3.6;

const onOff = [{ value: true, label: 'On' }, { value: false, label: 'Off' }];
const plain = (values, label = String) => values.map((value) => ({ value, label: label(value) }));

/** A short distance in the rider's units: "0.2 mi" or "300 m". */
function distanceLabel(m, units) {
  if (units === 'mi') return `${+(m / M_PER_MILE).toFixed(1)} mi`;
  return m >= 1000 ? `${+(m / 1000).toFixed(1)} km` : `${Math.round(m / 10) * 10} m`;
}
function speedLabel(mps, units) {
  return units === 'mi' ? `${Math.round(mps / MPS_PER_MPH)} mph` : `${Math.round(mps / MPS_PER_KMH)} km/h`;
}

/**
 * @typedef {Object} SettingDef
 * @property {string} key
 * @property {'General'|'Difficulty'|'Goals'} group
 * @property {string} label
 * @property {string} [text]       one line of help
 * @property {*} default
 * @property {(units: string) => Array<{value: *, label: string}>} options
 * @property {boolean} [advanced]  tucked away under "More settings": most riders never need it
 * @property {boolean} [soon]      saved and checked, but not shown yet: the feature is not on screen
 */

/** @type {SettingDef[]} */
export const SETTINGS = [
  {
    key: 'units', group: 'General', label: 'Distances in', default: config.UNITS,
    options: () => [{ value: 'mi', label: 'Miles' }, { value: 'km', label: 'Kilometres' }],
  },
  {
    key: 'rideStyle', advanced: true, group: 'General', label: 'Ride style', default: config.DEFAULT_RIDE_STYLE,
    text: 'How the picture moves along the road.',
    options: () => config.RIDE_STYLES.map((s) => ({ value: s.id, label: s.name })),
  },
  {
    key: 'travelMultiplier', advanced: true, group: 'General', label: 'Scenery speed', default: config.DEFAULT_TRAVEL_MULTIPLIER,
    text: 'How much faster the road goes by than she pedals. It does not change the score.',
    options: () => plain(config.TRAVEL_MULTIPLIERS, (v) => `×${v}`),
  },
  { key: 'sound', group: 'General', label: 'Sound effects', default: true, options: () => onOff },
  {
    key: 'music', group: 'General', label: 'Music', default: 0.5, soon: config.MUSIC_TRACKS.length === 0,
    options: () => [{ value: 0, label: 'Off' }, { value: 0.25, label: 'Quiet' }, { value: 0.5, label: 'Medium' }, { value: 0.8, label: 'Loud' }],
  },

  {
    key: 'rideMinutes', group: 'Difficulty', label: 'Usual ride length', default: config.DEFAULT_RIDE_LENGTH_MIN,
    text: 'The length highlighted on the home screen.',
    options: () => plain(config.RIDE_LENGTHS_MIN, (v) => (v > 0 ? `${v} min` : 'No limit')),
  },
  {
    key: 'legLengthM', advanced: true, group: 'Difficulty', label: 'Distance to each question', default: config.LEG_LENGTH_M,
    text: 'Shorter means more questions and less pedalling for each.',
    options: (units) => plain([160, 320, 480, 800], (v) => distanceLabel(v, units)),
  },
  {
    key: 'choicesStart', advanced: true, group: 'Difficulty', label: 'Choices at the start', default: config.CHOICES_START,
    text: 'More choices are worth more points to anyone who answers early.',
    options: () => plain([3, 4, 5, 6]),
  },
  {
    key: 'choicesEnd', advanced: true, group: 'Difficulty', label: 'Choices at the flag', default: config.CHOICES_END,
    text: 'How many are left when she reaches the question.',
    options: () => plain([2, 3, 4]),
  },
  {
    key: 'optionDifficulty', advanced: true, group: 'Difficulty', label: 'Wrong answers are', default: 'normal',
    options: () => [
      { value: 'easy', label: 'Far apart' }, { value: 'normal', label: 'Mixed' }, { value: 'hard', label: 'Neighbours' },
    ],
  },
  {
    key: 'sprints', advanced: true, group: 'Difficulty', label: 'Sprint zones', default: false,
    text: 'Now and then, a short burst for bonus points.',
    options: () => onOff,
  },
  {
    key: 'sprintTargetMps', advanced: true, group: 'Difficulty', label: 'Sprint target', default: 12 * MPS_PER_MPH,
    text: 'The speed to hold during a sprint.',
    options: (units) => (units === 'mi'
      ? plain([8, 10, 12, 14, 16, 18, 20].map((v) => v * MPS_PER_MPH), (v) => speedLabel(v, 'mi'))
      : plain([12, 16, 20, 24, 28, 32].map((v) => v * MPS_PER_KMH), (v) => speedLabel(v, 'km'))),
  },

  {
    key: 'gearM', advanced: true, group: 'Difficulty', label: 'One pedal turn moves you', default: 5.5,
    text: 'For bikes that only count pedal turns. Bigger means more speed for the same pedalling.',
    options: (units) => plain([3.5, 4.5, 5.5, 6.5, 8], (v) => `${speedLabel(v, units)} at 60 turns a minute`),
  },

  {
    key: 'weeklyGoal', group: 'Goals', label: 'Rides a week', default: 3,
    options: () => plain([2, 3, 4, 5, 7]),
  },
];

const byKey = new Map(SETTINGS.map((d) => [d.key, d]));

/** A fresh set of settings, all at their defaults. */
export function defaultSettings() {
  const out = {};
  for (const d of SETTINGS) out[d.key] = d.default;
  return out;
}

/** True if `value` is something this setting can be. Numbers match within a hair, so 5.36448 survives a save. */
export function isValidSetting(key, value, units = 'mi') {
  const def = byKey.get(key);
  if (!def) return false;
  const fits = (list) => list.some((o) => (typeof o.value === 'number' && typeof value === 'number'
    ? Math.abs(o.value - value) < 1e-6 : o.value === value));
  // Speeds are offered in whole mph or km/h, so a value saved under either unit is fine.
  return fits(def.options(units)) || fits(def.options(units === 'mi' ? 'km' : 'mi'));
}

/** Saved settings made safe: unknown keys dropped, bad or missing values replaced by defaults. */
export function cleanSettings(saved) {
  const out = defaultSettings();
  if (!saved || typeof saved !== 'object') return out;
  const units = isValidSetting('units', saved.units) ? saved.units : out.units;
  for (const d of SETTINGS) {
    if (isValidSetting(d.key, saved[d.key], units)) out[d.key] = saved[d.key];
  }
  // A question cannot start with fewer choices than it ends with.
  if (out.choicesStart < out.choicesEnd) out.choicesStart = out.choicesEnd;
  return out;
}

/** The settings that are game rules, in the shape src/core/tourGame.js takes as config. */
export function tourConfig(settings) {
  return {
    LEG_LENGTH_M: settings.legLengthM,
    CHOICES_START: Math.max(settings.choicesStart, settings.choicesEnd),
    CHOICES_END: settings.choicesEnd,
    OPTION_DIFFICULTY: settings.optionDifficulty,
  };
}
