// Sends ride logs, and a copy of every rider's records, to the owner's private
// GitHub repository. It does nothing until this device has been given a key
// (docs/feedback.md). The key is kept on the device and never in this code,
// which is public. A key that cannot reach the repository is refused, so a
// stranger's link cannot replace a working one.
//
// Pure logic: storage, fetch and base64 are passed in.

export const SYNC_KEY = 'bikeapp.sync.v1';
const API = 'https://api.github.com';

/** Pulls a key out of the address ("#logkey=..."), or null. */
export function keyFromHash(hash) {
  const m = /^#logkey=([A-Za-z0-9_]{20,255})$/.exec(hash || '');
  return m ? m[1] : null;
}

/** rides/2026-12-22T18-20-00Z.json: named by when the ride began, so names sort by time. */
export const ridePath = (log) => `rides/${new Date(log.at).toISOString().slice(0, 19).replace(/:/g, '-')}Z.json`;

/**
 * @param {Object} deps
 * @param {import('../contracts.js').KeyValueStore} deps.store
 * @param {(url: string, options: object) => Promise<{ok: boolean, status: number, json: () => Promise<any>}>} deps.fetchFn
 * @param {(text: string) => string} deps.toBase64  UTF-8 text to base64
 * @param {string} deps.repo          "owner/name"
 * @param {{list: () => import('./rideLog.js').RideLog[]}} deps.rideLogs
 * @param {() => string|null} deps.readRecords  the saved riders document
 * @param {() => number} deps.clock
 */
export function createRideSync({ store, fetchFn, toBase64, repo, rideLogs, readRecords, clock }) {
  let saved = {};
  try { saved = JSON.parse(store.getItem(SYNC_KEY) || '{}') || {}; } catch (e) { /* start afresh */ }
  // files: path -> {mark, sha}. mark changes when the content does; sha is GitHub's name for what it holds.
  const state = { key: typeof saved.key === 'string' ? saved.key : '', files: saved.files && typeof saved.files === 'object' ? saved.files : {}, lastAt: saved.lastAt || 0 };
  const save = () => { try { store.setItem(SYNC_KEY, JSON.stringify(state)); } catch (e) { /* storage full */ } };
  let problem = '';
  let running = null;

  const call = (key, path, options = {}) => fetchFn(`${API}/repos/${repo}${path}`, {
    ...options, cache: 'no-store',
    headers: { Authorization: `Bearer ${key}`, Accept: 'application/vnd.github+json' },
  });

  async function put(path, text, mark) {
    const url = `/contents/${path}`;
    const send = (sha) => call(state.key, url, {
      method: 'PUT', body: JSON.stringify({ message: `Bike: ${path}`, content: toBase64(text), ...(sha ? { sha } : {}) }),
    });
    let res = await send(state.files[path] && state.files[path].sha);
    if (res.status === 409 || res.status === 422) {
      // GitHub already has a different version of this file: ask for its name and write over it.
      const now = await call(state.key, url);
      if (now.ok) res = await send((await now.json()).sha);
    }
    if (!res.ok) throw new Error(res.status === 401 || res.status === 403 || res.status === 404 ? 'GitHub refused the key' : `GitHub answered ${res.status}`);
    state.files[path] = { mark, sha: (await res.json()).content.sha };
    save();
  }

  /** Everything not sent yet, or changed since. */
  function waiting() {
    const list = rideLogs.list().map((log) => ({ path: ridePath(log), mark: `${log.events.length}/${log.speeds.length}`, text: JSON.stringify(log) }));
    const records = readRecords();
    if (records) {
      let h = 5381;
      for (let i = 0; i < records.length; i++) h = ((h * 33) ^ records.charCodeAt(i)) >>> 0;
      list.push({ path: 'backup/riders.json', mark: `${records.length}/${h}`, text: records });
    }
    return list.filter((f) => !state.files[f.path] || state.files[f.path].mark !== f.mark);
  }

  async function sendAll() {
    try {
      const files = waiting();
      for (const f of files) await put(f.path, f.text, f.mark);
      // Forget files whose rides have been written over, so this list stays short.
      const kept = new Set([...rideLogs.list().map(ridePath), 'backup/riders.json']);
      for (const path of Object.keys(state.files)) if (!kept.has(path)) delete state.files[path];
      state.lastAt = clock();
      problem = '';
      save();
      return files.length;
    } catch (e) {
      problem = (e && e.message) || 'No connection';
      return 0;
    }
  }

  return {
    /** Checks a new key against the repository and keeps it only if it can write there. */
    async setKey(key) {
      try {
        const res = await call(key, '');
        const info = res.ok ? await res.json() : null;
        if (!info || !info.private || !info.permissions || !info.permissions.push) { problem = 'That key was not accepted'; return false; }
      } catch (e) { problem = 'No connection, so the key could not be checked'; return false; }
      state.key = key;
      problem = '';
      save();
      return true;
    },
    /** Sends what is waiting. Never throws; what could not be sent waits for next time. */
    send() {
      if (!state.key) return Promise.resolve(0);
      if (!running) running = sendAll().finally(() => { running = null; });
      return running;
    },
    status: () => ({ on: !!state.key, lastAt: state.lastAt, waiting: state.key ? waiting().length : 0, problem }),
  };
}
