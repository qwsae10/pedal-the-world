// Rider profiles: everything the app remembers, kept per rider in one saved
// document. Pure logic over an injected KeyValueStore (see src/contracts.js).
//
// The document replaces the first version's scattered keys (bikeapp.stats.v1
// and the single-setting keys); what they held becomes the first profile.
import { cleanSettings, isValidSetting } from './settings.js';
import { blankLearning, cleanLearning } from './tutor.js';

export const SAVE_KEY = 'bikeapp.save.v2';
export const MAX_PROFILES = 6;
export const RIDES_KEPT = 50;
/** No typing is needed to make a profile: pick a picture, and the name can stay "Rider 2". */
export const AVATARS = ['🚴', '🦊', '🐼', '🦉', '🐢', '🦋', '🌻', '⭐'];
const NAME_MAX = 16;

/**
 * @typedef {Object} Profile
 * @property {string} id
 * @property {string} name
 * @property {string} avatar
 * @property {number} createdAt
 * @property {boolean} seenHowTo  the how-to-play cards have been shown to this rider
 * @property {Object} settings    see src/core/settings.js
 * @property {{totalDistanceM: number, totalTimeMs: number, totalPoints: number, ridesCompleted: number, countriesVisited: string[]}} stats
 * @property {{highScores: Object<string, number>, bestStreak: number, fastestSplitMs: {mi: number|null, km: number|null}}} bests
 *   highScores is keyed by ride length in minutes ("10", "20", "30", "0" for no limit)
 * @property {Object<string, {firstAt: number, count: number}>} passport  see src/core/passport.js
 * @property {Object<string, number>} badges   badge id -> when it was earned
 * @property {ReturnType<typeof blankLearning>} learning  how hard her questions should be, see src/core/tutor.js
 * @property {RideRecord[]} rides  most recent last, at most RIDES_KEPT
 */

/**
 * @typedef {Object} RideRecord
 * @property {number} at          when the ride ended
 * @property {number} minutes     ride length chosen, 0 = no limit
 * @property {number} score
 * @property {number} distanceM
 * @property {number} elapsedMs
 * @property {number} right       questions answered correctly
 * @property {number} total       questions answered
 * @property {number} bestStreak
 * @property {number[]} splitsMs  time for each full mile or kilometre
 * @property {'mi'|'km'} splitUnit
 */

const num = (v) => (typeof v === 'number' && isFinite(v) && v >= 0 ? v : 0);
const numOrNull = (v) => (typeof v === 'number' && isFinite(v) && v > 0 ? v : null);
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const copy = (v) => JSON.parse(JSON.stringify(v));

function cleanName(name, fallback) {
  const s = typeof name === 'string' ? name.replace(/\s+/g, ' ').trim().slice(0, NAME_MAX).trim() : '';
  return s || fallback;
}

function blankRecords() {
  return {
    stats: { totalDistanceM: 0, totalTimeMs: 0, totalPoints: 0, ridesCompleted: 0, countriesVisited: [] },
    bests: { highScores: {}, bestStreak: 0, fastestSplitMs: { mi: null, km: null } },
    passport: {},
    badges: {},
    learning: blankLearning(),
    rides: [],
  };
}

function cleanRide(r) {
  if (!isObj(r)) return null;
  return {
    at: num(r.at), minutes: num(r.minutes), score: num(r.score), distanceM: num(r.distanceM), elapsedMs: num(r.elapsedMs),
    right: Math.floor(num(r.right)), total: Math.floor(num(r.total)), bestStreak: Math.floor(num(r.bestStreak)),
    splitsMs: Array.isArray(r.splitsMs) ? r.splitsMs.filter((x) => typeof x === 'number' && isFinite(x) && x > 0) : [],
    splitUnit: r.splitUnit === 'km' ? 'km' : 'mi',
  };
}

