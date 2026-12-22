// Short news over the road: a clue, a finished mile, a message. One at a time,
// newest wins, and it leaves by itself.
import { el, clear } from './dom.js';

export function createClueCard() {
  const root = el('div', { class: 'panel clue', hidden: true, role: 'status' });
  let timer = 0;
  let rank = 0;
  const hide = () => { clearTimeout(timer); root.hidden = true; rank = 0; };
  return {
    root,
    hide,
    /** A card of lower importance does not push out a more important one. */
    show({ icon = '', title = '', text, ms = 6000, importance = 1 }) {
      if (!root.hidden && importance < rank) return;
      clearTimeout(timer);
      rank = importance;
      clear(root);
      root.append(el('span', { class: 'clue-icon', 'aria-hidden': 'true' }, icon),
        el('div', { class: 'clue-words' }, title && el('span', { class: 'clue-title' }, title), el('span', { class: 'clue-text' }, text)));
      root.hidden = false;
      root.classList.remove('is-in');
      void root.offsetWidth;
      root.classList.add('is-in');
      timer = setTimeout(hide, ms);
    },
    destroy: () => clearTimeout(timer),
  };
}
