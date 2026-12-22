// Keeps the ride in progress safe. Turning the bike off is a natural way to end
// a ride, so what has been ridden is put aside every few seconds, and a ride
// that never reached its end screen is added to her records next time.
import { recordRide } from './rideRecord.js';

export const KEEP_KEY = 'bikeapp.rideinprogress.v1';

/**
 * @param {Object} o
 * @param {import('../contracts.js').KeyValueStore} o.store
 * @param {ReturnType<import('./profiles.js').createProfileStore>} o.profiles
 * @param {ReturnType<import('./countries.js').createCountryIndex>} o.countries
 */
export function createRideKeeper({ store, profiles, countries }) {
  const clear = () => { try { store.setItem(KEEP_KEY, ''); } catch (e) { /* storage full or blocked */ } };
  const record = (riderId, ride, atMs) => {
    let news = null;
    const profile = profiles.update(riderId, (p) => { const r = recordRide(p, ride, countries, atMs); news = r.news; return r.profile; });
    return { profile, news };
  };

  return {
    /** Put the ride so far aside. @param {import('./rideRecord.js').FinishedRide} ride */
    keep(riderId, ride, atMs) {
      try { store.setItem(KEEP_KEY, JSON.stringify({ riderId, ride, atMs })); } catch (e) { /* storage full or blocked */ }
    },
    /** The ride ended properly: record it. @returns {{profile: object, news: object|null}} */
    finish(riderId, ride, atMs) { clear(); return record(riderId, ride, atMs); },
    /** Records a ride that was cut off, if there is one. Call before a new ride and when the app opens. */
    recover() {
      let kept = null;
      try { kept = JSON.parse(store.getItem(KEEP_KEY) || 'null'); } catch (e) { /* damaged: drop it */ }
      clear();
      if (!kept || !kept.ride || typeof kept.riderId !== 'string') return null;
      return record(kept.riderId, kept.ride, Number(kept.atMs) || 0);
    },
  };
}
