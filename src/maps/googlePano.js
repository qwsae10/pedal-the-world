// Google Maps loader and the PanoProvider backed by StreetViewService.
/** @typedef {import('../contracts.js').Pano} Pano */
/** @typedef {import('../contracts.js').PanoProvider} PanoProvider */

let loading = null;

/** Loads the Maps JavaScript API once. Resolves with the `google.maps` namespace. */
export function loadGoogleMaps(apiKey) {
  if (window.google && window.google.maps && window.google.maps.StreetViewService) {
    return Promise.resolve(window.google.maps);
  }
  if (loading) return loading;
  loading = new Promise((resolve, reject) => {
    window.__bikeappMapsReady = () => resolve(window.google.maps);
    const s = document.createElement('script');
    const key = apiKey ? `&key=${encodeURIComponent(apiKey)}` : '';
    s.src = `https://maps.googleapis.com/maps/api/js?v=weekly&loading=async&callback=__bikeappMapsReady${key}`;
    s.async = true;
    s.onerror = () => { loading = null; reject(new Error('Could not load Google Maps. Check the internet connection.')); };
    document.head.appendChild(s);
  });
  return loading;
}

/** @returns {Pano} */
function toPano(data) {
  const loc = data.location;
  return {
    id: loc.pano,
    lat: loc.latLng.lat(),
    lng: loc.latLng.lng(),
    links: (data.links || [])
      .filter((l) => l && l.pano && typeof l.heading === 'number')
      .map((l) => ({ id: l.pano, heading: l.heading })),
  };
}

const ANSWER_WITHIN_MS = 10000;

/**
 * Asks Street View. null = it has nothing there. Rejects if it did not answer,
 * which means the connection is down and asking again later may work.
 */
async function ask(service, request) {
  let timer = 0;
  const late = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Street View did not answer.')), ANSWER_WITHIN_MS); });
  try {
    return toPano((await Promise.race([service.getPanorama(request), late])).data);
  } catch (e) {
    if (e && e.code === 'ZERO_RESULTS') return null;
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * @param {typeof google.maps} maps
 * @returns {PanoProvider}
 */
export function createGooglePanoProvider(maps) {
  const service = new maps.StreetViewService();
  /** @type {Map<string, Pano>} */
  const cache = new Map();
  const remember = (pano) => {
    if (!pano) return null;
    cache.set(pano.id, pano);
    if (cache.size > 300) cache.delete(cache.keys().next().value);
    return pano;
  };

  return {
    async getPano(id) {
      return cache.get(id) || remember(await ask(service, { pano: id }));
    },
    async findNear(point, radiusM) {
      return remember(await ask(service, {
        location: point,
        radius: radiusM,
        // Only Google's own pictures, and only outdoors: visitors' photos have no roads to ride.
        sources: [maps.StreetViewSource.GOOGLE, maps.StreetViewSource.OUTDOOR],
        preference: maps.StreetViewPreference.NEAREST,
      }));
    },
  };
}
