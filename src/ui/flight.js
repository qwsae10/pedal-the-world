// The flight between countries: a plane crosses the sky while the next place
// loads behind it, so she never looks at a black or half-drawn picture.
import { el, button, clear } from './dom.js';

export function createFlight() {
  const title = el('p', { class: 'flight-title', role: 'status' });
  const sub = el('p', { class: 'flight-sub' });
  const buttons = el('div', { class: 'btn-row' });
  const root = el('div', { class: 'flight', hidden: true },
    el('div', { class: 'flight-clouds', 'aria-hidden': 'true' }, [1, 2, 3, 4, 5].map((n) => el('i', { class: `cloud cloud-${n}` }))),
    el('div', { class: 'flight-plane', 'aria-hidden': 'true' }),
    el('div', { class: 'flight-words' }, title, sub, buttons));
  root.querySelector('.flight-plane').innerHTML = '<svg viewBox="0 0 120 60" width="100%" height="100%"><path d="M6 34 L22 30 L10 10 L20 10 L44 28 L84 25 C104 23 116 28 116 33 C116 38 104 41 84 40 L62 40 L38 58 L28 58 L40 40 L22 39 Z" fill="#fff"/><path d="M84 27 C98 25 110 28 113 32 L86 32 Z" fill="#ff8a4c"/></svg>';

  return {
    root,
    show(text, detail = '') {
      title.textContent = text;
      sub.textContent = detail;
      clear(buttons);
      root.hidden = false;
      root.classList.remove('is-landing');
    },
    /** @param {string} detail @param {() => void} [onGiveUp]  adds a way out */
    trouble(detail, onGiveUp) {
      sub.textContent = detail;
      if (onGiveUp && !buttons.firstChild) buttons.append(button('End ride', onGiveUp));
    },
    hide() {
      if (root.hidden) return;
      root.classList.add('is-landing');
      setTimeout(() => { if (root.classList.contains('is-landing')) root.hidden = true; }, 350);
    },
  };
}
