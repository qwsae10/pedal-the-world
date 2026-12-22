// Ride style lab: the app's ride styles side by side on the same road (real
// engine, real Google panoramas, test pedals), for tuning and for the taste test.
//
//   lab/            open this page
//   lab/?style=leap start in one style (glide, cut, hop, leap, lapse)
//   lab/?test=1     go straight into the taste test (?secs=30 sets its length)
import * as config from '../src/config.js';
import { loadGoogleMaps, createGooglePanoProvider } from '../src/maps/googlePano.js';
import { createRideEngine } from '../src/core/rideEngine.js';
import { createSimulatedSpeedSource } from '../src/core/speed/simulated.js';
import { createSimulatorPanel } from '../src/ui/simulatorPanel.js';
import { createHud } from '../src/ui/hud.js';
import { createRideView } from '../src/ui/rideView.js';
import { createRoadBar } from '../src/ui/roadBar.js';
import { el, button, clear } from '../src/ui/dom.js';

const STYLES = config.RIDE_STYLES;
const LENGTHS = { leap: [40, 60, 100, 150], lapse: [100, 150, 250] };
const PLACES = [
  { name: 'Yellowstone forest road', lat: 44.4268, lng: -110.5885 },
  { name: 'Tuscany country road', lat: 43.0759, lng: 11.6790 },
  { name: 'Stelvio mountain pass', lat: 46.5289, lng: 10.4530 },
  { name: 'Great Ocean Road', lat: -38.6857, lng: 143.3916 },
  { name: 'Kyoto street', lat: 35.0037, lng: 135.7788 },
  { name: 'Somewhere random', random: true },
];
const TEST_STYLES = ['glide', 'leap', 'lapse'];
const VOTES_KEY = 'bikeapp.lab.votes.v1';
const STALE_SPEED_MS = 1500;

const params = new URLSearchParams(location.search);
const testSeconds = Math.max(10, +params.get('secs') || 45);
const styleById = (id) => STYLES.find((s) => s.id === id) || STYLES[0];

// ---- DOM ----
const stageEl = el('div', { class: 'pano' });
const hud = createHud(config.UNITS, { showDistance: true });
const caption = el('div', { class: 'panel caption' });
const stylesEl = el('div', { class: 'styles', role: 'group', 'aria-label': 'Ride style' });
const toolsEl = el('div', { class: 'tools' });
const banner = el('div', { class: 'panel banner', hidden: true, role: 'status' });
const bar = createRoadBar();
bar.root.hidden = true;
const overlayPanel = el('div', { class: 'panel overlay-panel' });
const overlay = el('div', { class: 'overlay overlay-dim', hidden: true }, overlayPanel);
const ui = el('div', { class: 'ride-ui' }, el('div', { class: 'topleft' }, hud.root, caption), stylesEl, toolsEl, banner, bar.root);
const root = el('div', { class: 'screen ride lab' }, stageEl, ui, overlay);
document.getElementById('app').append(root);

function showOverlay(...children) { clear(overlayPanel); overlayPanel.append(...children); overlay.hidden = false; }
const hideOverlay = () => { overlay.hidden = true; };
const busy = (text) => showOverlay(el('p', { class: 'busy-text', role: 'status' }, el('span', { class: 'spinner', 'aria-hidden': 'true' }), text));

// ---- state ----
let maps = null;
let provider = null;
let engine = null;
let speed = null;
let view = null;
let style = styleById(params.get('style') || config.DEFAULT_RIDE_STYLE);
const lengths = { leap: config.LEAP_LENGTH_M, lapse: config.LAPSE_LENGTH_M };
let multiplier = config.DEFAULT_TRAVEL_MULTIPLIER;
let placeIndex = Math.min(PLACES.length - 1, Math.max(0, (+params.get('place') || 1) - 1));
let startPano = null;
let latest = null;
let latestSpeed = 0;
let latestSpeedAt = -Infinity;
let snapNext = true;
let barShown = false;
let test = null;               // {order, index, endsAt, timer}

