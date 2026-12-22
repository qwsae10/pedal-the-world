// Finds the next place to ride: a town or a famous spot from src/data/places.js,
// each of which has been tried on Street View and has road to ride.
import { DROP_RADIUS_M, DROP_SIGHT_CHANCE, DROP_MAX_ATTEMPTS } from '../config.js';

/** @typedef {import('../contracts.js').Drop} Drop */
/** @typedef {Array<[string, number, number]>} PlaceList  [name, latitude, longitude] */

const TRIES_PER_COUNTRY = 3;

/**
 * @param {Object} deps
 * @param {import('../contracts.js').PanoProvider} deps.provider
 * @param {ReturnType<import('./countries.js').createCountryIndex>} deps.countries
 * @param {Object<string, {sights: PlaceList, towns: PlaceList}>} deps.places  by country code
 * @param {() => number} deps.rng
 * @param {(code: string) => number} [deps.weigh]    how much a country is wanted now; 0 = only if nothing else is left
 * @param {(name: string) => boolean} [deps.isStale]  a place she has ridden lately, passed over while there are others
 */
export function createDropper({ provider, countries, places, rng, weigh = () => 1, isStale = () => false }) {
  const anyOf = (list) => list[Math.floor(rng() * list.length)];

  function pickCountry(codes) {
    const weights = codes.map((c) => Math.max(0, weigh(c)) + 1e-9);
    let r = rng() * weights.reduce((a, b) => a + b, 0);
    return codes.find((_, i) => (r -= weights[i]) < 0) || codes[codes.length - 1];
  }

  function pickPlace(code) {
    const { sights, towns } = places[code];
    const kind = !towns.length || (sights.length && rng() < DROP_SIGHT_CHANCE) ? sights : towns;
    const fresh = kind.filter(([name]) => !isStale(name));
    return anyOf(fresh.length ? fresh : kind);
  }

  return {
    /**
     * @param {{excludeCodes?: string[], among?: string[], code?: string}} [o]
     *   among: only these countries, if any are left. code: somewhere else in this one country
     * @returns {Promise<Drop>}  rejects if nothing was found, or the internet is down
     */
    async drop({ excludeCodes = [], among = null, code = null } = {}) {
      const left = countries.playableCodes.filter((c) => places[c] && !excludeCodes.includes(c));
      const wanted = among ? left.filter((c) => among.includes(c)) : left;
      const codes = code ? [code] : wanted.length ? wanted : left;
      if (!codes.length) throw new Error('No countries left to visit');
      for (let tries = 0; tries < DROP_MAX_ATTEMPTS;) {
        const here = pickCountry(codes);
        for (let i = 0; i < TRIES_PER_COUNTRY; i++, tries++) {
          const [name, lat, lng] = pickPlace(here);
          const pano = await provider.findNear({ lat, lng }, DROP_RADIUS_M);
          if (pano && pano.links.length) return { pano, country: countries.getCountry(here), place: name };
        }
      }
      throw new Error('Could not find a road to ride');
    },
  };
}
