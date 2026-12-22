#!/usr/bin/env node
// The pretend rider: plays a whole ride in a real browser with real Street
// View, the way someone on the bike would, and saves what she would have seen.
//
//   node tools/pretend-rider.cjs [--rider beginner|steady|racer] [--minutes 10]
//        [--url http://localhost:8080/] [--out .local/rides/NAME] [--stop-after SECONDS]
//
// Needs Node and Playwright, and the game being served (python3 -m http.server 8080).
// It writes numbered pictures, the game's own ride log (log.json) and report.md.
// It pedals in real time, so a 10 minute ride takes a little over 10 minutes.
// Street View is billed to the game's Google key, as any ride is.
//
// It guesses at random: it is there to show the screens and the timing, not to
// say whether the questions are too hard. Only real rides can show that.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

// speedMph: usual speed. wobble: how much it drifts. early: chance of tapping
// "I know it!" at each check. think: seconds to answer. stay, turn, rest, ticket: chances;
// ticket is picking a journey rather than letting the plane surprise her.
const RIDERS = {
  beginner: { speedMph: 9, wobble: 3, early: 0.01, think: [4, 9], stay: 0.1, turn: 0.1, rest: 0.02, ticket: 0.3 },
  steady: { speedMph: 13, wobble: 1.5, early: 0.02, think: [2, 5], stay: 0.1, turn: 0.3, rest: 0, ticket: 0.5 },
  racer: { speedMph: 19, wobble: 2, early: 0.06, think: [1, 2], stay: 0, turn: 0.1, rest: 0, ticket: 0.5 },
};
// The MYX bike's screen, less the Back/Home bar the app leaves room for.
const SCREEN = { width: 1920, height: 1032 };

function options() {
  const o = { rider: 'steady', minutes: '10', url: 'http://localhost:8080/', out: '', 'stop-after': '' };
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i += 2) {
    const name = args[i].replace(/^--/, '');
    if (!(name in o) || args[i + 1] === undefined) throw new Error(`Unknown or incomplete option ${args[i]}`);
    o[name] = args[i + 1];
  }
  if (!RIDERS[o.rider]) throw new Error(`--rider is one of ${Object.keys(RIDERS).join(', ')}`);
  if (!['10', '20', '30', '0'].includes(o.minutes)) throw new Error('--minutes is one of 10, 20, 30, 0');
  if (o.minutes === '0' && !(Number(o['stop-after']) > 0)) throw new Error('A ride with no limit needs --stop-after');
  o.out = o.out || path.join(__dirname, '..', '.local', 'rides', `${new Date().toISOString().slice(0, 19).replace(/:/g, '-')}-${o.rider}`);
  return o;
}

/** What is on screen now, read from the page as she would see it. */
const look = () => {
  const shown = (q) => [...document.querySelectorAll(q)].find((e) => e.offsetParent !== null || e.getClientRects().length > 0);
  const text = (q) => { const e = shown(q); return e ? e.innerText.replace(/\s+/g, ' ').trim() : ''; };
  let screen = 'riding';
  if (shown('.results')) screen = 'results';
  else if (shown('.option:not([disabled])')) screen = 'question';
  else if (shown('.postcard')) screen = 'reveal';
  else if (shown('.flight:not(.is-landing)')) screen = 'finding';
  else if (shown('.overlay-panel')) screen = 'message';
  const staying = text('.action-title').startsWith('Fly on');
  return { screen: screen === 'riding' && staying ? 'staying' : screen, turns: document.querySelectorAll('.turn').length, speed: Number(text('.hud-main .hud-value')) || 0 };
};

