// The wait before flying on to the next country. Time fills it, and so does
// pedalling, so riding on through an answer gets her there sooner.

const MAX_SPEED_MPS = 10;   // however hard she rides, there is time to read the answer

/**
 * @param {{countdownS: number, pedalM: number}} opts
 *   countdownS: how long it takes with no pedalling. pedalM: the distance that would fill it by itself.
 */
export function createFlyOn({ countdownS, pedalM }) {
  let frac = 0;
  return {
    /** Moves on by dtMs at this speed. Returns {frac 0..1, secondsLeft at this pace, done}. */
    tick(dtMs, speedMps) {
      const speed = Math.min(MAX_SPEED_MPS, Math.max(0, speedMps || 0));
      const perSecond = 1 / countdownS + (pedalM > 0 ? speed / pedalM : 0);
      frac = Math.min(1, frac + (perSecond * Math.max(0, dtMs)) / 1000);
      const done = frac >= 1 - 1e-9;
      return { frac, secondsLeft: done ? 0 : Math.ceil((1 - frac) / perSecond - 1e-9), done };
    },
  };
}
