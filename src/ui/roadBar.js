// The little road along the bottom, for the styles that count down to a next
// view: a rider pedals from left to right towards a flag. The road markings
// scroll with real pedalling, so something always moves in time with her legs
// while the picture holds still.
import { el } from './dom.js';

const DASH_PERIOD_PX = 60;   // must match the repeat in styles.css
const PX_PER_M = 8;

export function createRoadBar() {
  const fill = el('div', { class: 'roadbar-fill' });
  const dashes = el('div', { class: 'roadbar-dashes' });
  const rider = el('span', { class: 'roadbar-rider', 'aria-hidden': 'true' }, el('span', {}, '🚴'));
  const track = el('div', { class: 'roadbar-track' }, rider);
  const flag = el('span', { class: 'roadbar-flag', 'aria-hidden': 'true' }, '🏁');
  const marksEl = el('div', { class: 'roadbar-marks', 'aria-hidden': 'true' });
  let marks = [];              // [{at, el}] points along the road worth marking
  const root = el('div', {
    class: 'roadbar', role: 'progressbar', 'aria-label': 'Progress to the next view', 'aria-valuemin': 0, 'aria-valuemax': 100,
  }, fill, dashes, marksEl, track, flag);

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
        for (const m of marks) m.el.classList.toggle('is-passed', f >= m.at);
        const percent = Math.round(f * 100);
        if (percent !== lastPercent) { lastPercent = percent; root.setAttribute('aria-valuenow', String(percent)); }
      }
      if (moving !== lastMoving) { lastMoving = moving; rider.classList.toggle('is-moving', !!moving); }
      const shift = Math.round(((pedalledM * PX_PER_M) % DASH_PERIOD_PX) * 2) / 2;
      if (shift !== lastShift) { lastShift = shift; dashes.style.transform = `translateX(${-shift}px)`; }
    },
    /** Small posts along the road at these fractions (0..1), e.g. where a wrong choice drops away. */
    setMarks(fracs) {
      marksEl.replaceChildren();
      marks = fracs.map((at) => {
        const m = el('span', { class: 'roadbar-mark' });
        m.style.left = `${(at * 100).toFixed(2)}%`;
        marksEl.append(m);
        return { at, el: m };
      });
      lastFrac = -1;
    },
    /** The rider reached the flag. */
    pop() {
      root.classList.remove('is-pop');
      void root.offsetWidth;
      root.classList.add('is-pop');
    },
  };
}
