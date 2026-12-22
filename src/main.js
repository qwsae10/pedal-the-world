// Startup: load Google Maps and the country data behind the loading screen, then Home.
import * as config from './config.js';
import { loadGoogleMaps, createGooglePanoProvider } from './maps/googlePano.js';
import { createCountryIndex } from './core/countries.js';
import { createProfileStore, SAVE_KEY } from './core/profiles.js';
import { createRideLogStore } from './core/rideLog.js';
import { createRideSync, keyFromHash } from './core/rideSync.js';
import { createApp, createLoadingScreen } from './ui/app.js';
import { createSound } from './ui/sound.js';
import { createBikeSensor } from './ui/bikeSensor.js';
import { createMusic } from './ui/music.js';
import { createUpdater } from './ui/updater.js';

function makeStore() {
  try {
    const s = window.localStorage;
    const probe = '__bikeapp_probe__';
    s.setItem(probe, '1');
    s.removeItem(probe);
    return s;
  } catch {
    const mem = new Map();
    return { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => { mem.set(k, String(v)); } };
  }
}

async function loadCountries() {
  const res = await fetch('src/data/countries.json');
  if (!res.ok) throw new Error(`Could not load the country data (${res.status}).`);
  return createCountryIndex(await res.json());
}

const toBase64 = (text) => {
  let s = '';
  for (const b of new TextEncoder().encode(text)) s += String.fromCharCode(b);
  return btoa(s);
};

const updater = createUpdater();
const app = createApp(document.getElementById('app'));
const loading = createLoadingScreen(config.APP_NAME);
app.show(loading);

async function boot() {
  loading.showLoading();
  try {
    const [maps, countries] = await Promise.all([loadGoogleMaps(config.GOOGLE_MAPS_API_KEY), loadCountries()]);
    const store = makeStore();
    const profiles = createProfileStore(store);
    const rideLogs = createRideLogStore(store);
    const sync = createRideSync({
      store, fetchFn: (url, options) => fetch(url, options), toBase64, repo: config.LOG_REPO,
      rideLogs, readRecords: () => store.getItem(SAVE_KEY), clock: Date.now,
    });
    // Opening the game once with "#logkey=..." gives this device its key. Take it out of the address at once.
    const key = keyFromHash(location.hash);
    if (key) {
      history.replaceState(null, '', location.pathname + location.search);
      await sync.setKey(key);
    }
    app.ready({
      maps,
      countries,
      provider: createGooglePanoProvider(maps),
      profiles,
      rideLogs,
      sync,
      sound: createSound({ volume: config.SOUND_VOLUME, muted: !profiles.settings().sound }),
      sensor: createBikeSensor({ metresPerCrankRev: profiles.settings().gearM }),
      music: createMusic({ tracks: config.MUSIC_TRACKS, level: profiles.settings().music }),
      updater,
      config,
    });
  } catch (e) {
    loading.showError((e && e.message) || 'Please check the internet connection.', boot);
  }
}
boot();
