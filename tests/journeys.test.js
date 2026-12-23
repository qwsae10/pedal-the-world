import { test, assert, assertEqual } from './harness.js';
import { PLAYABLE_CODES, mulberry32 } from '../src/core/countries.js';
import JOURNEYS from '../src/data/journeys.js';
import { GOLD_COUNT, journeyOf, journeyProgress, offerJourneys, journeysFinished } from '../src/core/journeys.js';
import { travellerLevel } from '../src/core/traveller.js';
import { createTailwind } from '../src/core/tailwind.js';
import { createCountryIndex } from '../src/core/countries.js';
import data from '../src/data/countries.js';

const right = (counts) => (code) => counts[code] || 0;
const all = (codes, n = 1) => Object.fromEntries(codes.map((c) => [c, n]));
const progress = (counts, id) => journeyProgress(right(counts)).find((p) => p.journey.id === id);
const SEAS = JOURNEYS.find((j) => j.id === 'south-seas').codes;

test('journeys: every country is in exactly one, and each has enough for a question', () => {
  assertEqual(JOURNEYS.flatMap((j) => j.codes).sort(), [...PLAYABLE_CODES].sort());
  assertEqual(new Set(JOURNEYS.map((j) => j.id)).size, JOURNEYS.length);
  for (const j of JOURNEYS) assert(j.codes.length >= 4 && j.codes.length <= 8, j.name);
  assertEqual(journeyOf('PE').id, 'andes-trail');
  assertEqual(journeyOf('XX'), null);
});

test('journeys: the ticket never names a country', () => {
  const names = createCountryIndex(data);
  for (const j of JOURNEYS) for (const c of j.codes) assert(!`${j.name} ${j.line}`.toLowerCase().includes(names.getCountry(c).name.toLowerCase()), `${j.name}: ${c}`);
});

test('journeys: stamps first, then the same again in gold', () => {
  const begun = progress({ AU: 1, NZ: 5 }, 'south-seas');
  assertEqual([begun.have, begun.total, begun.gold, begun.left], [2, 4, false, ['ID', 'PH']]);
  const gold = progress({ ...all(SEAS), AU: GOLD_COUNT }, 'south-seas');
  assertEqual([gold.have, gold.gold, gold.left], [1, true, ['NZ', 'ID', 'PH']]);
  assertEqual(progress(all(SEAS, 3), 'south-seas').left, []);
});

test('journeys: finishing one is news once', () => {
  const before = { AU: 1, NZ: 1, ID: 1, FR: 1 };
  assertEqual(journeysFinished(right(before), right({ ...before, PH: 1 })).map((j) => j.id), ['south-seas']);
  assertEqual(journeysFinished(right(all(SEAS)), right(all(SEAS, 2))), []);
});

test('journeys: tickets offer the one nearest to done and another, and only lead somewhere new', () => {
  const counts = { AU: 1, NZ: 1, ID: 1, FR: 1, GB: 1 };
  for (let i = 0; i < 20; i++) {
    const [a, b] = offerJourneys({ timesRight: right(counts), used: ['FR'], weigh: () => 1, rng: mulberry32(i) });
    assertEqual([a.journey.id, a.open], ['south-seas', ['PH']]);
    assert(b.journey.id !== 'south-seas' && b.open.length > 0 && !b.open.includes('FR'));
  }
  const [first] = offerJourneys({ timesRight: right(counts), used: ['PH'], weigh: () => 1, rng: mulberry32(1) });
  assert(first.journey.id !== 'south-seas', 'nothing left there on this ride');
  assertEqual(offerJourneys({ timesRight: right({}), used: PLAYABLE_CODES, weigh: () => 1, rng: mulberry32(1) }), []);
});

test('journeys: a new rider is offered the ones that suit her', () => {
  const known = ['FR', 'IT', 'JP', 'US'];
  for (let i = 0; i < 20; i++) {
    const offers = offerJourneys({ timesRight: right({}), used: [], weigh: (c) => (known.includes(c) ? 1 : 0), rng: mulberry32(i) });
    assertEqual(offers.length, 2);
    for (const o of offers) assert(o.open.some((c) => known.includes(c)), o.journey.name);
  }
});

test('traveller: points only ever lead upwards', () => {
  assertEqual([travellerLevel(0).number, travellerLevel(0).name, travellerLevel(0).toNext], [1, 'Day-Tripper', 800]);
  assertEqual([travellerLevel(799).number, travellerLevel(800).number], [1, 2]);
  assertEqual(travellerLevel(1650).frac, 0.5);
  assertEqual(travellerLevel(undefined).number, 1);
  let last = 0;
  for (let p = 0; p < 400000; p += 500) {
    const l = travellerLevel(p);
    assert(l.number >= last && l.frac >= 0 && l.frac < 1 && l.toNext > 0, `${p}`);
    last = l.number;
  }
  assertEqual([travellerLevel(110000).name, travellerLevel(110000).next.name, travellerLevel(150000).name], ['Legend', 'Legend ★', 'Legend ★']);
});

test('tailwind: her usual pace fills it in fillM, a little more effort a good deal sooner', () => {
  const metres = (mps, usualMps) => { const w = createTailwind({ fillM: 300, usualMps }); let m = 0; while (!w.ride(1, mps)) m += 1; return m; };
  assert(Math.abs(metres(4, 4) - 300) <= 2, `${metres(4, 4)}`);
  assert(metres(4.8, 4) < 240, `${metres(4.8, 4)}`);
  assert(metres(3, 4) > 350 && metres(3, 4) < 600, 'slower still gets there, and becomes the usual pace');
  assert(Math.abs(metres(2, 0) - 300) <= 2, 'no earlier rides: today sets the pace');
});

test('tailwind: resting costs nothing and what is left over carries on', () => {
  const w = createTailwind({ fillM: 100, usualMps: 4 });
  w.ride(60, 4);
  const before = w.level();
  w.ride(0, 0);
  assertEqual(w.level(), before);
  assert(w.ride(60, 4));
  assert(w.level() > 0.15 && w.level() < 0.25);
});
