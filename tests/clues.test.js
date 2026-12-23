import { test, assert, assertEqual } from './harness.js';
import data from '../src/data/countries.js';
import { createCountryIndex, mulberry32 } from '../src/core/countries.js';
import { cluesFor } from '../src/core/clues.js';
import clues from '../src/data/clues.js';
import facts from '../src/data/facts.js';
import places from '../src/data/places.js';

const { getCountry } = createCountryIndex(data);

test('clues: every country she can ride in has three short, different ones', () => {
  assertEqual(Object.keys(clues).sort(), Object.keys(places).sort());
  for (const [code, list] of Object.entries(clues)) {
    assertEqual([code, new Set(list).size], [code, 3]);
    for (const text of list) assert(text.length <= 90 && text.endsWith('.'), text);
  }
});

test('clues: none names its own country, people, language or towns', () => {
  for (const [code, list] of Object.entries(clues)) {
    const name = getCountry(code).name;
    const words = [name, ...facts[code].speaks.split(/, | and /), ...[...places[code].sights, ...places[code].towns].map((p) => p[0].split(',')[0])];
    for (const text of list) {
      for (const w of words) {
        // English and Spanish are spoken in so many places that they give nothing away.
        if (['English', 'Spanish'].includes(w)) continue;
        assert(!new RegExp(`\\b${w}\\b`, 'i').test(text), `${code}: "${text}" says ${w}`);
      }
      const stem = name.replace(/^(South|North|New|United|Sri|Saudi|Costa) /, '').slice(0, 5).toLowerCase();
      assert(!text.toLowerCase().includes(stem), `${code}: "${text}" sounds like ${name}`);
    }
  }
});

test('clues: two along the road, the more telling one last, and the third to be earned', () => {
  const rng = mulberry32(3);
  const seen = new Set();
  for (let i = 0; i < 50; i++) {
    const dealt = cluesFor({ code: 'IS' }, rng);
    const given = dealt.posts.map((c) => clues.IS.indexOf(c.text));
    assert(given.length === 2 && given[0] >= 0 && given[0] < given[1], `${given}`);
    assertEqual([...given, clues.IS.indexOf(dealt.bonus.text)].sort(), [0, 1, 2]);
    seen.add(`${given}`);
  }
  assertEqual(seen.size, 3);
});