/** Makes whatever was saved into a well-formed profile, so a damaged save never breaks the app. */
function cleanProfile(p, index) {
  const o = isObj(p) ? p : {};
  const stats = isObj(o.stats) ? o.stats : {};
  const rides = (Array.isArray(o.rides) ? o.rides.map(cleanRide).filter(Boolean) : []).slice(-RIDES_KEPT);
  const bests = isObj(o.bests) ? o.bests : {};
  const fastest = isObj(bests.fastestSplitMs) ? bests.fastestSplitMs : {};
  const highScores = {};
  if (isObj(bests.highScores)) {
    for (const [k, v] of Object.entries(bests.highScores)) if (num(v) > 0) highScores[k] = num(v);
  }
  const passport = {};
  if (isObj(o.passport)) {
    for (const [code, s] of Object.entries(o.passport)) {
      if (/^[A-Z]{2}$/.test(code) && isObj(s) && num(s.count) > 0) passport[code] = { firstAt: num(s.firstAt), count: Math.floor(num(s.count)) };
    }
  }
  const badges = {};
  if (isObj(o.badges)) {
    for (const [id, at] of Object.entries(o.badges)) if (typeof at === 'number' && isFinite(at)) badges[id] = at;
  }
  return {
    id: typeof o.id === 'string' && o.id ? o.id : `p${index + 1}`,
    name: cleanName(o.name, `Rider ${index + 1}`),
    avatar: AVATARS.includes(o.avatar) ? o.avatar : AVATARS[index % AVATARS.length],
    createdAt: num(o.createdAt),
    seenHowTo: o.seenHowTo === true,
    settings: cleanSettings(o.settings),
    stats: {
      totalDistanceM: num(stats.totalDistanceM),
      totalTimeMs: num(stats.totalTimeMs),
      // Kept since 22 December 2026. Before that, the rides she has kept say what she scored.
      totalPoints: typeof stats.totalPoints === 'number' ? num(stats.totalPoints) : rides.reduce((sum, r) => sum + r.score, 0),
      ridesCompleted: Math.floor(num(stats.ridesCompleted)),
      countriesVisited: Array.isArray(stats.countriesVisited)
        ? [...new Set(stats.countriesVisited.filter((c) => typeof c === 'string'))] : [],
    },
    bests: {
      highScores,
      bestStreak: Math.floor(num(bests.bestStreak)),
      fastestSplitMs: { mi: numOrNull(fastest.mi), km: numOrNull(fastest.km) },
    },
    passport,
    badges,
    learning: cleanLearning(o.learning),
    rides,
  };
}

