// Clues: a country's three pieces of trivia (src/data/clues.js). The light bulbs
// along the road give two, the more telling one last; the third is there to be
// earned by pedalling. Coming back to a country can deal them differently.
import clues from '../data/clues.js';

/**
 * @param {{code: string}} country
 * @param {() => number} [rng]
 * @returns {{posts: Array<{icon: string, text: string}>, bonus: {icon: string, text: string}}}
 *   posts: in the order they are given
 */
export function cluesFor({ code }, rng = Math.random) {
  const kept = Math.floor(rng() * clues[code].length);
  return {
    posts: clues[code].filter((text, i) => i !== kept).map((text) => ({ icon: '💡', text })),
    bonus: { icon: '💨', text: clues[code][kept] },
  };
}
