// Passport stamps and badges. Pure: the country index, ride results and the clock
// arrive as arguments, and every shape here is plain JSON so it can be saved as is.

/** @typedef {import('../contracts.js').Country} Country */

/**
 * @typedef {Object} Stamp
 * @property {number|null} firstAt  ms timestamp of the first correct guess; null if lost from bad saved data
 * @property {number} count    how many times this country was guessed right
 */

/** @typedef {Object<string, Stamp>} Passport  keyed by country code */
/** @typedef {Object<string, number>} EarnedBadges  badge id to ms timestamp earned */

/**
 * @typedef {Object} Badge
 * @property {string} id
 * @property {string} name
 * @property {string} text  one plain sentence saying how it is earned
 */

/**
 * @typedef {Object} Progress
 * @property {number} totalDistanceM
 * @property {number} ridesCompleted
 * @property {number} bestStreak
 * @property {Passport} passport
 */

/**
 * The parts of the country index this module needs.
 * @typedef {Object} CountryLookup
 * @property {string[]} playableCodes
 * @property {(code: string) => (Country|null)} getCountry
 */

/**
 * @typedef {Object} SummaryCountry
 * @property {string} code
 * @property {string} name
 * @property {boolean} stamped
 * @property {number} count
 * @property {number|null} firstAt
 */

/**
 * @typedef {Object} ContinentSummary
 * @property {string} continent
 * @property {number} collected
 * @property {number} total
 * @property {SummaryCountry[]} countries
 */

const MILE_M = 1609.344;

function isObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function num(v) {
  return typeof v === 'number' && Number.isFinite(v) ? v : 0;
}

// Locale-aware so accented names sort where a reader expects them.
function byText(a, b) {
  return a.localeCompare(b, 'en');
}

/**
 * Saved data may be old, hand-edited or half-written, so read it defensively:
 * anything that is not a stamp object is dropped, and a stamp always counts at least once.
 * @returns {Passport}
 */
function cleanPassport(passport) {
  /** @type {Passport} */
  const out = {};
  if (!isObject(passport)) return out;
  for (const code of Object.keys(passport)) {
    const s = passport[code];
    if (!isObject(s)) continue;
    const count = Number.isFinite(s.count) && s.count >= 1 ? Math.floor(s.count) : 1;
    const firstAt = Number.isFinite(s.firstAt) ? s.firstAt : null;
    out[code] = { firstAt, count };
  }
  return out;
}

/**
 * Stamps every country answered correctly in a ride.
 * @param {Passport|null|undefined} passport
 * @param {Array<{answer: Country, correct: boolean}>|null|undefined} results  a ride's results
 * @param {number} atMs  when the ride ended; becomes firstAt for new stamps
 * @returns {{passport: Passport, newStamps: Country[]}}
 */
export function addRideToPassport(passport, results, atMs) {
  const next = cleanPassport(passport);
  /** @type {Country[]} */
  const newStamps = [];
  if (!Array.isArray(results)) return { passport: next, newStamps };
  for (const r of results) {
    // Strict true: an unrevealed or broken result must never earn a stamp.
    if (!isObject(r) || r.correct !== true) continue;
    const answer = r.answer;
    if (!isObject(answer) || typeof answer.code !== 'string' || !answer.code) continue;
    const old = next[answer.code];
    if (old) {
      next[answer.code] = { firstAt: old.firstAt, count: old.count + 1 };
    } else {
      next[answer.code] = { firstAt: atMs, count: 1 };
      newStamps.push(answer);
    }
  }
  return { passport: next, newStamps };
}

/**
 * Collection progress over the playable countries, grouped by continent.
 * @param {Passport|null|undefined} passport
 * @param {CountryLookup} countries
 * @returns {{collected: number, total: number, continents: ContinentSummary[]}}
 */
export function passportSummary(passport, countries) {
  const stamps = cleanPassport(passport);
  /** @type {Map<string, ContinentSummary>} */
  const groups = new Map();
  let collected = 0;
  let total = 0;
  for (const code of countries.playableCodes) {
    const c = countries.getCountry(code);
    if (!c) continue;
    const s = stamps[code];
    let g = groups.get(c.continent);
    if (!g) {
      g = { continent: c.continent, collected: 0, total: 0, countries: [] };
      groups.set(c.continent, g);
    }
    g.total++;
    total++;
    if (s) {
      g.collected++;
      collected++;
    }
    g.countries.push({ code, name: c.name, stamped: !!s, count: s ? s.count : 0, firstAt: s ? s.firstAt : null });
  }
  const continents = [...groups.values()].sort((a, b) => byText(a.continent, b.continent));
  for (const g of continents) g.countries.sort((a, b) => byText(a.name, b.name));
  return { collected, total, continents };
}

