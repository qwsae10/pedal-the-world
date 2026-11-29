import { test, assert, assertEqual } from './harness.js';
import data from '../src/data/countries.js';
import { createCountryIndex, PLAYABLE_CODES, OPTION_DIFFICULTIES, mulberry32 } from '../src/core/countries.js';
import { haversineM } from '../src/core/geo.js';

const idx = createCountryIndex(data);

const CITIES = [
  ['Paris', 48.857, 2.352, 'FR'], ['Madrid', 40.417, -3.704, 'ES'], ['Berlin', 52.52, 13.405, 'DE'],
  ['Moscow', 55.75, 37.62, 'RU'], ['Denver', 39.74, -104.99, 'US'], ['Mexico City', 19.43, -99.13, 'MX'],
  ['Brasilia', -15.79, -47.88, 'BR'], ['Nairobi', -1.286, 36.82, 'KE'], ['Delhi', 28.61, 77.21, 'IN'],
  ['Ulaanbaatar', 47.92, 106.92, 'MN'], ['Johannesburg', -26.2, 28.05, 'ZA'],
  ['Canberra', -35.28, 149.13, 'AU'], ['Bogota', 4.71, -74.07, 'CO'], ['Ankara', 39.93, 32.86, 'TR'],
  ['Chengdu', 30.66, 104.07, 'CN'], ['Addis Ababa', 9.03, 38.74, 'ET'], ['Oslo', 59.91, 10.75, 'NO'],
];

test('countryAt: well-known inland cities', () => {
  for (const [name, lat, lng, code] of CITIES) {
    const c = idx.countryAt({ lat, lng });
    assert(c && c.code === code, `${name}: expected ${code}, got ${c && c.code}`);
  }
});

test('countryAt: ocean is null', () => {
  assertEqual(idx.countryAt({ lat: 0, lng: -30 }), null);
  assertEqual(idx.countryAt({ lat: -45, lng: -120 }), null);
});

test('countryAt returns plain Country objects with names', () => {
  const c = idx.countryAt({ lat: 39.74, lng: -104.99 });
  assertEqual(Object.keys(c).sort(), ['code', 'continent', 'name']);
  assertEqual(c.name, 'United States');
  assertEqual(idx.getCountry('CZ').name, 'Czechia');
});

test('randomPointIn: points fall in the requested country', () => {
  const rng = mulberry32(42);
  for (const code of ['US', 'RU', 'FR', 'ID', 'NZ', 'CA', 'BR', 'AU', 'JP', 'NO', 'GB', 'CL']) {
    let hits = 0;
    const n = 40;
    for (let i = 0; i < n; i++) {
      const p = idx.randomPointIn(code, rng);
      const c = idx.countryAt(p);
      if (c && c.code === code) hits++;
    }
    assert(hits >= n - 2, `${code}: only ${hits}/${n} inside`);
  }
});

test('randomPointIn: deterministic for a seed', () => {
  const a = idx.randomPointIn('US', mulberry32(7));
  const b = idx.randomPointIn('US', mulberry32(7));
  assertEqual(a, b);
});

test('randomPointIn: multi-polygon countries hit more than the main landmass', () => {
  const rng = mulberry32(5);
  let lngMin = 999, lngMax = -999;
  for (let i = 0; i < 300; i++) {
    const p = idx.randomPointIn('RU', rng);
    lngMin = Math.min(lngMin, p.lng); lngMax = Math.max(lngMax, p.lng);
  }
  assert(lngMin < 30 && lngMax > 130, `RU span ${lngMin}..${lngMax}`);
});

test('pickOptions: invariants', () => {
  const rng = mulberry32(1);
  for (let i = 0; i < 200; i++) {
    const code = PLAYABLE_CODES[i % PLAYABLE_CODES.length];
    const answer = idx.getCountry(code);
    const opts = idx.pickOptions(answer, 4, rng);
    assertEqual(opts.length, 4);
    assert(opts.some((o) => o.code === code), 'contains answer');
    assertEqual(new Set(opts.map((o) => o.code)).size, 4, 'no duplicates');
    for (const o of opts) assert(idx.isPlayable(o.code), o.code + ' playable');
    const same = opts.filter((o) => o.continent === answer.continent).length;
    assert(same >= 3 || answer.continent === 'Oceania' || answer.continent === 'South America' || same >= 2, 'same-continent distractors');
  }
});

