// The PanoStage the jump planner (src/core/jumpPlanner.js) works through.
// Stacked Google panoramas: one in front, the rest hidden
// behind it, where the next views load out of sight. The caller decides when
// to bring one forward.
//
// Why hidden loading matters (measured, desktop Chrome): a panorama loaded
// straight into the visible viewer goes black, then blurry, and is sharp only
// after about a second. One that has had that second out of sight cuts in clean.
import { createTileWatch } from './tileWatch.js';
import { minZoomForAspect } from '../core/glide.js';
import { normalizeDeg } from '../core/geo.js';
import { ARRIVE_LOAD_MS, ARRIVE_TRIES, VIEW_MAX_WAIT_MS } from '../config.js';

const OPTIONS = {
  disableDefaultUI: true,
  showRoadLabels: false,
  clickToGo: false,
  linksControl: false,
  addressControl: false,
  panControl: false,
  zoomControl: false,
  fullscreenControl: false,
  motionTracking: false,
  motionTrackingControl: false,
  scrollwheel: false,
  keyboardShortcuts: false,
  enableCloseButton: false,
};
const ZOOM_EPS = 0.002;

/**
 * @param {typeof google.maps} maps
 * @param {HTMLElement} container
 * @param {{minLoadMs?: number, maxWaitMs?: number}} [opts]
 * @returns {import('../contracts.js').PanoStage}
 *   A hidden panorama counts as ready once its picture has finished arriving, or
 *   after maxWaitMs whatever happened. Where the browser cannot tell when that is,
 *   minLoadMs after it was asked for (and has answered OK) has to do.
 */
