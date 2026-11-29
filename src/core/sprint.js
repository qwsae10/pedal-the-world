// Sprint zones: an optional extra. Now and then during a ride the game calls
// "Sprint!" and for a short while the rider tries to hold a target speed for
// bonus points. The target is a fixed speed set by hand in settings, nothing is
// learned from past rides, and a missed sprint costs nothing.
//
// Pure logic: the screen feeds it the ride's running totals (riding time and
// metres pedalled). Both stand still while the ride is paused or a question is
// up, so a sprint freezes on its own then.

export const SPRINT_DEFAULTS = {
  gapMinMs: 180000,
  gapMaxMs: 360000,
  readyMs: 5000,
  sprintMs: 20000,
  resultMs: 5000,
  targetMps: 5.4, // about 12 mph
  bonusPoints: 150,
};

/** @typedef {'idle'|'ready'|'sprinting'|'result'} SprintPhase */

/**
 * @typedef {Object} SprintConfig
 * @property {number} [gapMinMs]   shortest riding time between sprints
 * @property {number} [gapMaxMs]   longest riding time between sprints
 * @property {number} [readyMs]    "get ready" warning before a sprint
 * @property {number} [sprintMs]   length of a sprint
 * @property {number} [resultMs]   how long the result stays up
 * @property {number} [targetMps]  average speed needed to win a sprint
 * @property {number} [bonusPoints] points for a won sprint
 */

/**
 * @typedef {Object} SprintState
 * @property {SprintPhase} phase
 * @property {boolean} enabled
 * @property {number} remainingMs  time left in this phase; in 'idle', until the next sprint is due
 * @property {number} progress     0..1 through the current sprint, 0 outside one
 * @property {number} targetMps
 * @property {number} averageMps   average so far while sprinting, the final one in 'result', else 0
 * @property {boolean|null} success true/false in 'result', null otherwise
 * @property {number} bonusPoints  what this sprint earned, shown in 'result'; 0 otherwise
 * @property {number} totalBonus   bonus points over the whole ride
 * @property {number} sprintsDone  sprints that ran to the end
 * @property {number} sprintsWon
 */

/**
 * @typedef {Object} SprintTotals
 * @property {number} elapsedMs   riding time so far (pauses and questions excluded)
 * @property {number} pedalledM   metres really pedalled so far
 * @property {boolean} canSprint  false when a sprint must not start now; a running one carries on
 */

/**
 * @typedef {Object} SprintPlanner
 * @property {(totals: SprintTotals) => void} update
 * @property {() => SprintState} getState
 * @property {(listener: (state: SprintState) => void) => () => void} onState
 * @property {(on: boolean) => void} setEnabled
 */

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const atLeast = (v, min, fallback) => (isNum(v) && v >= min ? v : fallback);

/** @param {SprintConfig} c */
function resolveConfig(c) {
  const d = SPRINT_DEFAULTS;
  const gapMinMs = atLeast(c.gapMinMs, 0, d.gapMinMs);
  return {
    gapMinMs,
    // A max below the min means no spread: every gap is the min.
    gapMaxMs: Math.max(gapMinMs, atLeast(c.gapMaxMs, 0, d.gapMaxMs)),
    readyMs: atLeast(c.readyMs, 0, d.readyMs),
    // The average speed divides by this, so it must be above zero.
    sprintMs: isNum(c.sprintMs) && c.sprintMs > 0 ? c.sprintMs : d.sprintMs,
    resultMs: atLeast(c.resultMs, 0, d.resultMs),
    // A target of 0 would pay out for sitting still, so treat it as unset.
    targetMps: isNum(c.targetMps) && c.targetMps > 0 ? c.targetMps : d.targetMps,
    bonusPoints: Math.round(atLeast(c.bonusPoints, 0, d.bonusPoints)),
  };
}

/**
 * @param {Object} deps
 * @param {() => number} deps.rng
 * @param {boolean} [deps.enabled]
 * @param {SprintConfig} [deps.config] overrides for SPRINT_DEFAULTS
 * @returns {SprintPlanner}
 */
