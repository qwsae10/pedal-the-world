// What the posts along the road say. The first clue helps, the second nearly tells.
import facts from '../data/facts.js';

/** @param {{code: string}} country @returns {Array<{icon: string, text: string}>} in the order they are given */
export function cluesFor({ code }) {
  const f = facts[code];
  const speak = `${f.hello ? `“${f.hello}!” People` : 'People'} here speak ${f.speaks}${f.left ? ', and drive on the left' : ''}.`;
  return [{ icon: '💬', text: speak }, { icon: '⭐', text: `Famous for ${f.famous}.` }];
}
