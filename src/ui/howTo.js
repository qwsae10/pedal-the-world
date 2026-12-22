// "How to play": three cards, shown to each rider once and from the menu.
import { el, button, clear } from './dom.js';

const CARDS = [
  { icon: '🌍', title: 'You could be anywhere', text: 'You land on a road somewhere in the world. Pedal, look around, and work out which country it is.' },
  { icon: '💡', title: 'Pedal for clues', text: 'Every light bulb you ride past gives you a clue. At the flag, pick your country. Know it already? Tap "I know it!" for more points.' },
  { icon: '📮', title: 'Collect the world', text: 'Every country you get right goes in your passport. Then you fly on to the next one.' },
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
