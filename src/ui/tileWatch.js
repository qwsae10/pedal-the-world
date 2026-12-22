// When Street View has finished loading a panorama's picture. Google's viewer
// does not say: its status turns OK while the picture is still a blur. But the
// browser reports every image that arrives, and each tile's address names its
// panorama, so a panorama whose tiles have stopped arriving is sharp.
const TILE = /^https:\/\/streetviewpixels[^?]*\/tile\?/;
const QUIET_MS = 300;        // no new tile for this long, with as many as usual here: that was the last one
const LONG_QUIET_MS = 1000;  // fewer than usual: wait this long before believing it
const KEEP = 60;

/** panorama id -> {at: when its latest sharp tile arrived, count: how many so far, done} */
const seen = new Map();
/** How many tiles the last few finished panoramas had. */
const finished = [];
let watching = false;
let reports = false;   // this browser tells us about images as they arrive

function start() {
  if (watching || typeof PerformanceObserver !== 'function') return;
  watching = true;
  reports = (PerformanceObserver.supportedEntryTypes || []).includes('resource');
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) {
        if (!TILE.test(e.name)) continue;
        const q = new URL(e.name).searchParams;
        const id = q.get('panoid');
        if (!id || q.get('zoom') === '0') continue;   // zoom 0 is the blur itself
        const t = seen.get(id) || { at: 0, count: 0, done: false };
        t.at = performance.now();
        t.count++;
        seen.delete(id);
        seen.set(id, t);
        if (seen.size > KEEP) seen.delete(seen.keys().next().value);
      }
    }).observe({ type: 'resource' });
  } catch (e) { reports = false; }
}

/** The middle of the recent counts, which vary a little from view to view. */
const usual = () => finished.slice().sort((a, b) => a - b)[finished.length >> 1] || Infinity;

export function createTileWatch() {
  start();
  return {
    /** False where the browser does not report images, so timing has to do. */
    known: () => reports,
    /** True once any of this panorama's sharp tiles have arrived. */
    any: (id) => seen.has(id),
    /** True once this panorama's tiles have arrived and stopped arriving. */
    done(id, now) {
      const t = seen.get(id);
      if (!t) return false;
      if (t.done) return true;
      const quiet = now - t.at;
      if (quiet < (t.count >= usual() ? QUIET_MS : LONG_QUIET_MS)) return false;
      t.done = true;
      finished.push(t.count);
      if (finished.length > 9) finished.shift();
      return true;
    },
  };
}
