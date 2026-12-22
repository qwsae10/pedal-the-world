// The little road along the bottom: a rider pedals from left to right towards
// a flag, past posts that each hold a clue. The road markings scroll with real
// pedalling, so something always moves in time with her legs while the picture
// holds still.
import { el } from './dom.js';

const DASH_PERIOD_PX = 60;   // must match the repeat in styles.css
const PX_PER_M = 8;

/** @param {string} vehicle  an emoji that faces left; the bar turns it round */
export function createRoadBar(vehicle = '🚴') {
  const fill = el('div', { class: 'roadbar-fill' });
  const dashes = el('div', { class: 'roadbar-dashes' });
  const rider = el('span', { class: 'roadbar-rider', 'aria-hidden': 'true' }, el('span', {}, vehicle));
  const track = el('div', { class: 'roadbar-track' }, rider);
  const flag = el('span', { class: 'roadbar-flag', 'aria-hidden': 'true' }, '🏁');
  const postsEl = el('div', { class: 'roadbar-posts', 'aria-hidden': 'true' });
  let posts = [];              // [{at, el}] where the clues are, 0..1 along the road
  const root = el('div', {
    class: 'roadbar', role: 'progressbar', 'aria-label': 'Progress to the next view', 'aria-valuemin': 0, 'aria-valuemax': 100,
  }, el('div', { class: 'roadbar-road' }, fill, dashes), postsEl, track, flag);

  let lastFrac = -1;
  let lastMoving = null;
  let lastShift = -1;
  let lastPercent = -1;

  return {
    root,
    /**
     * Cheap enough to call every frame: the page is only touched when something changed.
     * @param {{frac: number, pedalledM: number, moving: boolean}} v
     *   frac 0..1 along the bar; pedalledM is real distance (drives the road markings).
     */
    update({ frac, pedalledM, moving }) {
      const f = Math.min(1, Math.max(0, frac));
      if (Math.abs(f - lastFrac) > 0.0005) {
        lastFrac = f;
        fill.style.transform = `scaleX(${f.toFixed(4)})`;
        track.style.transform = `translateX(${(f * 100).toFixed(2)}%)`;
        for (const p of posts) p.el.classList.toggle('is-passed', f >= p.at);
        const percent = Math.round(f * 100);
        if (percent !== lastPercent) { lastPercent = percent; root.setAttribute('aria-valuenow', String(percent)); }
      }
      if (moving !== lastMoving) { lastMoving = moving; rider.classList.toggle('is-moving', !!moving); }
      const shift = Math.round(((pedalledM * PX_PER_M) % DASH_PERIOD_PX) * 2) / 2;
      if (shift !== lastShift) { lastShift = shift; dashes.style.transform = `translateX(${-shift}px)`; }
    },
    /** A clue waits at each of these points along the road (0..1). */
    setPosts(fracs) {
      posts = fracs.map((at) => ({ at, el: el('span', { class: 'roadbar-post', style: `left: ${(at * 100).toFixed(2)}%` }, '💡') }));
      postsEl.replaceChildren(...posts.map((p) => p.el));
      lastFrac = -1;
    },
    /** A golden stop paints the road gold. */
    setGolden(on) { root.classList.toggle('is-golden', !!on); },
    /** The rider reached the flag. */
    pop() {
      root.classList.remove('is-pop');
      void root.offsetWidth;
      root.classList.add('is-pop');
    },
  };
}