test('pickOptions: shuffles the answer position', () => {
  const rng = mulberry32(3);
  const pos = new Set();
  for (let i = 0; i < 60; i++) {
    pos.add(idx.pickOptions(idx.getCountry('FR'), 4, rng).findIndex((o) => o.code === 'FR'));
  }
  assertEqual(pos.size, 4);
});

test('every PLAYABLE_CODE exists in the data, no duplicates', () => {
  const codes = new Set(data.map((d) => d.code));
  for (const c of PLAYABLE_CODES) assert(codes.has(c), c + ' missing from data');
  assertEqual(new Set(PLAYABLE_CODES).size, PLAYABLE_CODES.length);
  assertEqual(idx.playableCodes.length, PLAYABLE_CODES.length);
  assert(PLAYABLE_CODES.length >= 70 && PLAYABLE_CODES.length <= 90, 'count ' + PLAYABLE_CODES.length);
});

test('data: unique codes and sane bboxes', () => {
  assertEqual(new Set(data.map((d) => d.code)).size, data.length);
  for (const d of data) assert(d.bbox[0] <= d.bbox[2] && d.bbox[1] <= d.bbox[3], d.code);
});

test('countries: outline and centre for the answer map', () => {
  const fr = idx.outline('FR');
  assert(fr.length >= 1 && fr[0].length > 10, 'France has an outline');
  assert(fr.every((ring) => ring.every((p) => p.length === 2)));
  const c = idx.centreOf('FR');
  assert(c.lat > 41 && c.lat < 52 && c.lng > -6 && c.lng < 10, `mainland France, got ${JSON.stringify(c)}`);
  const us = idx.centreOf('US');
  assert(us.lng > -130 && us.lng < -65, 'the lower 48 or Alaska, not the middle of the Pacific');
  assertEqual(idx.outline('ZZ'), []);
  assertEqual(idx.centreOf('ZZ'), null);
  assert(idx.allCodes.length > 200 && idx.allCodes.includes('MT'));
});

// pickOptions as it was before difficulty levels, kept here as the reference for 'normal'.
function legacyPickOptions(answer, count, rng) {
  const shuffle = (arr) => {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    }
    return arr;
  };
  const ans = idx.getCountry(answer);
  const pool = idx.playableCodes.filter((c) => c !== answer);
  const same = pool.filter((c) => idx.getCountry(c).continent === ans.continent);
  const chosen = new Set();
  const want = count - 1;
  const takeSame = Math.min(Math.ceil(want / 2), same.length);
  for (const c of shuffle(same.slice())) {
    if (chosen.size >= takeSame) break;
    chosen.add(c);
  }
  for (const c of shuffle(pool.slice())) {
    if (chosen.size >= want) break;
    chosen.add(c);
  }
  return shuffle([ans, ...[...chosen].map((c) => idx.getCountry(c))]);
}

/** Distance from the answer's centre to its k-th nearest other playable country. */
function kthNearestM(code, k) {
  const here = idx.centreOf(code);
  const ds = idx.playableCodes.filter((c) => c !== code).map((c) => haversineM(here, idx.centreOf(c)));
  ds.sort((a, b) => a - b);
  return ds[k - 1];
}

const codesOf = (opts) => opts.map((o) => o.code);

test('countries: OPTION_DIFFICULTIES lists the levels in order', () => {
  assertEqual(OPTION_DIFFICULTIES, ['easy', 'normal', 'hard']);
});

test('countries: normal difficulty matches the old pickOptions exactly', () => {
  for (const seed of [1, 2, 3, 99, 12345]) {
    for (const code of PLAYABLE_CODES) {
      for (const count of [2, 4, 6]) {
        const old = codesOf(legacyPickOptions(code, count, mulberry32(seed)));
        assertEqual(codesOf(idx.pickOptions(code, count, mulberry32(seed))), old, `${code} default`);
        assertEqual(codesOf(idx.pickOptions(code, count, mulberry32(seed), 'normal')), old, `${code} normal`);
      }
    }
  }
});

test('countries: unknown difficulty behaves as normal', () => {
  for (const bad of ['medium', 'EASY', '', null, 42]) {
    for (const code of ['FR', 'JP', 'NZ', 'BR', 'KE']) {
      const want = codesOf(idx.pickOptions(code, 4, mulberry32(8)));
      assertEqual(codesOf(idx.pickOptions(code, 4, mulberry32(8), bad)), want, `${code} ${String(bad)}`);
    }
  }
});

