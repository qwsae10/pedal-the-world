import { test, assert, assertEqual } from './harness.js';
import data from '../src/data/countries.js';
import places from '../src/data/places.js';
import facts from '../src/data/facts.js';
import { createCountryIndex, mulberry32 } from '../src/core/countries.js';
import { haversineM } from '../src/core/geo.js';
import { createDropper } from '../src/core/dropper.js';

const countries = createCountryIndex(data);

/** Local fake: returns a pano at the query point when covered(point) is true. */
function fakeProvider(covered, links = [{ id: 'n', heading: 0 }]) {
  const calls = [];
  return {
    calls,
    async getPano() { return null; },
    async findNear(point, radius) {
      calls.push({ point, radius });
      if (!covered(point)) return null;
      return { id: 'p' + calls.length, lat: point.lat, lng: point.lng, links };
    },
  };
}
const make = (seed, provider, extra = {}) => createDropper({ provider, countries, places, rng: mulberry32(seed), ...extra });

test('places: every country has somewhere to ride and something to say', () => {
  for (const code of countries.playableCodes) {
    const p = places[code];
    assert(p && p.sights.length + p.towns.length >= 3, `${code} has too few places`);
    const f = facts[code];
    assert(f && f.speaks && f.famous && f.fact && [1, 2, 3].includes(f.known), `${code} facts`);
    const name = countries.getCountry(code).name;
    assert(!f.famous.includes(name), `${name}: its clue gives it away`);
  }
  assertEqual(Object.keys(places).sort(), countries.playableCodes.slice().sort());
});

test('places: none is far outside its country', () => {
  // The outlines are rough, so a place may read as sea or as just over a border, but not further off.
  for (const [code, p] of Object.entries(places)) {
    for (const [name, lat, lng] of [...p.sights, ...p.towns]) {
      const here = countries.countryAt({ lat, lng });
      if (!here || here.code === code) continue;
      const near = [0.15, -0.15].some((d) => [{ lat: lat + d, lng }, { lat, lng: lng + d }].some((q) => (countries.countryAt(q) || {}).code === code));
      assert(near, `${name} is listed under ${code} but is in ${here.code}`);
    }
  }
});

test('dropper: starts at a listed place and knows its country and name', async () => {
  const d = make(11, fakeProvider(() => true));
  for (let i = 0; i < 50; i++) {
    const drop = await d.drop();
    const all = [...places[drop.country.code].sights, ...places[drop.country.code].towns];
    const listed = all.find(([name]) => name === drop.place);
    assert(listed && haversineM(drop.pano, { lat: listed[1], lng: listed[2] }) < 1, drop.place);
  }
});

test('dropper: respects excludeCodes, and can be kept to one country', async () => {
  const d = make(2, fakeProvider(() => true));
  const excludeCodes = countries.playableCodes.filter((c) => c !== 'NZ' && c !== 'JP');
  for (let i = 0; i < 15; i++) assert(['NZ', 'JP'].includes((await d.drop({ excludeCodes })).country.code));
  for (let i = 0; i < 15; i++) assertEqual((await d.drop({ code: 'PE' })).country.code, 'PE');
});

test('dropper: goes where it is asked to more often, and passes over places she has just seen', async () => {
  const seen = new Set();
  const d = make(5, fakeProvider(() => true), { weigh: (c) => (c === 'FR' ? 50 : c === 'IT' ? 10 : 0), isStale: (n) => seen.has(n) });
  const count = { FR: 0, IT: 0 };
  for (let i = 0; i < 18; i++) {
    const drop = await d.drop();
    count[drop.country.code]++;
    assert(!seen.has(drop.place), `${drop.place} again`);
    seen.add(drop.place);
  }
  assert(count.FR > count.IT && count.FR + count.IT === 18, JSON.stringify(count));
});

test('dropper: retries until it finds a road, and gives up in the end', async () => {
  let n = 0;
  const found = fakeProvider(() => ++n >= 5);
  await make(3, found).drop();
  assertEqual(found.calls.length, 5);
  for (const none of [fakeProvider(() => false), fakeProvider(() => true, [])]) {
    let threw = false;
    try { await make(4, none).drop(); } catch (e) { threw = true; }
    assert(threw);
    assertEqual(none.calls.length, 12);
  }
});
