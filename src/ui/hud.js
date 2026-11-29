// Speed, distance and time, always visible during a ride.
import { el } from './dom.js';
import { formatSpeed, formatDistance, formatDuration, speedUnitLabel, distanceUnitLabel } from './format.js';

/** @param {string} units @param {{timeLabel?: string}} [opts] */
export function createHud(units, { timeLabel = 'Time' } = {}) {
  const tile = (label, unit, cls) => {
    const value = el('span', { class: 'hud-value' }, '0');
    const unitEl = el('span', { class: 'hud-unit' }, unit);
    return { root: el('div', { class: `hud-tile ${cls}` }, el('span', { class: 'hud-label' }, label), el('div', { class: 'hud-row' }, value, unitEl)), value };
  };
  const speed = tile('Speed', speedUnitLabel(units), 'hud-main');
  const distance = tile('Distance', distanceUnitLabel(units), 'hud-minor');
  const time = tile(timeLabel, '', 'hud-minor');
  time.value.textContent = '0:00';
  const root = el('div', { class: 'panel hud', role: 'group', 'aria-label': 'Ride numbers' }, speed.root, el('div', { class: 'hud-side' }, distance.root, time.root));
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
