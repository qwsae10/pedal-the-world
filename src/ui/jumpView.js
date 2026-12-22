// The view for the jump styles (cut, hop, leap, lapse): a thin adapter that
// gives the jump planner its stage, the clock and the distance travelled, and
// reports progress to the next view for the road bar.
import * as config from '../config.js';
import { createJumpPlanner } from '../core/jumpPlanner.js';
import { createPanoStage } from './panoStage.js';

const STALE_STATE_MS = 1500;   // no ride state for this long: stop moving the bar
const WHOOSH_STREAKS_MS = 320;

/**
 * @param {typeof google.maps} maps
 * @param {HTMLElement} container
 * @param {Object} [opts]
 * @param {string} [opts.style]
 * @param {(info: {frac: number, pedalledM: number, moving: boolean}|null) => void} [opts.onProgress]
 *   Called every animation frame. null = this style has no next view to count to.
 *   The object is reused between calls.
 * @param {(toTravelM: number) => Promise<{id: string, heading: number}|null>} [opts.lookAhead]  RideEngine.lookAhead
 * @param {() => void} [opts.onArrive]  the rider reached the flag and a new view is in
 */
export function createJumpView(maps, container, { style = 'cut', onProgress = () => {}, onArrive = () => {}, lookAhead = null } = {}) {
  const stage = createPanoStage(maps, container);
  // Speed streaks over the picture for the whoosh and the time-lapse burst.
  const streaks = document.createElement('div');
  streaks.className = 'pano-streaks';
  streaks.setAttribute('aria-hidden', 'true');
  container.appendChild(streaks);
  let streakTimer = 0;
  const setStreaks = (on) => streaks.classList.toggle('is-on', !!on);

  const planner = createJumpPlanner({
    stage,
    style,
    lookAhead,
    onArrive(how) {
      if (how === 'whoosh') {
        setStreaks(true);
        clearTimeout(streakTimer);
        streakTimer = setTimeout(() => setStreaks(false), WHOOSH_STREAKS_MS);
      }
      if (how === 'whoosh' || how === 'burst') onArrive();
    },
    onBurst: setStreaks,
  });

  let destroyed = false;
  let paused = false;
  let latest = null;
  let latestAt = 0;
  let travelShown = 0;
  let raf = 0;
  const info = { frac: 0, pedalledM: 0, moving: false };

  function step(now) {
    if (!latest) return;
    // Ride states arrive a few times a second: carry on at the last speed in between.
    const moving = !paused && latest.speedMps > 0.05 && now - latestAt < STALE_STATE_MS;
    const aheadS = moving ? Math.min(config.PREDICT_MAX_MS, now - latestAt) / 1000 : 0;
    travelShown = Math.max(travelShown, latest.travelM + latest.speedMps * latest.multiplier * aheadS);
    const p = planner.frame(now, travelShown);
    if (!p) { onProgress(null); return; }
    info.frac = p.frac;
    info.pedalledM = latest.distanceM + latest.speedMps * aheadS;
    info.moving = moving;
    onProgress(info);
  }
  function frame() {
    raf = 0;
    if (destroyed) return;
    // One bad frame must not stop the loop.
    try { step(performance.now()); } finally { schedule(); }
  }
  function schedule() {
    if (!raf && !destroyed) raf = requestAnimationFrame(frame);
  }
  schedule();

  return {
    show(state, { snap = false } = {}) {
      if (destroyed) return;
      latest = state;
      latestAt = performance.now();
      if (snap) travelShown = state.travelM;
      planner.onState(state, latestAt, { snap: !!snap });
    },
    setPaused(p) { paused = !!p; },
    /** Loads the next country's first view out of sight, while the ride is held for a question. */
    preload(id, heading) { if (!destroyed) planner.preload(id, heading, performance.now()); },
    /** True once the picture on screen has had time to load and sharpen. */
    isSharp: () => stage.sharp(stage.front, performance.now()),
    /** Switches between the jump styles in place. lengthM (optional) overrides the distance between views. */
    setStyle(id, lengthM) {
      if (destroyed) return;
      setStreaks(false);
      planner.setStyle(id, performance.now(), lengthM);
    },
    destroy() {
      destroyed = true;
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      clearTimeout(streakTimer);
      streaks.remove();
      stage.destroy();
    },
  };
}
