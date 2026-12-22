// What the light bulbs along the road say: two of the country's three pieces of
// trivia, the more telling one last. Coming back to a country can bring a new one.
import clues from '../data/clues.js';

/**
 * @param {{code: string}} country
 * @param {() => number} [rng]
 * @returns {Array<{icon: string, text: string}>} in the order they are given
 */
export function cluesFor({ code }, rng = Math.random) {
  const leftOut = Math.floor(rng() * clues[code].length);
  return clues[code].filter((text, i) => i !== leftOut).map((text) => ({ icon: '💡', text }));
}
