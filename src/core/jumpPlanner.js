// Jump planner: the ride styles that let the picture jump instead of trying to
// hide that it does. Pure logic: it works through an injected PanoStage (the
// stacked Google panoramas, src/ui/panoStage.js) and takes time as arguments.
//
//   cut    every panorama, plain cut
//   hop    every panorama, cut with a small kick
//   leap   hold one view and drift into it; when the bar fills, whoosh to
//          wherever the rider has got to
//   lapse  hold one view while the bar charges, then flick through a handful
//          of the views passed, like a time-lapse film
//
// One rule shapes all of them: a panorama is only sharp about a second after
// it was asked for, and asking for another sooner cancels it. So every view
// loads in a hidden slot first and is brought forward when it is ready.
import * as defaults from '../config.js';

/** @typedef {import('../contracts.js').RideState} RideState */
/** @typedef {import('../contracts.js').PanoStage} PanoStage */
/** @typedef {import('../contracts.js').JumpPlanner} JumpPlanner */

const SETTLE_MS = 320;       // the last time-lapse view eases back to full size
const SETTLE_EASING = 'cubic-bezier(.2,.8,.2,1)';

/** True for the styles that count down to a next view, so have a progress bar. */
export const styleHasBar = (style) => style === 'leap' || style === 'lapse';

/**
 * @param {Object} deps
 * @param {PanoStage} deps.stage
 * @param {string} [deps.style]  'cut' | 'hop' | 'leap' | 'lapse'
 * @param {object} [deps.config] overrides for the constants in src/config.js
 * @param {(toTravelM: number) => Promise<{id: string, heading: number}|null>} [deps.lookAhead]
 *   where the ride will be by then (RideEngine.lookAhead). With it, Leap loads the next view
 *   as soon as the last one is up, which a slow screen needs.
 * @param {(how: 'cut'|'kick'|'whoosh'|'burst') => void} [deps.onArrive]  a new view is on screen
 * @param {(on: boolean) => void} [deps.onBurst]  a time-lapse burst started or ended
 * @returns {JumpPlanner}
 */