test('countries: every difficulty keeps the pickOptions invariants', () => {
  for (const level of OPTION_DIFFICULTIES) {
    const rng = mulberry32(17);
    for (const code of PLAYABLE_CODES) {
      for (const count of [2, 4, 6]) {
        const opts = idx.pickOptions(idx.getCountry(code), count, rng, level);
        assertEqual(opts.length, count, `${level} ${code} length`);
        assertEqual(opts.filter((o) => o.code === code).length, 1, `${level} ${code} answer once`);
        assertEqual(new Set(codesOf(opts)).size, count, `${level} ${code} no duplicates`);
        for (const o of opts) assert(idx.isPlayable(o.code), `${level} ${code}: ${o.code} playable`);
      }
    }
  }
});

test('countries: easy has no same-continent wrong choices and spreads continents', () => {
  // Every continent leaves plenty of playable countries elsewhere, so this is always avoidable.
  for (const seed of [1, 5, 9]) {
    const rng = mulberry32(seed);
    for (const code of PLAYABLE_CODES) {
      const ans = idx.getCountry(code);
      for (const count of [4, 6]) {
        const wrong = idx.pickOptions(code, count, rng, 'easy').filter((o) => o.code !== code);
        for (const o of wrong) assert(o.continent !== ans.continent, `${code} easy got ${o.code}`);
        // With four options the three wrong ones come from three different continents.
        if (count === 4) assertEqual(new Set(wrong.map((o) => o.continent)).size, 3, `${code} easy spread`);
      }
    }
  }
});

test('countries: hard picks only from the nearest count + 3 playable countries', () => {
  for (const seed of [2, 6, 10]) {
    const rng = mulberry32(seed);
    for (const code of PLAYABLE_CODES) {
      for (const count of [4, 6]) {
        const here = idx.centreOf(code);
        const bound = kthNearestM(code, count + 3);
        const wrong = idx.pickOptions(code, count, rng, 'hard').filter((o) => o.code !== code);
        for (const o of wrong) {
          const d = haversineM(here, idx.centreOf(o.code));
          assert(d <= bound, `${code} hard got ${o.code} at ${Math.round(d / 1000)} km, bound ${Math.round(bound / 1000)} km`);
        }
      }
    }
  }
  // Spot check: France's wrong answers are its European neighbours.
  const fr = idx.pickOptions('FR', 4, mulberry32(4), 'hard').filter((o) => o.code !== 'FR');
  for (const o of fr) assertEqual(o.continent, 'Europe', 'FR hard ' + o.code);
});

test('countries: easy and hard vary the wrong choices and the answer position', () => {
  for (const level of ['easy', 'hard']) {
    const rng = mulberry32(21);
    const pos = new Set();
    const seen = new Set();
    for (let i = 0; i < 60; i++) {
      const opts = idx.pickOptions('FR', 4, rng, level);
      pos.add(opts.findIndex((o) => o.code === 'FR'));
      for (const o of opts) if (o.code !== 'FR') seen.add(o.code);
    }
    assertEqual(pos.size, 4, level + ' answer position');
    assert(seen.size > 3, `${level}: only ${seen.size} distinct wrong choices`);
    if (level === 'hard') assert(seen.size <= 7, `hard: ${seen.size} distinct, pool is the 7 nearest`);
  }
});

test('countries: small pools fall back gracefully at every difficulty', () => {
  // Only FR, DE, ES and JP are playable here, so easy has one other-continent country.
  const small = createCountryIndex(data.filter((d) => ['FR', 'DE', 'ES', 'JP'].includes(d.code)));
  assertEqual(small.playableCodes.length, 4);
  for (const level of [...OPTION_DIFFICULTIES, 'bogus']) {
    const rng = mulberry32(3);
    for (let i = 0; i < 20; i++) {
      const four = small.pickOptions('FR', 4, rng, level);
      assertEqual(codesOf(four).sort(), ['DE', 'ES', 'FR', 'JP'], level + ' tops up to 4');
      const many = small.pickOptions('FR', 6, rng, level);
      assertEqual(codesOf(many).sort(), ['DE', 'ES', 'FR', 'JP'], level + ' returns all it has');
      const one = small.pickOptions('JP', 1, rng, level);
      assertEqual(codesOf(one), ['JP'], level + ' count 1');
    }
  }
  // With room for just one wrong answer, easy still prefers the other continent.
  for (let s = 0; s < 10; s++) {
    assertEqual(codesOf(small.pickOptions('FR', 2, mulberry32(s), 'easy')).sort(), ['FR', 'JP']);
  }
});