// Each rule reads the progress and the passport summary. Kept apart from BADGES so the
// exported definitions stay plain data for screens.
const RULES = [
  { id: 'distance-1mi', name: 'First mile', text: 'Ride 1 mile in total.', earned: (p) => p.distanceM >= MILE_M },
  { id: 'distance-10mi', name: '10 miles', text: 'Ride 10 miles in total.', earned: (p) => p.distanceM >= 10 * MILE_M },
  { id: 'distance-marathon', name: 'Marathon', text: 'Ride 26.2 miles in total, the length of a marathon.', earned: (p) => p.distanceM >= 26.2 * MILE_M },
  { id: 'distance-100mi', name: '100 miles', text: 'Ride 100 miles in total.', earned: (p) => p.distanceM >= 100 * MILE_M },
  { id: 'rides-1', name: 'First ride', text: 'Finish your first ride.', earned: (p) => p.rides >= 1 },
  { id: 'rides-10', name: '10 rides', text: 'Finish 10 rides.', earned: (p) => p.rides >= 10 },
  { id: 'rides-50', name: '50 rides', text: 'Finish 50 rides.', earned: (p) => p.rides >= 50 },
  { id: 'streak-3', name: 'Three in a row', text: 'Get 3 answers right in a row.', earned: (p) => p.streak >= 3 },
  { id: 'streak-5', name: 'Five in a row', text: 'Get 5 answers right in a row.', earned: (p) => p.streak >= 5 },
  { id: 'streak-10', name: 'Ten in a row', text: 'Get 10 answers right in a row.', earned: (p) => p.streak >= 10 },
  { id: 'stamps-1', name: 'First stamp', text: 'Guess a country right to get your first stamp.', earned: (p, s) => s.collected >= 1 },
  { id: 'stamps-10', name: '10 stamps', text: 'Collect stamps from 10 countries.', earned: (p, s) => s.collected >= 10 },
  { id: 'stamps-25', name: '25 stamps', text: 'Collect stamps from 25 countries.', earned: (p, s) => s.collected >= 25 },
  { id: 'stamps-half', name: 'Halfway there', text: 'Collect stamps from half of all the countries.', earned: (p, s) => s.total > 0 && s.collected >= Math.ceil(s.total / 2) },
  { id: 'stamps-all', name: 'Full passport', text: 'Collect a stamp from every country.', earned: (p, s) => s.total > 0 && s.collected === s.total },
];

/** The fixed badges, in display order. @type {Badge[]} */
export const BADGES = RULES.map(({ id, name, text }) => ({ id, name, text }));

function continentId(continent) {
  return 'continent-' + continent.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

/**
 * One badge per continent with playable countries, sorted by continent name.
 * Built from the index so adding or removing playable countries needs no edit here.
 * @param {CountryLookup} countries
 * @returns {Badge[]}
 */
export function continentBadges(countries) {
  return passportSummary({}, countries).continents.map((g) => ({
    id: continentId(g.continent),
    name: 'All of ' + g.continent,
    text: 'Stamp every country in ' + g.continent + '.',
  }));
}

/**
 * Ids of every badge, fixed then continent, that this progress qualifies for.
 * @param {Progress|null|undefined} progress  missing numbers count as zero
 * @param {CountryLookup} countries
 * @returns {string[]}
 */
export function earnedBadges(progress, countries) {
  const pr = isObject(progress) ? progress : {};
  const p = { distanceM: num(pr.totalDistanceM), rides: num(pr.ridesCompleted), streak: num(pr.bestStreak) };
  const summary = passportSummary(pr.passport, countries);
  const ids = RULES.filter((r) => r.earned(p, summary)).map((r) => r.id);
  for (const g of summary.continents) {
    if (g.total > 0 && g.collected === g.total) ids.push(continentId(g.continent));
  }
  return ids;
}

/**
 * Records newly earned badges. Badges already held keep their original time and are
 * never taken away, even if the playable list later grows.
 * @param {EarnedBadges|null|undefined} badges
 * @param {Progress|null|undefined} progress
 * @param {CountryLookup} countries
 * @param {number} atMs
 * @returns {{badges: EarnedBadges, newBadges: Badge[]}}
 */
export function addNewBadges(badges, progress, countries, atMs) {
  /** @type {EarnedBadges} */
  const next = {};
  if (isObject(badges)) {
    for (const id of Object.keys(badges)) {
      if (Number.isFinite(badges[id])) next[id] = badges[id];
    }
  }
  const earned = new Set(earnedBadges(progress, countries));
  /** @type {Badge[]} */
  const newBadges = [];
  for (const b of [...BADGES, ...continentBadges(countries)]) {
    if (earned.has(b.id) && !(b.id in next)) {
      next[b.id] = atMs;
      newBadges.push(b);
    }
  }
  return { badges: next, newBadges };
}
