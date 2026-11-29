// The picture during a ride, in whichever ride style is chosen. Glide is the
// Street View view driven by the glide planner; every other style is the jump view.
import { createStreetView } from './streetView.js';
import { createJumpView } from './jumpView.js';

const kindOf = (style) => (style === 'glide' ? 'glide' : 'jump');

/**
 * @param {typeof google.maps} maps
 * @param {HTMLElement} container
 * @param {string} style  an id from config.RIDE_STYLES
 * @param {Object} [opts]
 * @param {(info: {frac: number, pedalledM: number, moving: boolean}|null) => void} [opts.onProgress]
 *   Progress to the next view, every frame; null when the style has none.
 * @param {() => void} [opts.onArrive]  the rider reached the flag
 */
export function createRideView(maps, container, style, { onProgress = () => {}, onArrive = () => {} } = {}) {
  let kind = null;
  let view = null;
  let last = null;
  let paused = false;

  function build() {
    kind = kindOf(style);
    if (kind === 'glide') {
      const sv = createStreetView(maps, container);
      view = {
        show: sv.show,
        setPaused: sv.setPaused,
        setStyle() {},
        destroy() { sv.destroy(); container.replaceChildren(); },
      };
      onProgress(null);
    } else {
      view = createJumpView(maps, container, { style, onProgress, onArrive });
    }
  }
  build();

  return {
    get style() { return style; },
    /** Follows a ride state. snap = a new place: show it at once. */
    show(state, opts) { last = state; view.show(state, opts); },
    setPaused(p) { paused = !!p; view.setPaused(paused); },
    /** Changes style mid-ride, carrying on from where the rider is. */
    setStyle(next, lengthM) {
      style = next;
      if (kindOf(next) === kind) { view.setStyle(next, lengthM); return; }
      view.destroy();
      build();
      view.setPaused(paused);
      if (last) view.show(last, { snap: true });
    },
    destroy() { view.destroy(); },
  };
}
