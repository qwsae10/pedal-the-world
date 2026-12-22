// Finds a Street View start in a random playable country: usually in a town or
// near a sight, now and then anywhere at all.
import * as defaultConfig from '../config.js';

/** @typedef {import('../contracts.js').Drop} Drop */

/**
 * @param {Object} deps
 * @param {import('../contracts.js').PanoProvider} deps.provider
 * @param {ReturnType<import('./countries.js').createCountryIndex>} deps.countries
 * @param {() => number} deps.rng
 * @param {Object<string, {towns: number[][], sights: number[][]}>} [deps.places]  [lat, lng] lists by country; without it every start is anywhere
 * @param {Object} [deps.config] needs DROP_SEARCH_RADIUS_M, DROP_MAX_ATTEMPTS (defaults from config.js)
 */
export function createDropper({ provider, countries, rng, places = {}, config = defaultConfig }) {
  const radius = config.DROP_SEARCH_RADIUS_M ?? defaultConfig.DROP_SEARCH_RADIUS_M;
  const maxAttempts = config.DROP_MAX_ATTEMPTS ?? defaultConfig.DROP_MAX_ATTEMPTS;
  const POINTS_PER_COUNTRY = 3;
  const setting = (key) => config[key] ?? defaultConfig[key];
  const anyOf = (list) => list[Math.floor(rng() * list.length)];

  /** Where to look, and how far around it. */
  function pickSpot(code) {
    const { towns = [], sights = [] } = places[code] || {};
    if (towns.length || sights.length) {
      const roll = rng();
      if (sights.length && roll < setting('DROP_SIGHT_CHANCE')) {
        const [lat, lng] = anyOf(sights);
        return { point: { lat, lng }, radiusM: setting('DROP_SIGHT_RADIUS_M'), known: 'sight' };
      }
      if (towns.length && roll < setting('DROP_SIGHT_CHANCE') + setting('DROP_TOWN_CHANCE')) {
        const [lat, lng] = anyOf(towns);
        const away = Math.sqrt(rng()) * setting('DROP_TOWN_SPREAD_M');
        const angle = rng() * 2 * Math.PI;
        const dLat = (away * Math.cos(angle)) / 111320;
        const dLng = (away * Math.sin(angle)) / (111320 * Math.cos((lat * Math.PI) / 180));
        return { point: { lat: lat + dLat, lng: lng + dLng }, radiusM: setting('DROP_TOWN_RADIUS_M'), known: 'town' };
      }
    }
    return { point: countries.randomPointIn(code, rng), radiusM: radius };
  }

  return {
    /** @returns {Promise<Drop>} */
    async drop({ excludeCodes = [] } = {}) {
      const excluded = new Set(excludeCodes);
      const candidates = countries.playableCodes.filter((c) => !excluded.has(c));
      if (candidates.length === 0) throw new Error('No playable countries left to drop into');
      let attempts = 0;
      while (attempts < maxAttempts) {
        const code = candidates[Math.floor(rng() * candidates.length)];
        for (let i = 0; i < POINTS_PER_COUNTRY && attempts < maxAttempts; i++) {
          const { point, radiusM, known } = pickSpot(code);
          attempts++;
          const pano = await provider.findNear(point, radiusM);
          if (!pano || !pano.links || pano.links.length === 0) continue;
          // The country outlines are rough, so an old harbour can count as sea and a border
          // village as the neighbour. A sight's country is known; a town's is trusted over the sea.
          const drawn = countries.countryAt(pano);
          const country = known === 'sight' || (known === 'town' && !drawn) ? countries.getCountry(code) : drawn;
          if (country && countries.isPlayable(country.code) && !excluded.has(country.code)) {
            return { pano, country };
          }
        }
      }
      throw new Error(`Could not find Street View coverage after ${maxAttempts} attempts`);
    },
  };
}
