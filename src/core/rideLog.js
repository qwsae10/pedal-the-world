// The ride log: what happened during a ride, moment by moment, so the game can
// be improved from real rides. Where records (src/core/rideRecord.js) keep the
// score, this keeps the story: how long she waited for each new country, how
// long a question took, when she slowed down, paused or gave up.
//
// It stays on this device. Pure logic over an injected KeyValueStore. Every ride
// has its own slot and is saved as it goes, so a ride that ends with the app
// being closed is still there, without an "end".

export const LOG_KEY = 'bikeapp.ridelog.v1';
export const RIDES_LOGGED = 30;       // older rides are written over
export const SAMPLE_EVERY_MS = 5000;  // one speed reading kept per this long
export const STUCK_MS = 15000;        // pedalling this long with no new view is worth noting
const SAVE_EVERY_MS = 30000;          // speeds alone are not worth saving more often than this
const EVENTS_MAX = 2000;              // a very long ride must not fill the storage

/**
 * @typedef {Object} RideLog
 * @property {number} n         counts up by one for every ride on this device
 * @property {number} at        when the ride began (clock time)
 * @property {string} rider     profile id, never the name
 * @property {number} minutes   ride length chosen, 0 = no limit
 * @property {'sensor'|'test'} pedals
 * @property {string} version   the game's version
 * @property {Object} settings
 * @property {Array<{t: number, e: string}>} events  t = seconds since the ride began, waiting and pauses included
 * @property {number[]} speeds  m/s, one per SAMPLE_EVERY_MS while she could ride
 */

const round = (v, places = 1) => { const k = 10 ** places; return Math.round(v * k) / k; };
const slotKey = (n) => `${LOG_KEY}.${n % RIDES_LOGGED}`;

/** @param {import('../contracts.js').KeyValueStore} store */
export function createRideLogStore(store) {
  const read = (key) => { try { return JSON.parse(store.getItem(key) || 'null'); } catch (e) { return null; } };
  const write = (key, value) => { try { store.setItem(key, JSON.stringify(value)); return true; } catch (e) { return false; } };
  const nextNumber = () => { const v = read(LOG_KEY); return v && Number.isInteger(v.next) && v.next > 0 ? v.next : 1; };

  return {
    /**
     * Begins logging a ride.
     * @param {{rider: string, minutes: number, pedals: 'sensor'|'test', version: string, settings: Object}} about
     * @param {number} atMs   clock time
     * @param {number} nowMs  the running clock every later call uses
     */
    start(about, atMs, nowMs) {
      const n = nextNumber();
      /** @type {RideLog} */
      const log = { n, at: atMs, ...about, events: [], speeds: [] };
      let savedAt = nowMs;
      let sampledAt = -Infinity;
      let movedAt = nowMs;
      let stuckNoted = false;
      const save = (now) => { savedAt = now; write(slotKey(n), log); };
      write(LOG_KEY, { next: n + 1 });
      save(nowMs);

      return {
        note(event, now, data = {}) {
          if (log.events.length >= EVENTS_MAX && event !== 'end') return;
          log.events.push({ t: round((now - nowMs) / 1000), e: event, ...data });
          save(now);
        },
        /** Call often while she could be riding. moved: a new panorama has just been reached. */
        ride(speedMps, now, moved = false) {
          if (moved || !(speedMps > 0.05)) { movedAt = now; stuckNoted = false; }
          if (!stuckNoted && now - movedAt >= STUCK_MS) { stuckNoted = true; this.note('stuck', now); }
          if (now - sampledAt < SAMPLE_EVERY_MS) return;
          sampledAt = now;
          if (log.speeds.length < 5000) log.speeds.push(round(speedMps));
          if (now - savedAt >= SAVE_EVERY_MS) save(now);
        },
        /** Call when riding starts again after a pause, a question or a flight, so the gap is not taken for being stuck. */
        rolling(now) { movedAt = now; stuckNoted = false; },
      };
    },

    /** @returns {RideLog[]} the rides still kept, oldest first */
    list() {
      const next = nextNumber();
      const out = [];
      for (let n = Math.max(1, next - RIDES_LOGGED); n < next; n++) {
        const log = read(slotKey(n));
        if (log && log.n === n && Array.isArray(log.events) && Array.isArray(log.speeds)) out.push(log);
      }
      return out;
    },
  };
}

const mean = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : null);
const most = (list) => (list.length ? Math.max(...list) : null);

/** The numbers worth comparing between rides. Times in seconds; null where nothing was measured. */
export function summarizeLog(log) {
  const of = (e) => log.events.filter((x) => x.e === e);
  const answers = of('answer');
  const waits = of('road').map((x) => x.wait);
  const thinks = answers.map((x) => x.think);
  const reveals = [...of('fly'), ...of('stay')].map((x) => x.after).filter((v) => typeof v === 'number');
  const end = of('end')[0] || null;
  const rode = log.speeds.filter((v) => v > 0.05);
  const lastT = log.events.length ? (end || log.events[log.events.length - 1]).t : 0;
  return {
    n: log.n,
    seconds: lastT,
    ridingSeconds: log.speeds.length * (SAMPLE_EVERY_MS / 1000),
    countries: of('road').length,
    right: answers.filter((x) => x.right).length,
    answered: answers.length,
    early: of('question').filter((x) => x.early).length,
    stays: of('stay').length,
    tickets: of('fly').filter((x) => x.ticket).length,
    tailwinds: of('tailwind').length,
    pauses: of('pause').length,
    turns: of('turn').length,
    stuck: of('stuck').length,
    failedDrops: of('noroad').length,
    waitMean: mean(waits), waitMost: most(waits),
    thinkMean: mean(thinks), thinkMost: most(thinks),
    revealMean: mean(reveals),
    speedMean: mean(rode),
    stoppedShare: log.speeds.length ? 1 - rode.length / log.speeds.length : null,
    ending: end ? end.how : 'cut off',
    score: end ? end.score : null,
  };
}