export function createPanoStage(maps, container, { minLoadMs = 300, maxWaitMs = VIEW_MAX_WAIT_MS } = {}) {
  let front = 0;
  let busy = false;
  let anim = null;
  let baseZoom = 0;
  let destroyed = false;
  const tiles = createTileWatch();

  function makeSlot(index) {
    const isFront = index === front;
    const layer = document.createElement('div');
    layer.className = 'pano-layer';
    layer.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;will-change:opacity,transform;';
    const pano = new maps.StreetViewPanorama(layer, OPTIONS);
    const slot = { layer, pano, id: null, askedAt: 0, okAt: null, tries: 1, zoom: NaN };
    place(slot, isFront);
    container.appendChild(layer);
    maps.event.addListener(pano, 'status_changed', () => {
      if (destroyed || slot.id === null || slot.okAt !== null) return;
      if (pano.getStatus() === 'OK') slot.okAt = performance.now();
    });
    return slot;
  }
  function place(slot, isFront) {
    slot.layer.style.opacity = isFront ? '1' : '0';
    slot.layer.style.zIndex = isFront ? '2' : '1';
    slot.layer.style.pointerEvents = isFront ? 'auto' : 'none';
  }
  /** triesWithNothing: how often to ask again when not one tile came, before showing it black. */
  function loaded(s, now, atLeastMs, triesWithNothing) {
    if (s.id === null) return false;
    const waited = now - s.askedAt;
    if (waited >= maxWaitMs) {
      if (s.okAt !== null) tiles.giveUpIfSilent();
      if (s.tries > triesWithNothing || !tiles.known() || tiles.any(s.id)) return true;
      s.tries++;
      s.askedAt = now;
      s.okAt = null;
      s.pano.setPano('');
      s.pano.setPano(s.id);
      return false;
    }
    if (s.okAt === null) return false;
    return tiles.known() ? tiles.done(s.id, now) : waited >= atLeastMs;
  }
  const slots = [makeSlot(0), makeSlot(1)];
  const backIndex = () => (front === 0 ? 1 : 0);

  function setZoom(slot, z) {
    if (Math.abs(z - slot.zoom) <= ZOOM_EPS) return;
    slot.zoom = z;
    slot.pano.setZoom(z);
  }

  /**
   * Magnifies the picture a slot holds. Stretching what is already drawn costs almost nothing.
   * Zooming Google's viewer redraws it every frame and fetches a second, finer set of tiles, which
   * on slow Wi-Fi holds up the next view. The logo and copyright line are not part of the picture,
   * so they stay put.
   */
  function magnify(slot, scale) {
    if (!slot.picture) slot.picture = slot.layer.querySelector('.widget-scene-canvas');
    if (slot.picture) slot.picture.style.transform = scale > 1 ? `scale(${scale.toFixed(4)})` : '';
    else setZoom(slot, baseZoom + Math.log2(scale));   // Google has renamed it: the slow way still works
  }

  function measure() {
    const w = container.clientWidth;
    const h = container.clientHeight;
    baseZoom = w > 0 && h > 0 ? minZoomForAspect(w, h) + 0.01 : 0;
  }
  const resize = () => {
    if (destroyed) return;
    for (const s of slots) maps.event.trigger(s.pano, 'resize');
    measure();
  };
  measure();
  const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(resize) : null;
  if (observer) observer.observe(container);

  function bringForward(i) {
    front = i;
    slots.forEach((s, k) => place(s, k === i));
  }
  const finishSwap = () => bringForward(backIndex());

  return {
    get front() { return front; },
    /** The slot the every-panorama styles load the next view into. */
    get back() { return backIndex(); },
    get count() { return slots.length; },
    /** Adds hidden slots until there are n. Each is one more Google viewer, so ask only for what a style needs. */
    ensure(n) { while (slots.length < n) slots.push(makeSlot(slots.length)); measure(); },
    /** Instant cut to any slot. */
    show(i) { bringForward(i); },
    /** The picture in a slot grows a little (from, to), for the time-lapse frames. */
    surge(i, from, to, durationMs, easing = 'linear') {
      const layer = slots[i].layer;
      if (layer.animate) layer.animate([{ transform: `scale(${from})` }, { transform: `scale(${to})` }], { duration: durationMs, easing });
    },
    /** True while a whoosh is playing: do not load into or swap the layers. */
    get busy() { return busy; },
    idOf: (i) => slots[i].id,

    /** Points a slot at a panorama, facing `heading`. Loading the front slot changes the picture in place. */
    load(i, id, heading, now) {
      const s = slots[i];
      const pov = { heading: normalizeDeg(heading || 0), pitch: 0 };
      if (s.id === id) { s.pano.setPov(pov); return; }
      // Setting the id a panorama already holds raises no status event.
      const already = s.pano.getPano() === id && s.pano.getStatus() === 'OK';
      s.id = id;
      s.tries = 1;
      s.askedAt = now;
      s.okAt = already ? now : null;
      s.pano.setPano(id);
      s.pano.setPov(pov);
      s.zoom = NaN;
      setZoom(s, baseZoom);
      if (s.picture) magnify(s, 1);
    },

    ready: (i, now) => loaded(slots[i], now, minLoadMs, 1),

    /** Loaded well enough to open a new country on. Behind the plane there is time to ask again. */
    sharp: (i, now) => loaded(slots[i], now, ARRIVE_LOAD_MS, ARRIVE_TRIES),

    /** Magnifies the front picture (1 = the widest view Google draws). */
    setScale(scale) {
      magnify(slots[front], scale > 1 ? scale : 1);
    },

    /** Instant cut to the back slot. */
    swap() { finishSwap(); },

    /** A small settle after a cut. */
    kick() {
      if (!container.animate) return;
      container.animate([{ transform: 'scale(1.07)' }, { transform: 'scale(1)' }],
        { duration: 240, easing: 'cubic-bezier(.2,.8,.2,1)' });
    },

    /** The front picture rushes at the rider and fades, revealing the back slot. */
    whoosh(durationMs = 360) {
      const old = slots[front];
      const next = slots[backIndex()];
      if (!old.layer.animate) { finishSwap(); return; }
      next.layer.style.opacity = '1';
      busy = true;
      anim = old.layer.animate(
        [{ transform: 'scale(1)', opacity: 1 }, { transform: 'scale(1.9)', opacity: 0 }],
        { duration: durationMs, easing: 'cubic-bezier(.5,0,.9,.5)' });
      const done = () => { if (!busy) return; busy = false; anim = null; if (!destroyed) finishSwap(); };
      anim.onfinish = done;
      anim.oncancel = done;
    },

    /** Finishes a whoosh at once, so the front slot is the one on screen from now on. */
    settle() {
      if (!busy) return;
      const a = anim;
      busy = false;
      anim = null;
      finishSwap();
      if (a) a.cancel();
    },

    destroy() {
      destroyed = true;
      if (observer) observer.disconnect();
      for (const s of slots) { maps.event.clearInstanceListeners(s.pano); s.layer.remove(); }
    },
  };
}
