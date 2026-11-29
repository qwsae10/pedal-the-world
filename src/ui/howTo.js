// "How to play": three cards, shown to each rider once and from the menu.
import { el, button, clear } from './dom.js';

const CARDS = [
  { icon: '🚴', title: 'Pedal to ride', text: 'You are dropped on a road somewhere in the world. The little rider along the bottom shows how far it is to the next question.' },
  { icon: '🌍', title: 'Guess the country', text: 'Wrong answers drop away as you pedal, so the question gets easier. Think you know already? Tap "I know it!" for more points.' },
  { icon: '✈️', title: 'Fly on, or stay a while', text: 'After each answer you fly to a new country. Like the road you are on? Tap "Stay here". Every pedal stroke scores.' },
];

/** @param {() => void} onDone  called when she has been through the cards */
export function createHowTo(onDone = () => {}) {
  const panel = el('div', { class: 'panel overlay-panel howto' });
  const root = el('div', { class: 'overlay overlay-dim', hidden: true }, panel);

  function card(i) {
    const c = CARDS[i];
    const last = i === CARDS.length - 1;
    const next = button(last ? "Let's ride" : 'Next', () => { if (last) { root.hidden = true; onDone(); } else card(i + 1); }, { cls: 'primary' });
    clear(panel);
    panel.append(
      el('div', { class: 'howto-icon', 'aria-hidden': 'true' }, c.icon),
      el('h2', {}, c.title),
      el('p', { class: 'howto-text' }, c.text),
      el('p', { class: 'muted-line' }, `${i + 1} of ${CARDS.length}`),
      el('div', { class: 'btn-row' }, i > 0 && button('Back', () => card(i - 1)), next));
    next.focus({ preventScroll: true });
  }

  return {
    root,
    show() { root.hidden = false; card(0); },
  };
}
