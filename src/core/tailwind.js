// The tailwind: pedalling fills it, and when it is full the wind gives her
// something. It is measured against her own usual pace, never a set speed:
// a little faster than usual fills it a good deal sooner. Resting costs nothing;
// it waits where it was, and carries over from one country to the next.
const SETTLE_M = 700;      // her usual pace follows what she does over about this far
const FASTEST = 2;         // however hard she sprints, it fills at most this much faster
const STILL_MPS = 0.5;

/**
 * @param {{fillM: number, usualMps?: number}} o
 *   fillM: how far it takes at her usual pace. usualMps: her pace on earlier rides, if known.
 */
export function createTailwind({ fillM, usualMps = 0 }) {
  let usual = usualMps > STILL_MPS ? usualMps : 0;
  let frac = 0;
  return {
    /** She pedalled this far at this speed. @returns {boolean} true when it has just filled up; it then starts again */
    ride(metres, speedMps) {
      if (!(metres > 0) || !(speedMps > STILL_MPS)) return false;
      if (!usual) usual = speedMps;
      frac += (metres / fillM) * Math.min(FASTEST, (speedMps / usual) ** 2);
      usual += (speedMps - usual) * Math.min(1, metres / SETTLE_M);
      if (frac < 1) return false;
      frac -= 1;
      return true;
    },
    /** How full it is, 0..1. */
    level: () => frac,
  };
}
