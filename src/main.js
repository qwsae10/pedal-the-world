// Startup: load Google Maps and the country data behind the loading screen, then Home.
import * as config from './config.js';
import { loadGoogleMaps, createGooglePanoProvider } from './maps/googlePano.js';
import { createCountryIndex } from './core/countries.js';
import { createProfileStore } from './core/profiles.js';
import places from './data/places.js';
import facts from './data/facts.js';
import { createRideLogStore } from './core/rideLog.js';
import { createRideKeeper } from './core/rideKeeper.js';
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
    const keeper = createRideKeeper({ store, profiles, countries });
    keeper.recover();   // a ride that ended with the bike being switched off
    app.ready({
      maps,
      countries,
      places,
      facts,
      provider: createGooglePanoProvider(maps),
      profiles,
      keeper,
      rideLogs: createRideLogStore(store),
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
