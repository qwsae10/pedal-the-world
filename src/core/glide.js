// Glide planner: owns the display timeline of the two stacked panorama layers.
// Pure logic: no window, document, google, performance or timers. Time arrives
// through the nowMs arguments (one clock for every call, e.g. performance.now()).
//
// The view calls, in any order between frames:
//   onState(state, now, {snap})   for every ride state
//   setStatusOk(slot, panoId, now) when a panorama it loaded answers OK
//   setPaused(paused, now)
// and once per animation frame:
//   frame(now, {lookOffsetDeg, reducedMotion}) -> GlideFrame
// All decisions (loads, fades, swaps) are taken inside frame().
//
// How it works
//   Position: metres the rider is past the panorama in the front slot. It is
//   derived from the engine state, dead-reckoned between states, and followed
//   by a smoothed "displayed" position that never steps backwards.
//   Scale: every visible layer is magnified by the forward movement of the
//   displayed position (accumulated, so it never shrinks while visible).
//   Fade: the next panorama is preloaded in the idle slot and starts fading in
//   shortly before the rider reaches it, so the fade ends at about arrival.
import * as defaults from '../config.js';
import { haversineM } from './geo.js';

/** @typedef {import('../contracts.js').RideState} RideState */
/** @typedef {import('../contracts.js').Glide} Glide */
/** @typedef {import('../contracts.js').GlideFrame} GlideFrame */
/** @typedef {import('../contracts.js').GlideInput} GlideInput */

const GAIN_FALLOFF_DEG = 15;     // gain falls from 1 to 0 over this many degrees past the cone
const GAIN_SMOOTH_MS = 200;      // time constant of the gain follower
const CORRECT_MS = 200;          // time constant for absorbing engine corrections
const MIN_FORWARD_SHARE = 0.25;  // while absorbing a backwards correction, keep this share of the motion
const REBASE_M = 5;              // a larger disagreement is adopted silently instead of animated
const MAX_FRAME_MS = 100;
const HISTORY_SIZE = 64;         // panoramas remembered for "how far past an earlier panorama"

const KIND_NONE = 0;   // display is ahead of the engine: nothing to prepare
const KIND_NEXT = 1;   // preparing the engine's next panorama
const KIND_PANO = 2;   // catching up with the panorama the engine is at
const KIND_SNAP = 3;   // a new place
const KIND_REDIRECT = 4; // display went ahead onto a next panorama the engine dropped: go to the new next

const isNum = (x) => typeof x === 'number' && isFinite(x);
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

/**
 * Lowest zoom Google's viewer honours in a container of this shape. Its
 * on-screen magnification is 2^zoom, and zoom below this floor is ignored.
 */
export function minZoomForAspect(widthPx, heightPx) {
  if (!isNum(widthPx) || !isNum(heightPx) || widthPx <= 0 || heightPx <= 0) return 0;
  return Math.max(0, Math.log2((2 * heightPx) / widthPx));
}

/** Viewer zoom that magnifies the base view by `scale`. */
export function zoomForScale(baseZoom, scale) {
  const s = isNum(scale) && scale > 1 ? scale : 1;
  return baseZoom + Math.log2(s);
}

/**
 * @param {object} [config] overrides for the constants in src/config.js
 * @returns {Glide}
 */
