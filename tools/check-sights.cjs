#!/usr/bin/env node
// Checks every sight in tools/sights.json against live Street View: is there a
// road within reach that goes on for a while? Prints the
// ones to take out. Needs the game served at http://localhost:8080/.
//   node tools/check-sights.cjs
const { chromium } = require('playwright');
const path = require('path');
const sights = require(path.join(__dirname, 'sights.json'));
const STEPS = 12;

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.goto(process.argv[2] || 'http://localhost:8080/');
  await page.locator('.start-btn').waitFor({ timeout: 60000 });
  const list = Object.entries(sights).flatMap(([code, l]) => l.map(([name, lat, lng]) => ({ code, name, lat, lng })));
  const bad = await page.evaluate(async ({ list, STEPS }) => {
    const { createGooglePanoProvider } = await import('./src/maps/googlePano.js');
    const config = await import('./src/config.js');
    const provider = createGooglePanoProvider(google.maps);
    const out = [];
    async function check(s) {
      let pano = await provider.findNear(s, config.DROP_SIGHT_RADIUS_M);
      if (!pano) return 'no Street View';
      const seen = new Set();
      let steps = 0;
      while (pano && steps < STEPS) {
        seen.add(pano.id);
        const on = pano.links.find((l) => !seen.has(l.id));
        if (!on) break;
        pano = await provider.getPano(on.id);
        steps++;
      }
      return steps < STEPS ? `road ends after ${steps} views` : null;
    }
    const queue = list.slice();
    await Promise.all(Array.from({ length: 6 }, async () => {
      for (let s = queue.shift(); s; s = queue.shift()) { const why = await check(s); if (why) out.push(`${s.code} ${s.name}: ${why}`); }
    }));
    return out;
  }, { list, STEPS });
  await browser.close();
  console.log(`${list.length - bad.length} of ${list.length} sights are good.`);
  for (const b of bad.sort()) console.log(b);
})().catch((e) => { console.error(e.message); process.exit(1); });
