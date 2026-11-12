// The Street View view: two stacked panoramas (slots 0 and 1). This file is a
// thin adapter. The glide planner (src/core/glide.js) owns the timeline: which
// panorama loads into which slot, which slot is in front, every layer's opacity
// and magnification, frame by frame. The view applies what the planner returns,
// follows the direction of travel with the camera, and lets the rider look
// around for a while.
import * as config from '../config.js';
import { createGlide, minZoomForAspect, zoomForScale } from '../core/glide.js';

const EASE_MS = 500;           // roughly how long a turn of the camera takes
const SETTLE_DEG = 0.25;
const ZOOM_EPS = 0.002;        // do not touch a panorama for smaller zoom changes
const POV_EPS = 0.01;          // nor copy a point of view that has not moved
const BASE_ZOOM_MARGIN = 0.01; // stay just above the floor Google enforces

/** Signed shortest angle from a to b, -180..180. */
export function shortestDelta(a, b) {
  return ((((b - a) % 360) + 540) % 360) - 180;
}

const norm360 = (h) => ((h % 360) + 360) % 360;

/**
 * @param {typeof google.maps} maps
 * @param {HTMLElement} container
 */
export function createStreetView(maps, container) {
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
  const LOOK_RECENTER_MS = config.LOOK_RECENTER_MS;

  /** @type {import('../contracts.js').Glide} */
  const glide = createGlide();
  /** Reused every frame so the loop does not allocate. */
  const input = { lookOffsetDeg: 0, reducedMotion: false };

  let destroyed = false;
  let frontSlot = 0;
  let targetHeading = 0;
  let touching = false;
  let lastTouchAt = -Infinity;
  let raf = 0;
  let lastFrame = 0;
  let prevFading = false;
  let baseZoom = 0;
  const counts = { fade: 0, instant: 0 };

  // Initial styles agree with a frame of {front: 0, top: 0, layers: [{opacity: 1}, {opacity: 0}]}.
  function makeSlot(index) {
    const isFront = index === frontSlot;
    const layer = document.createElement('div');
    layer.className = 'pano-layer';
    layer.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;will-change:opacity;';
    layer.style.opacity = isFront ? '1' : '0';
    layer.style.zIndex = isFront ? '2' : '1';
    layer.style.pointerEvents = isFront ? 'auto' : 'none';
    container.appendChild(layer);
    const slot = {
      layer,
      pano: new maps.StreetViewPanorama(layer, OPTIONS),
      id: null,                 // panorama last loaded into this slot
      zoom: NaN,                // last zoom written
      opacity: isFront ? 1 : 0, // last opacity written
      z: isFront ? 2 : 1,       // last z-index written
      povH: NaN,                // last point of view written while not in front
      povP: NaN,
      okNow: false,
    };
    maps.event.addListener(slot.pano, 'status_changed', () => {
      if (destroyed || slot.id === null) return;
      // Report against the id we asked for, not getPano(): if Google ever spells
      // an id differently, every panorama would otherwise wait PANO_MAX_WAIT_MS.
      if (slot.pano.getStatus() === 'OK') glide.setStatusOk(index, slot.id, performance.now());
    });
    return slot;
  }
  const slots = [makeSlot(0), makeSlot(1)];

  const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)');
  const reduced = () => !!(reduceMotion && reduceMotion.matches);

  const noteTouch = () => { lastTouchAt = performance.now(); };
  const down = () => { touching = true; noteTouch(); };
  const move = () => { if (touching) noteTouch(); };
  // Only a touch that began on the panorama counts: a tap on a turn arrow or
  // any other button must not make the camera stop following the road.
  const up = () => { if (!touching) return; touching = false; noteTouch(); };
  // The container sees events from both panoramas; only the front receives any
  // because the other layer has pointer-events: none.
  container.addEventListener('pointerdown', down, true);
  container.addEventListener('pointermove', move, true);
  window.addEventListener('pointerup', up, true);
  window.addEventListener('pointercancel', up, true);

  // Arrow keys belong to the test-pedals panel: the panorama must never see them.
  const blockKeys = (e) => {
    if (e.target && container.contains(e.target) && (e.key.startsWith('Arrow') || e.key === ' ' || e.key === '+' || e.key === '-')) {
      e.stopPropagation();
    }
  };
  container.addEventListener('keydown', blockKeys, true);
  container.addEventListener('keyup', blockKeys, true);

  const lookingAround = (now) => touching || now - lastTouchAt < LOOK_RECENTER_MS;

  function setZoom(slot, z) {
    slot.zoom = z;
    slot.pano.setZoom(z);
  }

  /** Points a layer that is not in front the same way as the front one. */
  function copyPov(slot, h, p) {
    if (Math.abs(h - slot.povH) < POV_EPS && Math.abs(p - slot.povP) < POV_EPS) return;
    slot.povH = h;
    slot.povP = p;
    slot.pano.setPov({ heading: norm360(h), pitch: p });
  }

  function step(now) {
    const dt = Math.min(100, now - (lastFrame || now));
    lastFrame = now;
    const isReduced = reduced();

    // 1. Where the front camera points now, and how far that is from the road.
    let front = slots[frontSlot];
    const pov = front.pano.getPov();
    let havePov = !!pov && typeof pov.heading === 'number' && isFinite(pov.heading);
    let h = havePov ? pov.heading : 0;
    let p = havePov ? pov.pitch || 0 : 0;
    const look = havePov ? shortestDelta(targetHeading, h) : 0;

    // 2. Ask the planner what this frame shows.
    input.lookOffsetDeg = look;
    input.reducedMotion = isReduced;
    const f = glide.frame(now, input);

    // 3. Start the loads it decided on.
    const loads = f.loads;
    if (loads && loads.length) {
      for (let i = 0; i < loads.length; i++) {
        const ld = loads[i];
        const s = slots[ld.slot];
        if (!s) continue;
        // Setting the id a panorama already holds raises no status event.
        const already = s.pano.getPano() === ld.panoId && s.pano.getStatus() === 'OK';
        s.pano.setPano(ld.panoId);
        s.id = ld.panoId;
        const lh = norm360((typeof ld.heading === 'number' ? ld.heading : targetHeading) + look);
        s.pano.setPov({ heading: lh, pitch: p });
        s.povH = lh;
        s.povP = p;
        // Only the first image of a ride loads into the layer on screen. (A load
        // into the layer a swap on this same frame is hiding must not move the camera.)
        if (s === front && f.front === frontSlot) { h = lh; havePov = true; }
        setZoom(s, baseZoom);
        s.okNow = already;
      }
      for (let i = 0; i < slots.length; i++) {
        const s = slots[i];
        if (s.okNow) { s.okNow = false; glide.setStatusOk(i, s.id, now); }
      }
    }

    // 4. A new front layer takes over the touches.
    let fadedIn = prevFading || !!f.fading;
    if (f.front !== frontSlot && slots[f.front]) {
      const nf = slots[f.front];
      if (nf.opacity > 0) fadedIn = true; // it was already on screen, part-way in
      if (!f.snap) {
        // Keep the camera where it was (a no-op after a fade, which kept the two aligned).
        if (havePov) {
          copyPov(nf, h, p);
        } else {
          const np = nf.pano.getPov();
          if (np && typeof np.heading === 'number' && isFinite(np.heading)) { h = np.heading; p = np.pitch || 0; havePov = true; }
        }
      }
      front.layer.style.pointerEvents = 'none';
      nf.layer.style.pointerEvents = 'auto';
      front.povH = NaN;
      front.povP = NaN;
      frontSlot = f.front;
      front = nf;
    }
    if (f.swapped) counts[!f.snap && fadedIn ? 'fade' : 'instant']++;
    prevFading = !!f.fading;
    if (typeof f.heading === 'number' && isFinite(f.heading)) targetHeading = f.heading;
    if (f.snap) {
      // A new place: face the road at once, level, and forget any looking around.
      h = targetHeading;
      p = 0;
      havePov = true;
      front.pano.setPov({ heading: norm360(h), pitch: 0 });
      lastTouchAt = -Infinity;
    }

    // 5. Opacity, stacking order and magnification.
    const layers = f.layers;
    for (let i = 0; i < slots.length; i++) {
      const s = slots[i];
      const layer = layers[i];
      const o = layer.opacity;
      if (o !== s.opacity) { s.opacity = o; s.layer.style.opacity = String(o); }
      const z = i === f.top ? 2 : 1;
      if (z !== s.z) { s.z = z; s.layer.style.zIndex = z === 2 ? '2' : '1'; }
      if (o > 0) {
        const want = zoomForScale(baseZoom, layer.scale);
        if (!(Math.abs(want - s.zoom) <= ZOOM_EPS)) setZoom(s, want);
      } else if (s.zoom !== baseZoom) {
        // Hidden: wait at the base view, the size it will first be shown at.
        setZoom(s, baseZoom);
      }
    }

    // 6. Camera: follow the direction of travel unless the rider is looking around.
    if (havePov && !lookingAround(now)) {
      const delta = shortestDelta(h, targetHeading);
      if (Math.abs(delta) > SETTLE_DEG || Math.abs(p) > SETTLE_DEG) {
        if (isReduced) {
          h = targetHeading;
          p = 0;
        } else {
          // Exponential approach: ~95% of the way in EASE_MS.
          const k = 1 - Math.exp((-3 * dt) / EASE_MS);
          h = Math.abs(delta) <= SETTLE_DEG ? targetHeading : h + delta * k;
          p *= 1 - k;
        }
        front.pano.setPov({ heading: norm360(h), pitch: p });
      }
    }
    // Both pictures stay aligned through a fade, even while the camera turns or the rider drags.
    const other = slots[1 - frontSlot];
    if (havePov && other.opacity > 0) copyPov(other, h, p);
  }

  function frame() {
    raf = 0;
    if (destroyed) return;
    // 7. One bad frame must not stop the loop.
    try { step(performance.now()); } finally { schedule(); }
  }
  function schedule() {
    if (!raf && !destroyed) raf = requestAnimationFrame(frame);
  }

  /** The widest view Google will actually draw, so all magnification above it shows. */
  function measure() {
    const w = container.clientWidth;
    const h = container.clientHeight;
    baseZoom = w > 0 && h > 0 ? minZoomForAspect(w, h) + BASE_ZOOM_MARGIN : 0;
  }
  const resize = () => {
    if (destroyed) return;
    maps.event.trigger(slots[0].pano, 'resize');
    maps.event.trigger(slots[1].pano, 'resize');
    measure();
  };
  measure();
  let observer = null;
  if (typeof ResizeObserver === 'function') {
    observer = new ResizeObserver(resize);
    observer.observe(container);
  }
  const resizeTimer = setTimeout(resize, 0);
  schedule();

  return {
    /** Swap counters, for debugging. */
    counts,
    /** The panorama currently in front. */
    get panorama() { return slots[frontSlot].pano; },
    /** Follows a ride state. The planner decides what that means for the two layers. */
    show(state, { snap = false } = {}) {
      if (destroyed) return;
      glide.onState(state, performance.now(), { snap: !!snap });
    },
    /** Freezes the forward motion (ride paused, guess overlay up). */
    setPaused(p) {
      if (destroyed) return;
      glide.setPaused(!!p, performance.now());
    },
    resize,
    destroy() {
      destroyed = true;
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      clearTimeout(resizeTimer);
      if (observer) observer.disconnect();
      container.removeEventListener('pointerdown', down, true);
      container.removeEventListener('pointermove', move, true);
      container.removeEventListener('keydown', blockKeys, true);
      container.removeEventListener('keyup', blockKeys, true);
      window.removeEventListener('pointerup', up, true);
      window.removeEventListener('pointercancel', up, true);
      maps.event.clearInstanceListeners(slots[0].pano);
      maps.event.clearInstanceListeners(slots[1].pano);
    },
  };
}