export function createJumpPlanner({ stage, style = 'cut', config = {}, lookAhead = null, onArrive = () => {}, onBurst = () => {} }) {
  const cfg = {
    LEAP_LENGTH_M: defaults.LEAP_LENGTH_M,
    LAPSE_LENGTH_M: defaults.LAPSE_LENGTH_M,
    LAPSE_FRAMES: defaults.LAPSE_FRAMES,
    BURST_STEP_MS: defaults.BURST_STEP_MS,
    BURST_GROW: defaults.BURST_GROW,
    VIEW_DRIFT: defaults.VIEW_DRIFT,
    VIEW_LEAD_MS: defaults.VIEW_LEAD_MS,
    ...config,
  };
  let mode = style;
  /** @type {RideState|null} */
  let latest = null;
  let shown = null;            // {id, travelM}: the view on screen and where the count to the next one starts
  let target = null;           // trail entry loading in the back slot
  let burst = null;            // {nextAt}
  let trail = [];              // panoramas the engine has reached since `shown`
  let frames = [];             // time-lapse: [{slot, entry}] loaded and waiting, in ride order
  let waiting = null;          // id of the next country's first view, loading in the back slot during a question
  let ahead = null;            // Leap: {id, heading} the next view, worked out in advance and loading in the back slot
  let asked = 0;               // counts look-aheads, so an old answer is ignored
  let asking = false;          // one is wanted or on its way, or has been answered, for this view
  let turnKey = null;          // the turn she has picked, which changes the road ahead
  let latestNow = 0;           // time of the latest frame or state
  let marks = 0;               // time-lapse: how many of this charge's frame points have passed

  const roadHeading = (s) => (typeof s.nextHeading === 'number' ? s.nextHeading : s.heading);
  const arrivedAt = (s) => s.travelM - (s.pendingM || 0);
  const tipOf = () => (trail.length ? trail[trail.length - 1] : null);
  const leadM = () => (latest.speedMps * latest.multiplier * cfg.VIEW_LEAD_MS) / 1000;
  const prepare = () => { if (mode === 'lapse') stage.ensure(cfg.LAPSE_FRAMES + 1); };

  function endBurst() {
    if (!burst) return;
    burst = null;
    onBurst(false);
  }

  function forgetAhead() {
    ahead = null;
    asking = false;
    asked++;
  }

  /** Leap: works out the next view and starts loading it, a whole leap early. */
  function loadAhead() {
    asking = true;
    const n = ++asked;
    lookAhead(shown.travelM + cfg.LEAP_LENGTH_M).then((next) => {
      if (n !== asked || !next || target || waiting || stage.busy || mode !== 'leap' || next.id === shown.id) return;
      ahead = next;
      stage.load(stage.back, next.id, next.heading, latestNow);
    }, () => {});
  }

  /** Puts the engine's current panorama on screen straight away. */
  function showHere(state, now) {
    endBurst();
    stage.settle();
    if (waiting === state.pano.id && stage.idOf(stage.back) === waiting) stage.swap();   // loaded out of sight already
    waiting = null;
    forgetAhead();
    stage.load(stage.front, state.pano.id, roadHeading(state), now);
    stage.setScale(1);
    shown = { id: state.pano.id, travelM: arrivedAt(state) };
    target = null;
    trail = [];
    frames = [];
    marks = 0;
  }

  /** legStartM: where the count towards the next view starts (default: where that view is). */
  function arrive(how, legStartM) {
    const t = target;
    target = null;
    forgetAhead();
    shown = { id: t.id, travelM: typeof legStartM === 'number' ? legStartM : t.travelM };
    trail = trail.slice(trail.indexOf(t) + 1);
    if (how === 'whoosh') stage.whoosh();
    else { stage.swap(); if (how === 'kick') stage.kick(); }
    onArrive(how);
  }

  function frameEvery(now, how) {
    const tip = tipOf();
    if (!target && tip) target = tip;
    if (target) {
      // Stay with this one until it shows, even if the rider has moved on: at
      // speed some panoramas are skipped rather than none ever finishing.
      if (stage.idOf(stage.back) !== target.id) stage.load(stage.back, target.id, target.heading, now);
      else if (stage.ready(stage.back, now)) arrive(how);
    } else if (latest.nextPanoId && typeof latest.nextHeading === 'number' && stage.idOf(stage.back) !== latest.nextPanoId) {
      stage.load(stage.back, latest.nextPanoId, latest.nextHeading, now);
    }
    return null;
  }

  function frameLeap(now, since, travelM) {
    const lengthM = cfg.LEAP_LENGTH_M;
    const tip = tipOf();
    if (lookAhead && !asking && !target && !stage.busy) loadAhead();
    if (!target && ahead) {
      // She is riding towards the view worked out in advance. If she has not come to it soon
      // after the flag, the road went another way: load where she is instead.
      if (since >= lengthM) target = trail.find((t) => t.id === ahead.id) || null;
      if (!target && since >= lengthM * 1.15) ahead = null;
    }
    if (!target && !ahead && !stage.busy && tip && since >= lengthM - leadM()) {
      target = tip;
      stage.load(stage.back, tip.id, tip.heading, now);
    }
    // Wait for the rider to reach the flag, then count the next leg from here.
    if (target && !stage.busy && since >= lengthM && stage.ready(stage.back, now)) {
      arrive('whoosh', travelM);
      return { frac: 0 };
    }
    if (!stage.busy) stage.setScale(1 + cfg.VIEW_DRIFT * Math.min(1, since / lengthM));
    return { frac: Math.min(1, since / lengthM) };
  }

  function frameLapse(now, since, travelM) {
    const lengthM = cfg.LAPSE_LENGTH_M;
    if (burst) {
      if (now >= burst.nextAt) {
        const f = frames.shift();
        if (f) {
          stage.show(f.slot);
          // Each view keeps growing, so the burst reads as a rush forward; the last one settles.
          if (frames.length === 0) stage.surge(f.slot, cfg.BURST_GROW, 1, SETTLE_MS, SETTLE_EASING);
          else stage.surge(f.slot, 1, cfg.BURST_GROW, cfg.BURST_STEP_MS * 1.3);
          shown = { id: f.entry.id, travelM: f.entry.travelM };
          trail = trail.slice(trail.indexOf(f.entry) + 1);
          burst.nextAt = now + cfg.BURST_STEP_MS;
        } else {
          endBurst();
          shown.travelM = travelM;   // the next charge starts from here
          marks = 0;
          onArrive('burst');
        }
      }
      return { frac: 1 };
    }

    // On the way, keep one view from each stretch of the charge, loaded out of sight.
    const lead = leadM();
    const tip = tipOf();
    while (marks < cfg.LAPSE_FRAMES && since >= ((marks + 1) * lengthM) / cfg.LAPSE_FRAMES - lead) {
      marks++;
      const have = frames.length ? frames[frames.length - 1].entry : null;
      if (!tip || tip === have) continue;
      const used = new Set(frames.map((f) => f.slot));
      let slot = 0;
      while (slot === stage.front || used.has(slot)) slot++;
      stage.load(slot, tip.id, tip.heading, now);
      frames.push({ slot, entry: tip });
    }
    if (since >= lengthM && marks >= cfg.LAPSE_FRAMES) {
      if (frames.length >= 2) {
        if (frames.every((f) => stage.ready(f.slot, now))) {
          burst = { nextAt: now };
          onBurst(true);
        }
        return { frac: 1 };
      }
      // Too few views to flick through (a very short charge): charge again from here.
      marks = 0;
      frames = [];
      shown.travelM = travelM;
      return { frac: 0 };
    }
    stage.setScale(1 + cfg.VIEW_DRIFT * Math.min(1, since / lengthM));
    return { frac: Math.min(1, since / lengthM) };
  }

  prepare();

  return {
    onState(state, nowMs, { snap = false } = {}) {
      latestNow = nowMs;
      if (snap || !shown) { latest = state; showHere(state, nowMs); return; }
      if (waiting) { waiting = null; forgetAhead(); }   // she is riding this road again, so the back slot is needed for it
      const last = trail.length ? trail[trail.length - 1].id : shown.id;
      if (state.moved && state.pano.id !== last) {
        trail.push({ id: state.pano.id, heading: roadHeading(state), travelM: arrivedAt(state) });
        if (trail.length > 300) trail.shift();
      }
      const turn = state.chosenTurnId || null;
      if (turn !== turnKey) {
        // A new turn picked: the view worked out in advance may be down the wrong road.
        if (turn && !target) forgetAhead();
        turnKey = turn;
      }
      latest = state;
    },

    frame(nowMs, travelM) {
      latestNow = nowMs;
      if (!latest || !shown) return null;
      const since = Math.max(0, travelM - shown.travelM);
      if (waiting) return styleHasBar(mode) ? { frac: Math.min(1, since / cfg[mode === 'lapse' ? 'LAPSE_LENGTH_M' : 'LEAP_LENGTH_M']) } : null;
      if (mode === 'leap') return frameLeap(nowMs, since, travelM);
      if (mode === 'lapse') return frameLapse(nowMs, since, travelM);
      return frameEvery(nowMs, mode === 'hop' ? 'kick' : 'cut');
    },

    /** While the ride is held for a question: loads the next country's first view out of sight. */
    preload(id, heading, nowMs) {
      if (!shown) return;
      endBurst();
      stage.settle();
      forgetAhead();
      target = null;
      frames = frames.filter((f) => f.slot !== stage.back);
      waiting = id;
      stage.load(stage.back, id, heading, nowMs);
    },

    setStyle(nextStyle, nowMs, lengthM) {
      mode = nextStyle;
      if (lengthM > 0) cfg[mode === 'lapse' ? 'LAPSE_LENGTH_M' : 'LEAP_LENGTH_M'] = lengthM;
      prepare();
      // Start the new style from where the rider is now.
      if (latest && shown) showHere(latest, nowMs);
    },
  };
}
