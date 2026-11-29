// The "Bike sensor" part of Settings: find the bike's Bluetooth pedal sensor,
// connect to it, and see that it is reading.
import { el, button } from './dom.js';
import { formatSpeed, speedUnitLabel } from './format.js';

/**
 * @param {ReturnType<import('./bikeSensor.js').createBikeSensor>} sensor
 * @param {() => string} units  the rider's units now
 */
export function createSensorPanel(sensor, units) {
  const body = el('div', { class: 'sensor-body' });
  const root = el('section', { class: 'panel setting-group' }, el('h2', { class: 'setting-group-title' }, 'Bike sensor'), body);
  let live = null;

  function render() {
    const s = sensor.getState();
    const line = (text) => el('p', { class: 'setting-text sensor-line' }, text);
    live = null;
    if (s.state === 'unavailable') {
      body.replaceChildren(line('This browser cannot talk to a bike sensor, so the on-screen test pedals stand in. '
        + 'The Android app, or Chrome, can connect a Bluetooth pedal sensor here.'));
    } else if (s.state === 'connected') {
      live = el('p', { class: 'sensor-live', role: 'status' });
      body.replaceChildren(
        el('p', { class: 'sensor-ok' }, `✓ Connected to ${s.deviceName || 'the bike'}`), live,
        el('div', { class: 'btn-row' }, button('Disconnect', () => sensor.disconnect())));
      tick();
    } else if (s.state === 'connecting') {
      body.replaceChildren(
        el('p', { class: 'busy-text' }, el('span', { class: 'spinner', 'aria-hidden': 'true' }), `Connecting to ${s.deviceName || 'the bike'}…`),
        el('div', { class: 'btn-row' }, button('Stop', () => sensor.disconnect())));
    } else if (s.state === 'scanning') {
      const found = s.devices.map((d) => button(d.name, () => sensor.connect(d.id), { cls: 'choice' }));
      body.replaceChildren(
        el('p', { class: 'busy-text' }, el('span', { class: 'spinner', 'aria-hidden': 'true' }), 'Looking for a bike. Turn the pedals to wake it.'),
        found.length > 0 && el('div', { class: 'setting-choices sensor-found' }, found),
        sensor.kind === 'app' && el('div', { class: 'btn-row' }, button('Stop looking', () => sensor.stopScan())));
    } else {
      body.replaceChildren(
        s.state === 'error' ? el('p', { class: 'sensor-error', role: 'status' }, s.message || 'Something went wrong with the bike sensor.')
          : line('Connect the bike so real pedalling moves you. Until then, the test pedals do it.'),
        el('div', { class: 'btn-row' },
          button(s.state === 'error' ? 'Look again' : 'Find my bike', () => sensor.scan(), { cls: 'primary' }),
          // The app keeps retrying a sensor it could not reach; this makes it give that one up.
          s.state === 'error' && sensor.kind === 'app' && button('Stop trying', () => sensor.disconnect())));
    }
  }
  function tick() {
    if (!live) return;
    const r = sensor.getState().reading;
    const u = units();
    live.textContent = `${formatSpeed(r.speedMps, u)} ${speedUnitLabel(u)}${r.cadenceRpm != null ? ` · ${Math.round(r.cadenceRpm)} pedal turns a minute` : ''}`;
  }

  const off = sensor.onChange(render);
  const timer = setInterval(tick, 500);
  render();
  return { root, destroy() { off(); clearInterval(timer); } };
}