async function main() {
  const o = options();
  const who = RIDERS[o.rider];
  fs.mkdirSync(o.out, { recursive: true });
  const { summarizeLog } = await import(pathToFileURL(path.join(__dirname, '..', 'src', 'core', 'rideLog.js')).href);
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: SCREEN });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)); });

  const began = Date.now();
  const seconds = () => Math.round((Date.now() - began) / 1000);
  const pictures = [];
  async function picture(what) {
    const file = `${String(pictures.length + 1).padStart(3, '0')}-${what}.jpg`;
    await page.screenshot({ path: path.join(o.out, file), type: 'jpeg', quality: 70 });
    pictures.push({ file, at: seconds() });
  }
  const between = ([a, b]) => a + Math.random() * (b - a);
  const wait = (s) => page.waitForTimeout(s * 1000);

  await page.goto(o.url);
  await page.locator('.start-btn').waitFor({ timeout: 60000 });
  await picture('first-visit');
  while (await page.locator('.howto .btn.primary').isVisible()) await page.locator('.howto .btn.primary').click();
  await page.locator(`.length-chips [data-min="${o.minutes}"]`).click();
  await picture('menu');
  await page.locator('.start-btn').click();

  let pedalling = 0;   // what the test pedals are set to, mph
  async function pedal(mph) {
    const target = Math.max(0, Math.round(mph));
    for (; pedalling < target; pedalling++) await page.keyboard.press('ArrowUp');
    for (; pedalling > target; pedalling--) await page.keyboard.press('ArrowDown');
  }

  let before = '';
  let since = Date.now();
  let lastRoadPicture = 0;
  let restUntil = 0;
  let stayUntil = 0;
  for (;;) {
    const now = await page.evaluate(look);
    const changed = now.screen !== before;
    if (changed) { before = now.screen; since = Date.now(); }
    if (now.screen === 'results') break;
    if (o['stop-after'] && seconds() >= Number(o['stop-after']) && now.screen === 'riding') {
      await page.locator('.pause-btn').click();
      await picture('paused');
      await page.getByRole('button', { name: 'End ride' }).click();
      continue;
    }
    if (now.screen === 'riding' || now.screen === 'staying') {
      if (changed) { await picture('road-arrives'); lastRoadPicture = Date.now(); if (now.screen === 'staying') stayUntil = Date.now() + 25000; }
      else if (Date.now() - lastRoadPicture > 9000) { await picture(now.screen); lastRoadPicture = Date.now(); }
      if (Date.now() > restUntil && Math.random() < who.rest) restUntil = Date.now() + 8000;
      await pedal(Date.now() < restUntil ? 0 : who.speedMph + (Math.random() * 2 - 1) * who.wobble);
      if (now.turns > 1 && Math.random() < who.turn) await page.locator('.turn').nth(Math.floor(Math.random() * now.turns)).click({ timeout: 800 }).catch(() => {});
      if (now.screen === 'staying' ? Date.now() > stayUntil : Date.now() - since > 6000 && Math.random() < who.early) {
        await page.locator('.action-btn').click({ timeout: 800 }).catch(() => {});
      }
    } else if (now.screen === 'question') {
      await picture('question');
      await wait(between(who.think));
      const choices = page.locator('.option:not([disabled])');
      await choices.nth(Math.floor(Math.random() * await choices.count())).click();   // after a miss the question stays, and she tries again
    } else if (now.screen === 'reveal' && changed) {
      await wait(1.2);   // the stamp has landed
      await picture('answer');
      if (Math.random() < who.stay) await page.getByRole('button', { name: 'Stay here' }).click({ timeout: 800 }).catch(() => {});
      else if (Math.random() < who.ticket) { await wait(between(who.think)); await page.locator('.ticket').first().click({ timeout: 800 }).catch(() => {}); }
    } else if (now.screen === 'message' && Date.now() - since > 1000) {
      await picture('message');
      await page.locator('.overlay-panel .btn.primary:visible').first().click({ timeout: 800 }).catch(() => {});
    }
    await wait(1);
  }
  await wait(1);
  await picture('results');
  const log = await page.evaluate(() => {
    const n = JSON.parse(localStorage.getItem('bikeapp.ridelog.v1')).next - 1;
    return Object.keys(localStorage).filter((k) => /^bikeapp\.ridelog\.v1\./.test(k)).map((k) => JSON.parse(localStorage.getItem(k))).find((l) => l.n === n);
  });
  await page.getByRole('button', { name: 'Home' }).click();
  await wait(1);
  await picture('menu-after');
  for (const [name, selector] of [['passport', '.world-card'], ['records', '.records-card']]) {
    await page.locator(selector).click();
    await wait(0.5);
    await picture(name);
    await page.locator('.back-btn').click();
  }
  await browser.close();

  fs.writeFileSync(path.join(o.out, 'log.json'), JSON.stringify(log, null, 1));
  const s = summarizeLog(log);
  const n = (v, unit = '') => (v === null ? 'none' : `${Math.round(v * 10) / 10}${unit}`);
  const report = [
    `# Pretend ride: ${o.rider}, ${o.minutes === '0' ? 'no limit' : `${o.minutes} minutes`}`, '',
    `- Ended: ${s.ending}, after ${n(s.seconds, ' s')}, of which ${n(s.ridingSeconds, ' s')} riding`,
    `- Countries: ${s.countries}. Right: ${s.right} of ${s.answered} (random guesses). Early answers: ${s.early}. Journeys chosen: ${s.tickets}. Tailwinds: ${s.tailwinds}`,
    `- Wait for each new country: ${n(s.waitMean, ' s')} on average, ${n(s.waitMost, ' s')} at worst`,
    `- Stuck with no new view: ${s.stuck}. Roads not found: ${s.failedDrops}`,
    `- Score: ${s.score}. Speed: ${n(s.speedMean === null ? null : s.speedMean / 0.44704, ' mph')}`,
    `- Page errors: ${errors.length}`, ...[...new Set(errors)].map((e) => `  - ${e}`), '',
    '## Pictures', '', ...pictures.map((p) => `- ${p.at} s: [${p.file}](${p.file})`), '',
  ].join('\n');
  fs.writeFileSync(path.join(o.out, 'report.md'), report);
  console.log(report.split('\n## ')[0]);
  console.log(`Saved in ${o.out}`);
}
main().catch((e) => { console.error(e.message); process.exit(1); });
