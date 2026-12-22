// Traveller levels: every point she has ever scored counts towards the next
// one, and each level has a new thing to ride along the road bar. Nothing is
// ever taken away. Emoji face left and are mirrored on the bar, and all of them
// exist on Android 8.
const LEVELS = [
  [0, 'Day-Tripper', '🚴'],
  [800, 'Weekender', '🛵'],
  [2500, 'Backpacker', '🐎'],
  [6000, 'Wanderer', '🚂'],
  [12000, 'Explorer', '🐪'],
  [20000, 'Adventurer', '🐘'],
  [32000, 'Voyager', '⛵'],
  [50000, 'Globetrotter', '🚁'],
  [75000, 'World Citizen', '🐉'],
  [110000, 'Legend', '🛸'],
];
const BEYOND = 40000;   // each star after Legend

/**
 * @param {number} points  every point she has scored
 * @returns {{number: number, name: string, vehicle: string, toNext: number, frac: number, next: {name: string, vehicle: string}}}
 *   number counts from 1. toNext: points still needed. frac: how far through this level, 0..1.
 */
export function travellerLevel(points) {
  const p = Math.max(0, points || 0);
  const last = LEVELS.length - 1;
  const stars = Math.max(0, Math.floor((p - LEVELS[last][0]) / BEYOND));
  let i = last;
  while (p < LEVELS[i][0]) i--;
  const at = (n) => {
    const [, name, vehicle] = LEVELS[Math.min(n, last)];
    return { name: n > last ? `${name} ${'★'.repeat(Math.min(5, n - last))}` : name, vehicle };
  };
  const index = i + stars;
  const from = LEVELS[i][0] + stars * BEYOND;
  const to = i < last ? LEVELS[i + 1][0] : from + BEYOND;
  return { number: index + 1, ...at(index), toNext: to - p, frac: (p - from) / (to - from), next: at(index + 1) };
}