// ---- view ----
function onProgress(info) {
  const on = !!info;
  if (on !== barShown) { barShown = on; bar.root.hidden = !on; root.classList.toggle('has-roadbar', on); }
  if (on) bar.update(info);
}

function setStyle(id) {
  style = styleById(id);
  if (!view) view = createRideView(maps, stageEl, style.id, { onProgress, onArrive: () => bar.pop() });
  view.setStyle(style.id, lengths[style.id]);
  renderControls();
}

// ---- controls ----
function renderControls() {
  clear(stylesEl);
  for (const s of STYLES) {
    const b = button(s.name, () => setStyle(s.id), { cls: s.id === style.id ? 'is-on' : '' });
    b.setAttribute('aria-pressed', String(s.id === style.id));
    stylesEl.append(b);
  }
  clear(caption);
  caption.append(el('b', {}, style.name), ` — ${style.text}`);

  clear(toolsEl);
  if (LENGTHS[style.id]) {
    toolsEl.append(button(`Every ${lengths[style.id]} m`, () => {
      const list = LENGTHS[style.id];
      lengths[style.id] = list[(list.indexOf(lengths[style.id]) + 1) % list.length];
      setStyle(style.id);
    }, { aria: 'Distance between views. Tap to change.' }));
  }
  toolsEl.append(
    button(`Travel ×${multiplier}`, () => {
      const list = config.TRAVEL_MULTIPLIERS;
      multiplier = list[(list.indexOf(multiplier) + 1) % list.length];
      engine.setMultiplier(multiplier);
      renderControls();
    }),
    button(`📍 ${PLACES[placeIndex].name}`, () => { placeIndex = (placeIndex + 1) % PLACES.length; goToPlace(); }, { aria: 'Change place' }),
    button('↺ Restart', () => restart(), { aria: 'Back to the start of this road' }),
    button('Taste test', () => startTest(), { cls: 'primary' }),
  );
}

// ---- places ----
let dropper = null;
async function randomDrop() {
  if (!dropper) {
    const [{ createCountryIndex }, { createDropper }, { default: places }, res] = await Promise.all([
      import('../src/core/countries.js'), import('../src/core/dropper.js'), import('../src/data/places.js'), fetch('../src/data/countries.json'),
    ]);
    if (!res.ok) throw new Error('Could not load the country data.');
    dropper = createDropper({ provider, countries: createCountryIndex(await res.json()), places, rng: Math.random });
  }
  return (await dropper.drop()).pano;
}

async function goToPlace() {
  const place = PLACES[placeIndex];
  renderControls();
  busy(`Finding ${place.random ? 'a road' : place.name}…`);
  try {
    const pano = place.random ? await randomDrop() : await provider.findNear({ lat: place.lat, lng: place.lng }, 1500);
    if (!pano || !pano.links.length) throw new Error('No road there.');
    startPano = pano;
    restart();
    hideOverlay();
  } catch (e) {
    showOverlay(
      el('h2', {}, "Couldn't find a road"),
      el('p', {}, (e && e.message) || 'Please try again.'),
      el('div', { class: 'btn-row' }, button('Try again', goToPlace, { cls: 'primary' })));
  }
}

function restart() {
  if (!startPano) return;
  snapNext = true;
  engine.begin(startPano);
}

// ---- engine ----
function onEngineState(state) {
  const snap = snapNext;
  snapNext = false;
  latest = state;
  view.show(state, { snap });
  hud.update({ speedMps: state.speedMps, distanceM: state.distanceM, elapsedMs: state.elapsedMs });
}

// ---- taste test: the finalists back to back on the same road, names hidden ----
function loadVotes() {
  try { return JSON.parse(localStorage.getItem(VOTES_KEY)) || {}; } catch { return {}; }
}
function saveVote(id) {
  const v = loadVotes();
  v[id] = (v[id] || 0) + 1;
  try { localStorage.setItem(VOTES_KEY, JSON.stringify(v)); } catch { /* storage blocked */ }
  return v;
}
const votesLine = (v) => TEST_STYLES.map((id) => `${styleById(id).name} ${v[id] || 0}`).join(' · ');
const clock = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