export function createSprintPlanner({ rng, enabled = true, config = {} }) {
  const cfg = resolveConfig(config || {});
  const listeners = new Set();

  let on = !!enabled;
  let phase = /** @type {SprintPhase} */ ('idle');

  // Totals at the last two updates, so a boundary crossed between updates can
  // be placed fairly by interpolating the distance.
  let haveTotals = false;
  let prevMs = 0;
  let prevM = 0;
  let curMs = 0;
  let curM = 0;
  let clock = 0;          // the riding time snapshots describe

  let gapMs = 0;
  let dueAt = null;       // null until the gap is anchored to a riding time
  let held = false;       // the gap is over but canSprint said no
  let phaseStart = 0;
  let startM = 0;         // metres pedalled when the sprint began
  let average = 0;
  let success = null;
  let earned = 0;
  let totalBonus = 0;
  let sprintsDone = 0;
  let sprintsWon = 0;

  /** Draws a fresh gap; with no anchor it starts counting at the next update. */
  function scheduleGap(anchor) {
    const r = Number(rng());
    const f = r > 0 ? Math.min(r, 1) : 0;
    gapMs = Math.round(cfg.gapMinMs + f * (cfg.gapMaxMs - cfg.gapMinMs));
    dueAt = anchor === null ? null : anchor + gapMs;
    held = false;
  }

  function pedalledAt(t) {
    if (t >= curMs) return curM;
    if (t <= prevMs) return prevM;
    return prevM + ((curM - prevM) * (t - prevMs)) / (curMs - prevMs);
  }

  /** @returns {SprintState} */
  function snapshot() {
    let remainingMs = 0;
    let progress = 0;
    let averageMps = 0;
    if (on) {
      if (phase === 'idle') {
        remainingMs = dueAt === null ? gapMs : Math.max(0, dueAt - clock);
      } else if (phase === 'ready') {
        remainingMs = Math.max(0, phaseStart + cfg.readyMs - clock);
      } else if (phase === 'sprinting') {
        const doneMs = Math.min(cfg.sprintMs, Math.max(0, clock - phaseStart));
        remainingMs = cfg.sprintMs - doneMs;
        progress = doneMs / cfg.sprintMs;
        averageMps = doneMs > 0 ? (pedalledAt(phaseStart + doneMs) - startM) / (doneMs / 1000) : 0;
      } else {
        remainingMs = Math.max(0, phaseStart + cfg.resultMs - clock);
        averageMps = average;
      }
    }
    return {
      phase,
      enabled: on,
      remainingMs,
      progress,
      targetMps: cfg.targetMps,
      averageMps,
      success: phase === 'result' ? success : null,
      bonusPoints: phase === 'result' ? earned : 0,
      totalBonus,
      sprintsDone,
      sprintsWon,
    };
  }
  const emit = () => { const st = snapshot(); for (const l of [...listeners]) l(st); };

  if (on) scheduleGap(null);

  return {
    getState: snapshot,

    onState(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    update(totals) {
      if (!on) return;
      const t = totals || /** @type {SprintTotals} */ ({});
      if (!haveTotals) {
        // Nothing to measure from until both totals have been seen once.
        if (!isNum(t.elapsedMs) || !isNum(t.pedalledM)) return;
        haveTotals = true;
        prevMs = curMs = t.elapsedMs;
        prevM = curM = t.pedalledM;
      } else {
        prevMs = curMs;
        prevM = curM;
        // Totals only go up; a step back or a bad value is ignored.
        if (isNum(t.elapsedMs) && t.elapsedMs > curMs) curMs = t.elapsedMs;
        if (isNum(t.pedalledM) && t.pedalledM > curM) curM = t.pedalledM;
      }
      const canSprint = t.canSprint !== false;
      if (dueAt === null) dueAt = curMs + gapMs;

      // A long gap between updates can cross several boundaries. Each phase
      // passed through is still reported, at the moment it began, so the
      // screen never misses a result.
      let enteredAt = null;
      const moveTo = (next, at) => {
        if (enteredAt !== null) { clock = enteredAt; emit(); }
        phase = next;
        phaseStart = at;
        enteredAt = at;
      };
      for (;;) {
        if (phase === 'idle') {
          if (curMs < dueAt) break;
          if (!canSprint) { held = true; break; }
          // After a hold we only know it became allowed by now.
          moveTo('ready', held ? curMs : dueAt);
          held = false;
        } else if (phase === 'ready') {
          const end = phaseStart + cfg.readyMs;
          if (curMs < end) break;
          moveTo('sprinting', end);
          startM = pedalledAt(end);
        } else if (phase === 'sprinting') {
          const end = phaseStart + cfg.sprintMs;
          if (curMs < end) break;
          moveTo('result', end);
          average = (pedalledAt(end) - startM) / (cfg.sprintMs / 1000);
          // A hair of slack so exactly on target counts despite rounding.
          success = average + 1e-9 >= cfg.targetMps;
          earned = success ? cfg.bonusPoints : 0;
          totalBonus += earned;
          sprintsDone++;
          if (success) sprintsWon++;
        } else {
          const end = phaseStart + cfg.resultMs;
          if (curMs < end) break;
          moveTo('idle', end);
          average = 0;
          success = null;
          earned = 0;
          scheduleGap(end);
        }
      }
      clock = curMs;
      if (enteredAt !== null || phase === 'ready' || phase === 'sprinting') emit();
    },

    setEnabled(next) {
      const want = !!next;
      if (want === on) return;
      on = want;
      // Switching off drops any sprint in hand with no bonus; points already
      // shown in a result stay earned.
      phase = 'idle';
      average = 0;
      success = null;
      earned = 0;
      if (on) scheduleGap(null);
      else { dueAt = null; held = false; }
      emit();
    },
  };
}
