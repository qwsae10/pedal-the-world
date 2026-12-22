#!/usr/bin/env node
// Tries every place in src/data/places.js on live Street View: is there a sharp
// Google picture near it, with enough road to ride at least one way? Prints the
// ones to look at. Street View's search is free; no billed viewer is opened.
//   node tools/check-places.cjs [--url http://localhost:8080/] [--only IT,FR]
// Needs Node and Playwright, and the game being served (python3 -m http.server 8080).
const { chromium } = require('playwright');

const args = process.argv.slice(2);
const option = (name, otherwise) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : otherwise; };

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.goto(option('url', 'http://localhost:8080/'));
  await page.locator('.start-btn').waitFor({ timeout: 60000 });
  const { total, bad } = await page.evaluate(async (only) => {
    const ENOUGH_M = 120;
    const MOST_VIEWS = 60;   // some pictures are only 3 m apart
    const AT_ONCE = 24;
    const { default: places } = await import('./src/data/places.js');
    const { DROP_RADIUS_M } = await import('./src/config.js');
    const { createGooglePanoProvider } = await import('./src/maps/googlePano.js');
    const { haversineM, angleDiff } = await import('./src/core/geo.js');
    const provider = createGooglePanoProvider(google.maps);

    /** How far the road goes on, keeping as straight as it can. */
    async function rideOn(pano, heading) {
      let from = null;
      let metres = 0;
      for (let views = 0; views < MOST_VIEWS && metres < ENOUGH_M; views++) {
        const ways = pano.links.filter((l) => l.id !== from).sort((a, b) => Math.abs(angleDiff(heading, a.heading)) - Math.abs(angleDiff(heading, b.heading)));
        if (!ways.length) break;
        const next = await provider.getPano(ways[0].id);
        if (!next) break;
        metres += haversineM(pano, next);
        from = pano.id;
        heading = ways[0].heading;
        pano = next;
      }
      return metres;
    }
    async function check([, lat, lng]) {
      const pano = await provider.findNear({ lat, lng }, DROP_RADIUS_M);
      if (!pano) return 'no Street View';
      if (!pano.links.length) return 'no way on from here';
      const far = Math.max(...await Promise.all(pano.links.slice(0, 2).map((l) => rideOn(pano, l.heading))));
      return far < ENOUGH_M ? `road ends after ${Math.round(far)} m` : null;
    }

    const queue = Object.entries(places).filter(([code]) => !only || only.includes(code))
      .flatMap(([code, { sights, towns }]) => [...sights, ...towns].map((place) => ({ code, place })));
    const all = queue.length;
    const found = [];
    await Promise.all(Array.from({ length: AT_ONCE }, async () => {
      for (let q = queue.shift(); q; q = queue.shift()) {
        let why;
        try { why = await check(q.place); } catch (e) { why = `could not check: ${e.message}`; }
        if (why) found.push(`${q.code} ${q.place[0]}: ${why}`);
      }
    }));
    return { total: all, bad: found.sort() };
  }, option('only', '').split(',').filter(Boolean).join(',') || null);
  await browser.close();
  console.log(`${total - bad.length} of ${total} places are good.`);
  for (const line of bad) console.log(line);
})().catch((e) => { console.error(e.message); process.exit(1); });