/** @param {import('../contracts.js').KeyValueStore} store */
export function createProfileStore(store) {
  const read = (key) => { try { return store.getItem(key); } catch (e) { return null; } };
  const parse = (raw) => { try { return raw ? JSON.parse(raw) : null; } catch (e) { return null; } };

  /** What the first version saved, as the first profile. Its high score is dropped: it was a different game. */
  function fromFirstVersion() {
    const old = parse(read('bikeapp.stats.v1'));
    const settings = {};
    const style = read('bikeapp.rideStyle.v1');
    if (style) settings.rideStyle = style;
    const mult = parseFloat(read('bikeapp.multiplier.v1'));
    if (isFinite(mult)) settings.travelMultiplier = mult;
    const minutes = parseFloat(read('bikeapp.rideLength.v1'));
    if (isFinite(minutes)) settings.rideMinutes = minutes;
    if (read('bikeapp.muted.v1') === '1') settings.sound = false;
    const stats = isObj(old)
      ? { totalDistanceM: old.totalDistanceM, ridesCompleted: old.ridesCompleted, countriesVisited: old.countriesVisited }
      : {};
    return { nextId: 2, activeId: 'p1', profiles: [cleanProfile({ id: 'p1', settings, stats }, 0)] };
  }

  function load() {
    const saved = parse(read(SAVE_KEY));
    if (!isObj(saved) || !Array.isArray(saved.profiles) || saved.profiles.length === 0) return fromFirstVersion();
    // Junk entries are dropped. A rider whose id is missing or already taken gets
    // a fresh one, so a damaged save never costs anyone their records.
    const raw = saved.profiles.filter(isObj).slice(0, MAX_PROFILES);
    if (raw.length === 0) return fromFirstVersion();
    const taken = new Set(raw.map((r) => r.id).filter((id) => typeof id === 'string' && id));
    const seen = new Set();
    const profiles = raw.map((r, index) => {
      let id = typeof r.id === 'string' && r.id && !seen.has(r.id) ? r.id : '';
      for (let n = 1; !id; n++) if (!taken.has(`p${n}`)) id = `p${n}`;
      taken.add(id);
      seen.add(id);
      return cleanProfile({ ...r, id }, index);
    });
    const highest = profiles.reduce((m, p) => Math.max(m, parseInt(p.id.slice(1), 10) || 0), 0);
    return {
      nextId: Math.max(Math.floor(num(saved.nextId)), highest + 1),
      activeId: seen.has(saved.activeId) ? saved.activeId : profiles[0].id,
      profiles,
    };
  }

  let doc = load();
  function save() {
    try { store.setItem(SAVE_KEY, JSON.stringify({ version: 2, ...doc })); } catch (e) { /* storage full or blocked */ }
  }
  const find = (id) => doc.profiles.find((p) => p.id === id) || null;
  const current = () => find(doc.activeId) || doc.profiles[0];

  return {
    /** Every rider, for the profile picker. */
    list() {
      return doc.profiles.map((p) => ({ id: p.id, name: p.name, avatar: p.avatar, active: p.id === doc.activeId }));
    },
    /** A copy of the rider who is riding now. */
    active() { return copy(current()); },
    canAdd() { return doc.profiles.length < MAX_PROFILES; },

    setActive(id) {
      if (!find(id)) return false;
      doc.activeId = id;
      save();
      return true;
    },

    /** Adds a rider and makes them the active one. Returns a copy, or null when the list is full. */
    add({ name, avatar } = {}, atMs = 0) {
      if (doc.profiles.length >= MAX_PROFILES) return null;
      const index = doc.profiles.length;
      const used = new Set(doc.profiles.map((p) => p.avatar));
      const free = AVATARS.find((a) => !used.has(a)) || AVATARS[index % AVATARS.length];
      const p = cleanProfile({ id: `p${doc.nextId}`, name: cleanName(name, `Rider ${doc.nextId}`), avatar: avatar || free, createdAt: atMs }, index);
      doc.nextId++;
      doc.profiles.push(p);
      doc.activeId = p.id;
      save();
      return copy(p);
    },

    rename(id, name) {
      const p = find(id);
      if (!p) return false;
      p.name = cleanName(name, p.name);
      save();
      return true;
    },

    setAvatar(id, avatar) {
      const p = find(id);
      if (!p || !AVATARS.includes(avatar)) return false;
      p.avatar = avatar;
      save();
      return true;
    },

    /** Removes a rider and their records. The last rider cannot be removed. */
    remove(id) {
      if (doc.profiles.length <= 1 || !find(id)) return false;
      doc.profiles = doc.profiles.filter((p) => p.id !== id);
      if (doc.activeId === id) doc.activeId = doc.profiles[0].id;
      save();
      return true;
    },

    /** The active rider's settings. */
    settings() { return copy(current().settings); },

    /** Changes one setting for the active rider. False if the value is not one the setting allows. */
    setSetting(key, value) {
      const p = current();
      if (!isValidSetting(key, value, p.settings.units)) return false;
      p.settings = cleanSettings({ ...p.settings, [key]: value });
      save();
      return true;
    },

    /**
     * Changes a rider's records. `change` gets a copy of the profile and returns
     * the new one; identity (id) and settings cannot be changed here.
     * @returns {Profile|null} null if there is no such rider any more
     */
    update(id, change) {
      const p = find(id);
      if (!p) return null;
      const next = change(copy(p));
      const index = doc.profiles.indexOf(p);
      const cleaned = cleanProfile({ ...next, id: p.id, settings: p.settings }, index);
      doc.profiles[index] = cleaned;
      save();
      return copy(cleaned);
    },
    updateActive(change) { return this.update(current().id, change); },

    /** Wipes the active rider's records and keeps their name, picture and settings. */
    resetActive() {
      const p = current();
      Object.assign(p, blankRecords());
      save();
      return copy(p);
    },
  };
}
