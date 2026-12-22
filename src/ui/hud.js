// The numbers during a ride: speed, big, and the time. Everything else waits for the end.
import { el } from './dom.js';
import { formatSpeed, formatDistance, formatDuration, speedUnitLabel, distanceUnitLabel } from './format.js';

/** @param {string} units @param {{timeLabel?: string, showDistance?: boolean}} [opts] */
export function createHud(units, { timeLabel = 'Time', showDistance = false } = {}) {
  const tile = (label, unit, cls) => {
    const value = el('span', { class: 'hud-value' }, '0');
    return { root: el('div', { class: `hud-tile ${cls}` }, el('div', { class: 'hud-row' }, value, unit && el('span', { class: 'hud-unit' }, unit)), el('span', { class: 'hud-label' }, label)), value, text: '0' };
  };
  const speed = tile('Speed', speedUnitLabel(units), 'hud-main');
  const distance = tile('Distance', distanceUnitLabel(units), 'hud-minor');
  const time = tile(timeLabel, '', 'hud-minor');
  const root = el('div', { class: 'panel hud', role: 'group', 'aria-label': 'Ride numbers' }, speed.root,
    el('div', { class: 'hud-side' }, showDistance && distance.root, time.root));
  const set = (t, text) => { if (t.text !== text) { t.text = text; t.value.textContent = text; } };

  return {
    root,
    /** Speed in m/s, distance in metres, and the time to show in ms (elapsed, or left on the clock). */
    update({ speedMps, distanceM, elapsedMs }) {
      // Called many times a second: only touch the page when a number changes.
      set(speed, formatSpeed(speedMps, units));
      set(distance, formatDistance(distanceM, units));
      set(time, formatDuration(elapsedMs));
    },
  };
}
