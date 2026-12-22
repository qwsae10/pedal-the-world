import { test, assert, assertEqual } from './harness.js';
import { createRideSync, keyFromHash, ridePath, SYNC_KEY } from '../src/core/rideSync.js';

const KEY = 'github_pat_abcdefghijklmnop';
const memStore = () => { const m = new Map(); return { m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); } }; };
const reply = (status, body = {}) => ({ ok: status < 300, status, json: async () => body });

/** A pretend GitHub holding files, that insists on the right sha as the real one does. */
function github({ push = true, isPrivate = true } = {}) {
  const files = new Map();
  const g = { files, calls: 0, down: false };
  g.fetchFn = async (url, o) => {
    g.calls++;
    if (g.down) throw new Error('offline');
    if (o.headers.Authorization !== `Bearer ${KEY}`) return reply(401);
    const path = url.split('/repos/me/logs')[1];
    if (path === '') return reply(200, { private: isPrivate, permissions: { push } });
    const have = files.get(path);
    if (o.method !== 'PUT') return have ? reply(200, { sha: have.sha }) : reply(404);
    const body = JSON.parse(o.body);
    if (have && body.sha !== have.sha) return reply(body.sha ? 409 : 422);
    files.set(path, { sha: `s${g.calls}`, content: body.content });
    return reply(have ? 200 : 201, { content: { sha: `s${g.calls}` } });
  };
  return g;
}
const ride = (at, events = []) => ({ n: 1, at, events, speeds: [] });
const setup = (g, store, logs, records = () => null) => createRideSync({
  store, fetchFn: g.fetchFn, toBase64: (t) => t, repo: 'me/logs', rideLogs: { list: () => logs }, readRecords: records, clock: () => 99,
});

test('ride sync: the key is read only from a well-formed address', () => {
  assertEqual(keyFromHash(`#logkey=${KEY}`), KEY);
  assertEqual([keyFromHash(''), keyFromHash('#logkey=short'), keyFromHash(`#logkey=${KEY}&x=1`)], [null, null, null]);
});

test('ride sync: nothing is sent without a key', async () => {
  const g = github();
  assertEqual(await setup(g, memStore(), [ride(0)]).send(), 0);
  assertEqual(g.calls, 0);
});

test('ride sync: a key that cannot write to the private repository is refused and the old one kept', async () => {
  const store = memStore();
  const g = github();
  const sync = setup(g, store, []);
  assertEqual(await sync.setKey(KEY), true);
  assertEqual(await sync.setKey('someone_elses_key_12345'), false);
  assertEqual(JSON.parse(store.getItem(SYNC_KEY)).key, KEY);
  assertEqual(await setup(github({ push: false }), memStore(), []).setKey(KEY), false);
  assertEqual(await setup(github({ isPrivate: false }), memStore(), []).setKey(KEY), false, 'never to a public repository');
});

test('ride sync: rides and records are sent once, and again only when they change', async () => {
  const g = github();
  const store = memStore();
  const a = ride(Date.UTC(2026, 11, 22, 18, 20, 0));
  let records = '{"riders":1}';
  const sync = setup(g, store, [a], () => records);
  await sync.setKey(KEY);
  assertEqual(await sync.send(), 2);
  assertEqual([...g.files.keys()], ['/contents/rides/2026-12-22T18-20-00Z.json', '/contents/backup/riders.json']);
  assertEqual(await sync.send(), 0);
  a.events.push({ t: 1, e: 'rating', fun: 'fun' });
  const later = setup(g, store, [a], () => records);   // the app has been restarted
  assertEqual(await later.send(), 1);
  assert(g.files.get(`/contents/${ridePath(a)}`).content.includes('rating'));
  records = '{"riders":2}';
  assertEqual(await later.send(), 1);
  assertEqual(later.status(), { on: true, lastAt: 99, waiting: 0, problem: '' });
});

test('ride sync: with no connection the ride waits, and a file GitHub already has is written over', async () => {
  const g = github();
  const store = memStore();
  const a = ride(0);
  const sync = setup(g, store, [a]);
  await sync.setKey(KEY);
  g.down = true;
  assertEqual(await sync.send(), 0);
  assertEqual([sync.status().waiting, sync.status().problem], [1, 'offline']);
  g.down = false;
  g.files.set(`/contents/${ridePath(a)}`, { sha: 'old', content: '' });
  assertEqual(await sync.send(), 1);
  assertEqual(sync.status().waiting, 0);
});
