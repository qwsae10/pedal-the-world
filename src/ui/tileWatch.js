// When Street View has finished loading a panorama's picture. Google's viewer
// does not say: its status turns OK while the picture is still a blur. But it
// fetches the picture as tiles, each an ordinary image whose address names its
// panorama, so counting the tiles asked for and arrived tells exactly.
const TILE = /^https:\/\/[^?]*\/tile\?/;
const QUIET_MS = 250;   // none on their way for this long: that was the last one, and it has been drawn
const KEEP = 60;

/** panorama id -> {waiting: tiles on their way, arrived, at: when one was last asked for or came} */
const seen = new Map();
/** image -> what to call if it is pointed somewhere else before its tile arrived. */
const dropped = new WeakMap();
let watching = false;
let reports = false;    // tiles can be seen in this browser

function note(address, image) {
  const q = new URL(address).searchParams;
  const id = q.get('panoid');
  if (!id || q.get('zoom') === '0') return;   // zoom 0 is the blur itself
  const t = seen.get(id) || { waiting: 0, arrived: 0, at: 0 };
  seen.delete(id);
  seen.set(id, t);
  if (seen.size > KEEP) seen.delete(seen.keys().next().value);
  t.waiting++;
  t.at = performance.now();
  const settle = (e) => {
    image.removeEventListener('load', settle);
    image.removeEventListener('error', settle);
    dropped.delete(image);
    t.waiting--;
    if (e.type === 'load') t.arrived++;
    t.at = performance.now();
  };
  image.addEventListener('load', settle);
  image.addEventListener('error', settle);
  dropped.set(image, () => settle({ type: 'dropped' }));
}

/** Looks over the browser's shoulder as images are given their addresses. */
function start() {
  if (watching) return;
  watching = true;
  const src = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
  if (!src || !src.set || !src.configurable) return;
  Object.defineProperty(HTMLImageElement.prototype, 'src', {
    ...src,
    set(address) {
      try {
        if (dropped.has(this)) dropped.get(this)();
        if (TILE.test(address)) note(address, this);
      } catch (e) { /* never get in the way of a picture */ }
      src.set.call(this, address);
    },
  });
  reports = true;
}

export function createTileWatch() {
  start();
  return {
    /** False where tiles cannot be seen, so timing has to do. */
    known: () => reports,
    /** A picture has had ages and no tile was ever seen, of any panorama: Google has changed how it loads them. */
    giveUpIfSilent() { if (!seen.size) reports = false; },
    /** True once any of this panorama's sharp tiles have arrived. */
    any: (id) => seen.has(id) && seen.get(id).arrived > 0,
    /** True once every tile asked for has arrived. */
    done(id, now) {
      const t = seen.get(id);
      return !!t && t.arrived > 0 && t.waiting === 0 && now - t.at >= QUIET_MS;
    },
  };
}
