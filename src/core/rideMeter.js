// The ride's distance and clock. Both count whenever she pedals, wherever the
// game has got to, and the clock waits when she rests.
import { MAX_PLAUSIBLE_SPEED_MPS, MAX_TICK_GAP_MS } from '../config.js';

const REST_AFTER_MS = 3000;   // a breather shorter than this still counts as riding

export function createRideMeter() {
  let pedalledM = 0;
  let elapsedMs = 0;
  let lastAt = null;
  let pedalledAt = -Infinity;

  return {
    /** Feed often with the speed now. @returns {{pedalledM: number, elapsedMs: number}} */
    tick(speedMps, now) {
      const gap = lastAt === null ? 0 : now - lastAt;
      const dt = gap > 0 && gap <= MAX_TICK_GAP_MS ? gap : 0;   // a longer gap was a pause
      const v = speedMps > 0 ? Math.min(speedMps, MAX_PLAUSIBLE_SPEED_MPS) : 0;
      lastAt = now;
      if (v > 0.05) pedalledAt = now;
      pedalledM += (v * dt) / 1000;
      if (now - pedalledAt < REST_AFTER_MS) elapsedMs += dt;
      return { pedalledM, elapsedMs };
    },
    /** She paused the ride: the time until the next tick does not count. */
    pause() { lastAt = null; pedalledAt = -Infinity; },
    totals: () => ({ pedalledM, elapsedMs }),
  };
}
