// The bike's Bluetooth pedal sensor, as the game sees it. The raw packets come
// from one of two places and are read by the same tested parsers
// (src/core/speed/bleParsers.js):
//   - the Android app, through window.BikeBridge (see android/README.md)
//   - Web Bluetooth, in browsers that have it (Chrome)
// One sensor object lives for the whole visit, so a connection survives
// moving between screens.
import { createSpeedEstimator, BLE } from '../core/speed/bleParsers.js';

const EMIT_MS = 250;   // how often the speed source reports while a ride is on

/**
 * @param {{metresPerCrankRev?: number}} [opts]  used when the sensor only counts pedal turns
 */
export function createBikeSensor({ metresPerCrankRev } = {}) {
  const bridge = typeof window !== 'undefined' && window.BikeBridge ? window.BikeBridge : null;
  const webBt = !bridge && typeof navigator !== 'undefined' && navigator.bluetooth ? navigator.bluetooth : null;
  /** 'app' = inside the Android app, 'web' = Web Bluetooth, null = no sensor possible here */
  const kind = bridge ? 'app' : webBt ? 'web' : null;

  let estimator = createSpeedEstimator({ metresPerCrankRev });
  let state = kind ? 'idle' : 'unavailable';
  let message = '';
  let deviceName = '';
  const devices = new Map();
  const changeListeners = new Set();
  const speedListeners = new Set();
  let timer = 0;
  let webDevice = null;
  let backHandler = null;
  let logged = 0;
  let lastHex = '';

  const changed = () => { for (const l of [...changeListeners]) { try { l(); } catch (e) { /* a listener must not break the sensor */ } } };
  function setState(next, text = '') {
    state = next;
    message = text;
    if (next !== 'connected') estimator.reset();
    changed();
  }

  // ---- the Android app ----
  if (bridge) {
    window.onBikeBridge = (json) => {
      let e;
      try { e = typeof json === 'string' ? JSON.parse(json) : json; } catch (err) { return; }
      if (!e || typeof e !== 'object') return;
      // The Android back button: true tells the app the page dealt with it.
      if (e.type === 'back') return backHandler ? backHandler() === true : false;
      if (e.type === 'data') {
        const now = performance.now();
        if (e.kind === 'csc') estimator.onCsc(e.hex, now);
        else if (e.kind === 'ftms') estimator.onIndoorBike(e.hex, now);
        else if (e.kind === 'power') estimator.onPower(e.hex, now);
        // Changing packets go to the log for a while each visit: enough to recognise a sensor we have not met.
        if (logged < 300 && e.hex !== lastHex) { logged++; lastHex = e.hex; console.log('BIKE', e.kind, e.hex); }
      } else if (e.type === 'device' && e.id) {
        devices.set(e.id, { id: e.id, name: e.name || 'Bike sensor', rssi: e.rssi });
        changed();
      } else if (e.type === 'state') {
        if (e.state === 'connected') { try { deviceName = JSON.parse(bridge.getState()).deviceName || deviceName; } catch (err) { /* keep the name we have */ } }
        setState(e.state, e.message || '');
      }
    };
    try {
      const s = JSON.parse(bridge.getState());
      state = s.state || 'idle';
      deviceName = s.deviceName || '';
    } catch (e) { /* stay idle */ }
  }

  // ---- Web Bluetooth ----
  async function webConnect() {
    setState('scanning');
    try {
      webDevice = await webBt.requestDevice({
        filters: [{ services: [BLE.CSC_SERVICE] }, { services: [BLE.FTMS_SERVICE] }, { services: [BLE.POWER_SERVICE] }],
        optionalServices: [BLE.CSC_SERVICE, BLE.FTMS_SERVICE, BLE.POWER_SERVICE],
      });
    } catch (e) {
      setState('idle');   // she closed the browser's device list
      return;
    }
    deviceName = webDevice.name || 'Bike sensor';
    setState('connecting');
    webDevice.addEventListener('gattserverdisconnected', () => { if (state === 'connected') setState('error', 'The bike sensor disconnected.'); });
    try {
      const server = await webDevice.gatt.connect();
      let found = 0;
      const listen = async (service, characteristic, feed) => {
        try {
          const c = await (await server.getPrimaryService(service)).getCharacteristic(characteristic);
          c.addEventListener('characteristicvaluechanged', (ev) => feed(ev.target.value, performance.now()));
          await c.startNotifications();
          found++;
        } catch (e) { /* this sensor does not have that service */ }
      };
      await listen(BLE.CSC_SERVICE, BLE.CSC_MEASUREMENT, (v, t) => estimator.onCsc(v, t));
      await listen(BLE.FTMS_SERVICE, BLE.INDOOR_BIKE_DATA, (v, t) => estimator.onIndoorBike(v, t));
      await listen(BLE.POWER_SERVICE, BLE.POWER_MEASUREMENT, (v, t) => estimator.onPower(v, t));
      if (!found) throw new Error('none');
      setState('connected');
    } catch (e) {
      setState('error', 'Could not read speed from that sensor.');
    }
  }

  const speedSource = {
    start() {
      if (timer) return;
      const tick = () => { const v = estimator.read(performance.now()).speedMps; for (const l of [...speedListeners]) l(v); };
      tick();
      timer = setInterval(tick, EMIT_MS);
    },
    stop() {
      clearInterval(timer);
      timer = 0;
      for (const l of [...speedListeners]) l(0);
    },
    onSpeed(listener) { speedListeners.add(listener); return () => speedListeners.delete(listener); },
  };

  return {
    kind,
    /** A SpeedSource (src/contracts.js) fed by the sensor. */
    speedSource,
    isConnected: () => state === 'connected',
    getState() {
      return { state, message, deviceName, devices: [...devices.values()], reading: estimator.read(performance.now()) };
    },
    /** Called on any change of state or of the list of sensors found. */
    onChange(listener) { changeListeners.add(listener); return () => changeListeners.delete(listener); },
    /** Look for sensors. With Web Bluetooth the browser shows its own list and connects to the one picked. */
    scan() {
      if (bridge) { devices.clear(); bridge.scan(); } else if (webBt) webConnect();
    },
    stopScan() { if (bridge) bridge.stopScan(); },
    connect(id) {
      if (!bridge) return;
      const d = devices.get(id);
      deviceName = d ? d.name : deviceName;
      bridge.connect(id);
    },
    disconnect() {
      if (bridge) bridge.disconnect();
      else if (webDevice && webDevice.gatt.connected) { setState('idle'); webDevice.gatt.disconnect(); }
    },
    /** In the Android app: what the back button does. Return true if the page handled it, false to leave the app. */
    setBackHandler(fn) { backHandler = fn; },
    /** Metres of road for one turn of the pedals, for sensors that only count turns. */
    setGearing(metres) {
      estimator = createSpeedEstimator({ metresPerCrankRev: metres });
    },
  };
}