function startTest() {
  const order = [...TEST_STYLES];
  for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
  endTest();
  test = { order, index: -1, endsAt: 0, timer: 0 };
  root.classList.add('is-testing');
  stylesEl.hidden = true; toolsEl.hidden = true; caption.hidden = true; banner.hidden = false;
  hideOverlay();
  nextTestStyle();
  test.timer = setInterval(tickTest, 250);
}
function nextTestStyle() {
  test.index++;
  if (test.index >= test.order.length) { askTest(); return; }
  setStyle(test.order[test.index]);
  restart();
  if (speed.getTargetSpeed() <= 0) speed.setTargetSpeed(config.SIM_DEFAULT_SPEED_MPS);
  test.endsAt = performance.now() + testSeconds * 1000;
  tickTest();
}
function tickTest() {
  if (!test || test.index >= test.order.length) return;
  const left = test.endsAt - performance.now();
  if (left <= 0) { nextTestStyle(); return; }
  banner.textContent = `Style ${'ABC'[test.index]} of ${test.order.length} · ${clock(left)}`;
}
function askTest() {
  clearInterval(test.timer);
  speed.setTargetSpeed(0);
  banner.hidden = true;
  const order = test.order;
  showOverlay(
    el('h2', {}, 'Which felt best?'),
    el('div', { class: 'btn-row' }, ...order.map((id, i) => button(`Style ${'ABC'[i]}`, () => revealTest(order, id), { cls: 'primary' }))),
    el('div', { class: 'btn-row' }, button('Ride them again', startTest), button('Back to the lab', () => { endTest(); hideOverlay(); })),
  );
}
function revealTest(order, picked) {
  const votes = saveVote(picked);
  endTest();
  setStyle(picked);
  showOverlay(
    el('h2', {}, `You picked ${styleById(picked).name}`),
    el('p', {}, order.map((id, i) => `${'ABC'[i]} = ${styleById(id).name}`).join(' · ')),
    el('p', { class: 'votes' }, `Votes so far: ${votesLine(votes)}`),
    el('div', { class: 'btn-row' },
      button('Keep riding', () => { hideOverlay(); restart(); speed.setTargetSpeed(config.SIM_DEFAULT_SPEED_MPS); }, { cls: 'primary' }),
      button('Test again', startTest)),
  );
}
function endTest() {
  if (test) clearInterval(test.timer);
  test = null;
  root.classList.remove('is-testing');
  stylesEl.hidden = false; toolsEl.hidden = false; caption.hidden = false; banner.hidden = true;
}

// ---- start ----
async function boot() {
  busy('Loading…');
  try {
    maps = await loadGoogleMaps(config.GOOGLE_MAPS_API_KEY);
  } catch (e) {
    showOverlay(el('h2', {}, 'Something went wrong'), el('p', {}, (e && e.message) || 'Check the internet connection.'),
      el('div', { class: 'btn-row' }, button('Retry', boot, { cls: 'primary' })));
    return;
  }
  provider = createGooglePanoProvider(maps);
  engine = createRideEngine({ provider });
  engine.setMultiplier(multiplier);
  speed = createSimulatedSpeedSource({});   // starts pedalling by itself at the default speed
  const sim = createSimulatorPanel(speed, config.UNITS);
  ui.append(sim.root);

  setStyle(style.id);
  engine.onState(onEngineState);
  speed.onSpeed((v) => {
    latestSpeed = v;
    latestSpeedAt = performance.now();
    engine.tick(v, latestSpeedAt).catch(() => {});
  });
  // Advance the engine between speed readings, as the app does.
  setInterval(() => {
    const now = performance.now();
    if (now - latestSpeedAt > STALE_SPEED_MS) return;
    engine.tick(latestSpeed, now).catch(() => {});
  }, config.ENGINE_TICK_MS || 100);

  await goToPlace();
  speed.start();
  if (params.get('test')) startTest();

  // For poking at from the console.
  window.__lab = {
    engine, speed, setStyle, startTest,
    get view() { return view; }, get state() { return latest; }, get style() { return style.id; },
  };
}
boot();
