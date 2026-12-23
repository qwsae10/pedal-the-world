// Her traveller level, as a bar on the way to the next one.
import { el } from './dom.js';
import { formatWhole } from './format.js';
import { travellerLevel } from '../core/traveller.js';

/**
 * @param {number} points          every point she has scored
 * @param {number} [before]        what it was before this ride: the bar grows from there
 */
export function createLevelBar(points, before = points) {
  const now = travellerLevel(points);
  const was = travellerLevel(before);
  const from = was.number === now.number ? was.frac : 0;
  const fill = el('span', { class: 'level-fill', style: `transform: scaleX(${from.toFixed(3)})` });
  if (points !== before) setTimeout(() => { fill.style.transform = `scaleX(${now.frac.toFixed(3)})`; }, 700);
  return el('span', { class: 'level' },
    el('span', { class: 'level-vehicle', 'aria-hidden': 'true' }, now.vehicle),
    el('span', { class: 'level-middle' },
      el('span', { class: 'level-words' }, el('b', {}, now.name), el('span', { class: 'level-next' }, `${formatWhole(Math.ceil(now.toNext))} to ${now.next.name}`)),
      el('span', { class: 'level-bar' }, fill)),
    el('span', { class: 'level-vehicle is-next', 'aria-hidden': 'true' }, now.next.vehicle));
}