export function createGlide(config = {}) {
  const cfg = {
    MOTION_REF_DEPTH_M: defaults.MOTION_REF_DEPTH_M,
    MOTION_MAX_SCALE: defaults.MOTION_MAX_SCALE,
    MOTION_ZOOM_CONE_DEG: defaults.MOTION_ZOOM_CONE_DEG,
    CROSSFADE_MS: defaults.CROSSFADE_MS,
    CROSSFADE_MIN_MS: defaults.CROSSFADE_MIN_MS,
    CROSSFADE_STEP_FRACTION: defaults.CROSSFADE_STEP_FRACTION,
    PANO_MIN_LOAD_MS: defaults.PANO_MIN_LOAD_MS,
    PANO_MAX_WAIT_MS: defaults.PANO_MAX_WAIT_MS,
    PREDICT_MAX_MS: defaults.PREDICT_MAX_MS,
    ...config,
  };
  const REF = isNum(cfg.MOTION_REF_DEPTH_M) && cfg.MOTION_REF_DEPTH_M > 0 ? cfg.MOTION_REF_DEPTH_M : 0;
  const MAX_SCALE = isNum(cfg.MOTION_MAX_SCALE) ? Math.max(1, cfg.MOTION_MAX_SCALE) : 1;
  const CONE = isNum(cfg.MOTION_ZOOM_CONE_DEG) ? Math.max(0, cfg.MOTION_ZOOM_CONE_DEG) : 0;
  const FADE_MAX = isNum(cfg.CROSSFADE_MS) ? Math.max(0, cfg.CROSSFADE_MS) : 0;
  const FADE_MIN = isNum(cfg.CROSSFADE_MIN_MS) ? clamp(cfg.CROSSFADE_MIN_MS, 0, FADE_MAX) : 0;
  const FADE_FRACTION = isNum(cfg.CROSSFADE_STEP_FRACTION) ? Math.max(0, cfg.CROSSFADE_STEP_FRACTION) : 0;
  const MIN_LOAD = isNum(cfg.PANO_MIN_LOAD_MS) ? cfg.PANO_MIN_LOAD_MS : 0;
  const MAX_WAIT = isNum(cfg.PANO_MAX_WAIT_MS) ? cfg.PANO_MAX_WAIT_MS : 0;
  const PREDICT = isNum(cfg.PREDICT_MAX_MS) ? Math.max(0, cfg.PREDICT_MAX_MS) : 0;

  const makeSlot = () => ({
    panoId: null,      // panorama the slot holds or is loading
    opacity: 0,
    scale: 1,
    loadAt: 0,         // when its load was emitted
    ok: false,         // the view reported status OK for panoId
    heading: null,     // heading given with its load
    committed: false,  // loaded as "the panorama the engine is at": will be shown, not replaced
  });
  const slots = [makeSlot(), makeSlot()];
  slots[0].opacity = 1;

  let front = 0;
  let fadeSlot = -1;       // slot fading in, or -1
  let fadeStart = 0;
  let fadeMs = 0;
  let fadeStepM = null;    // length of the step the running fade crosses, when known

  /** @type {RideState|null} */
  let eng = null;
  let engAt = 0;           // when eng arrived (shifted forward by paused time)
  let paused = false;
  let pausedAt = 0;
  let snapPending = false; // a new place is waiting to be shown
  let snapNew = false;     // the snap was requested since the last frame
  let lastStepM = null;    // most recent step length the engine reported
  // Panorama the engine is still at although the display has already moved
  // ahead of it (onto that panorama's next), or null. Cleared as soon as the
  // engine reports any other panorama, so a front panorama that is neither
  // eng.pano nor eng.nextPanoId while eng.pano === aheadFrom can only be a next
  // panorama the engine has since dropped (turn choice, failed load), never a
  // display that has fallen behind.
  let aheadFrom = null;
  /** @type {Map<string, {lat: number, lng: number}>} panoramas seen as eng.pano */
  const seen = new Map();

  let pos = 0;             // displayed metres past the front panorama
  let gain = null;         // smoothed 0..1 share of the motion shown as magnification
  let heading = null;
  let lastFrame = null;

  /** @type {GlideFrame} */
  const out = {
    loads: [],
    front: 0,
    top: 0,
    layers: [
      { panoId: null, opacity: 1, scale: 1 },
      { panoId: null, opacity: 0, scale: 1 },
    ],
    heading: null,
    swapped: false,
    snap: false,
    fading: false,
  };

  function remember(pano) {
    if (!pano || typeof pano.id !== 'string' || !isNum(pano.lat) || !isNum(pano.lng)) return;
    seen.delete(pano.id);
    seen.set(pano.id, { lat: pano.lat, lng: pano.lng });
    if (seen.size > HISTORY_SIZE) seen.delete(seen.keys().next().value);
  }

  /** World metres per second. */
  function rateOf() {
    if (!eng) return 0;
    const v = isNum(eng.speedMps) && eng.speedMps > 0 ? eng.speedMps : 0;
    const m = isNum(eng.multiplier) && eng.multiplier > 0 ? eng.multiplier : 1;
    return v * m;
  }

  function pendingOf() {
    if (isNum(eng.pendingM)) return eng.pendingM;
    if (isNum(eng.stepLengthM) && isNum(eng.stepProgress)) return eng.stepLengthM * eng.stepProgress;
    return 0;
  }

  /** Metres past panorama `id` at the moment of the latest state, or null when unknown. */
  function basePos(id) {
    if (id === null || !eng) return null;
    if (id === eng.pano.id) return pendingOf();
    if (id === eng.nextPanoId) return isNum(eng.stepLengthM) ? pendingOf() - eng.stepLengthM : null;
    const at = seen.get(id);
    if (at && isNum(eng.pano.lat) && isNum(eng.pano.lng)) return haversineM(at, eng.pano) + pendingOf();
    return null;
  }

  /** Milliseconds of dead reckoning in force at time t. */
  function predictedMs(t) {
    return clamp((paused ? pausedAt : t) - engAt, 0, PREDICT);
  }

  /** Best estimate of metres past panorama `id` at time t, or null. */
  function estimate(id, t) {
    const base = basePos(id);
    return base === null ? null : base + (rateOf() * predictedMs(t)) / 1000;
  }

  /** Moves the displayed position forward; returns this frame's movement. */
  function advance(now, dt) {
    // No next panorama: the engine holds pendingM at 0, so there is nowhere to go.
    if (paused || dt <= 0 || typeof eng.nextPanoId !== 'string') return 0;
    const rate = rateOf();
    const prev = now - dt;
    // Time in this frame during which the rider is taken to be moving.
    const movingMs = engAt > prev
      ? dt
      : clamp(now - engAt, 0, PREDICT) - clamp(prev - engAt, 0, PREDICT);
    const ff = (rate * movingMs) / 1000;
    let dx = ff;
    const est = estimate(slots[front].panoId, now);
    if (est !== null) {
      const err = est - (pos + ff);
      if (Math.abs(err) > REBASE_M) {
        pos = est - ff;   // too far off to animate: adopt it, the picture does not move
      } else {
        dx = ff + err * (1 - Math.exp(-dt / CORRECT_MS));
        dx = Math.max(0, ff * MIN_FORWARD_SHARE, dx);
      }
    }
    pos += dx;
    return dx;
  }

  function updateGain(dt, lookOffsetDeg, reduced) {
    if (reduced || REF <= 0) { gain = 0; return; }
    const away = Math.abs(lookOffsetDeg);
    const target = away <= CONE ? 1 : Math.max(0, 1 - (away - CONE) / GAIN_FALLOFF_DEG);
    if (gain === null) gain = target;
    else gain += (target - gain) * (1 - Math.exp(-dt / GAIN_SMOOTH_MS));
  }

  function startLoad(index, panoId, loadHeading, now) {
    const s = slots[index];
    s.panoId = panoId;
    s.loadAt = now;
    s.ok = false;
    s.heading = isNum(loadHeading) ? loadHeading : null;
    s.committed = false;
    out.loads.push({ slot: index, panoId, heading: isNum(loadHeading) ? loadHeading : 0 });
  }

  function isReady(s, now) {
    const age = now - s.loadAt;
    return (s.ok && age >= MIN_LOAD) || age >= MAX_WAIT;
  }

  /** Makes slot `index` the front. stepM = distance between the two panoramas, when known. */
  function swapTo(index, now, isSnap, keepScale, stepM) {
    const old = slots[front];
    const nf = slots[index];
    const a = basePos(old.panoId);
    const b = basePos(nf.panoId);
    if (isSnap) pos = b === null ? 0 : estimate(nf.panoId, now);
    else if (a !== null && b !== null) pos += b - a;
    else if (b !== null) pos = estimate(nf.panoId, now);
    else if (isNum(stepM)) pos -= stepM;
    else pos = 0;
    // Remember whether the display is now ahead of the engine's panorama.
    if (isSnap || nf.panoId === eng.pano.id) aheadFrom = null;
    else if (old.panoId === eng.pano.id || aheadFrom === eng.pano.id) aheadFrom = eng.pano.id;
    else aheadFrom = null;
    nf.opacity = 1;
    if (!keepScale) nf.scale = 1;
    nf.committed = false;
    old.opacity = 0;
    old.scale = 1;
    old.committed = false;
    front = index;
    fadeSlot = -1;
    out.swapped = true;
    if (isSnap) { out.snap = true; snapPending = false; }
  }

  /** Decides what the idle slot should hold and whether to start showing it. */
  function plan(now, reduced) {
    if (fadeSlot >= 0) return; // both slots are on screen
    const here = eng.pano.id;
    const f = slots[front];

    if (f.panoId === null) {
      // First image of a ride: nothing to keep on screen, so show it at once.
      startLoad(front, here, eng.heading, now);
      f.opacity = 1;
      f.scale = 1;
      pos = estimate(here, now) || 0;
      snapPending = false;
      out.swapped = true;
      out.snap = true;
    } else if (snapPending && f.panoId === here) {
      // The new place is the panorama already on screen.
      snapPending = false;
      f.scale = 1;
      pos = estimate(here, now) || 0;
      out.snap = true;
    }

    const idleIndex = 1 - front;
    const idle = slots[idleIndex];
    let kind = KIND_NONE;
    let targetId = null;
    let loadHeading = null;
    let stepM = null;
    if (snapPending) {
      kind = KIND_SNAP;
      targetId = here;
      loadHeading = eng.heading;
    } else if (f.panoId === here) {
      kind = KIND_NEXT;
      targetId = typeof eng.nextPanoId === 'string' ? eng.nextPanoId : null;
      loadHeading = isNum(eng.nextHeading) ? eng.nextHeading : eng.heading;
      stepM = isNum(eng.stepLengthM) ? eng.stepLengthM : null;
    } else if (f.panoId !== eng.nextPanoId && aheadFrom === here && typeof eng.nextPanoId === 'string') {
      // The display went ahead onto a next panorama the engine has since dropped
      // (the rider chose another branch). Going "back" to eng.pano would show the
      // panorama just left; fade straight to the chosen one instead. The distance
      // from the wrong branch is unknown, so this is a plain timed fade.
      kind = KIND_REDIRECT;
      targetId = eng.nextPanoId;
      loadHeading = isNum(eng.nextHeading) ? eng.nextHeading : eng.heading;
    } else if (f.panoId !== eng.nextPanoId) {
      kind = KIND_PANO;
      targetId = here;
      loadHeading = eng.heading;
      // Only the fade length depends on this: the display is behind, so blend
      // over one ordinary step at most, however far the engine has got.
      const at = seen.get(f.panoId);
      if (at && isNum(eng.pano.lat) && isNum(eng.pano.lng)) stepM = haversineM(at, eng.pano);
      if (lastStepM !== null && (stepM === null || lastStepM < stepM)) stepM = lastStepM;
    }
    const catchingUp = kind === KIND_PANO || kind === KIND_SNAP;
    if (!catchingUp) idle.committed = false;
    if (targetId === null) return;

    // A panorama being loaded because the engine was at it is allowed to finish
    // even if the engine has moved on since: restarting on every move would
    // never show anything when panoramas load slower than the rider passes them.
    if (idle.panoId !== targetId && !idle.committed) startLoad(idleIndex, targetId, loadHeading, now);
    if (catchingUp && idle.panoId === targetId) idle.committed = true;

    if (!isReady(idle, now)) return;
    if (kind === KIND_SNAP) {
      swapTo(idleIndex, now, true, false, null);
      return;
    }
    const arrived = kind === KIND_PANO || kind === KIND_REDIRECT || (stepM !== null && pos >= stepM);
    const rate = rateOf();
    let length = FADE_MAX;
    if (stepM !== null && stepM > 0 && rate > 0) {
      length = clamp((FADE_FRACTION * stepM * 1000) / rate, FADE_MIN, FADE_MAX);
    }
    if (reduced || !(length > 0)) {
      if (arrived) swapTo(idleIndex, now, false, false, kind === KIND_NEXT ? stepM : null);
      return;
    }
    const soon = !paused && rate > 0 && stepM !== null && ((stepM - pos) * 1000) / rate <= length;
    if (arrived || soon) {
      fadeSlot = idleIndex;
      fadeStart = now;
      fadeMs = length;
      fadeStepM = kind === KIND_NEXT ? stepM : null;
      idle.opacity = 0;
      idle.scale = 1;
    }
  }

  function fill() {
    out.front = front;
    out.top = fadeSlot >= 0 ? fadeSlot : front;
    out.fading = fadeSlot >= 0;
    out.heading = heading;
    for (let i = 0; i < 2; i++) {
      out.layers[i].panoId = slots[i].panoId;
      out.layers[i].opacity = slots[i].opacity;
      out.layers[i].scale = slots[i].scale;
    }
    return out;
  }

  return {
    onState(state, nowMs, opts) {
      if (!state || !state.pano) return;
      eng = state;
      engAt = nowMs;
      if ((opts && opts.snap) || state.pano.id !== aheadFrom) aheadFrom = null;
      if (paused) pausedAt = nowMs;
      if (opts && opts.snap) {
        snapPending = true;
        snapNew = true;
        seen.clear(); // distances to the old place mean nothing
        lastStepM = null;
      }
      remember(state.pano);
      if (isNum(state.stepLengthM) && state.stepLengthM > 0) lastStepM = state.stepLengthM;
    },

    setStatusOk(slot, panoId, nowMs) {
      const s = slots[slot];
      if (s && panoId !== null && s.panoId === panoId) s.ok = true;
    },

    setPaused(p, nowMs) {
      const next = !!p;
      if (next === paused) return;
      if (next) {
        pausedAt = nowMs;
      } else {
        // Paused time does not count towards dead reckoning.
        engAt += Math.max(0, nowMs - pausedAt);
      }
      paused = next;
    },

    frame(nowMs, input) {
      const reduced = !!(input && input.reducedMotion);
      const look = input && isNum(input.lookOffsetDeg) ? input.lookOffsetDeg : 0;
      const dt = lastFrame === null ? 0 : clamp(nowMs - lastFrame, 0, MAX_FRAME_MS);
      lastFrame = nowMs;
      out.loads.length = 0;
      out.swapped = false;
      out.snap = false;
      if (!eng) return fill();

      // Motion: every visible layer is magnified by this frame's movement.
      updateGain(dt, look, reduced);
      const dx = advance(nowMs, dt);
      if (reduced) {
        slots[0].scale = 1;
        slots[1].scale = 1;
      } else if (dx > 0 && gain > 0) {
        const grow = (gain * dx) / REF;
        const a = slots[front];
        a.scale = Math.min(MAX_SCALE, a.scale + grow);
        if (fadeSlot >= 0) {
          const b = slots[fadeSlot];
          b.scale = Math.min(MAX_SCALE, b.scale + grow);
        }
      }

      // A running fade advances on wall-clock time, moving or not.
      if (fadeSlot >= 0) {
        const p = fadeMs > 0 ? (nowMs - fadeStart) / fadeMs : 1;
        if (p >= 1 || reduced) swapTo(fadeSlot, nowMs, false, true, fadeStepM);
        else slots[fadeSlot].opacity = Math.max(slots[fadeSlot].opacity, Math.max(0, p));
      }

      // A new place abandons a fade in progress and whatever was being loaded.
      if (snapNew) {
        snapNew = false;
        if (fadeSlot >= 0) swapTo(fadeSlot, nowMs, false, true, fadeStepM);
        slots[1 - front].committed = false;
      }

      plan(nowMs, reduced);

      // Camera: the direction of the leg being ridden.
      const fid = slots[front].panoId;
      const incoming = fadeSlot >= 0 ? slots[fadeSlot].panoId : null;
      if (fid !== null) {
        if (incoming !== null && incoming !== eng.pano.id && incoming !== eng.nextPanoId) {
          // Fading in a panorama the engine has dropped: keep facing its leg
          // until it is front, rather than swinging away and back.
        } else if (fid === eng.pano.id || fid === eng.nextPanoId) {
          heading = isNum(eng.nextHeading) ? eng.nextHeading : (isNum(eng.heading) ? eng.heading : heading);
        } else if (out.swapped && slots[front].heading !== null) {
          heading = slots[front].heading;
        } else if (heading === null && isNum(eng.heading)) {
          heading = eng.heading;
        }
      }
      return fill();
    },
  };
}
