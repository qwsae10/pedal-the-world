// Where a ride's speed comes from: the bike's sensor, or on-screen test pedals
// where there is no sensor. A cadence sensor sleeps until the pedals turn, so a
// ride can start before it has connected, and it can drop out and come back.
import { createSimulatedSpeedSource } from '../core/speed/simulated.js';

const EMIT_MS = 250;

/**
 * @param {ReturnType<import('./bikeSensor.js').createBikeSensor>} sensor
 */
export function createSpeedSource(sensor) {
  const test = createSimulatedSpeedSource({ initialSpeedMps: 0 });
  const listeners = new Set();
  const modeListeners = new Set();
  let useTest = false;      // she asked for the test pedals
  let timer = 0;
  let mode = null;

  /** 'sensor': connected. 'waiting': there is one, but it is asleep. 'test': on-screen pedals. */
  function modeNow() {
    if (sensor.isConnected()) return 'sensor';
    return sensor.isPaired() && !useTest ? 'waiting' : 'test';
  }
  function check() {
    const next = modeNow();
    if (next === mode) return;
    mode = next;
    if (timer) { if (mode === 'test') test.start(); else test.stop(); }
    for (const l of [...modeListeners]) l(mode);
  }
  const emit = (v) => { for (const l of [...listeners]) l(v); };
  test.onSpeed((v) => { if (timer && mode === 'test') emit(v); });
  const offChange = sensor.onChange(check);
  check();

  return {
    get mode() { return mode; },
    testPedals: test,
    useTestPedals() { useTest = true; check(); },
    onModeChange(listener) { modeListeners.add(listener); return () => modeListeners.delete(listener); },
    /** Reports at least four times a second while started, zeros included. */
    onSpeed(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    start() {
      if (timer) return;
      timer = setInterval(() => { if (mode !== 'test') emit(mode === 'sensor' ? sensor.speedMps() : 0); }, EMIT_MS);
      if (mode === 'test') test.start();
    },
    stop() {
      clearInterval(timer);
      timer = 0;
      test.stop();
      offChange();
    },
  };
}
