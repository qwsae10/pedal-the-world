// Runs inside the game page before its own scripts. Gives the page the same
// window.BikeBridge object the game was written against, and passes messages
// between the page and the Android app (see MainActivity.kt).
//
//   page -> app:  BikeBridge.scan(), stopScan(), connect(id), disconnect(), refresh()
//   app -> page:  window.onBikeBridge(jsonString), as documented in android/README.md
//
// getState() and version() must answer at once, so the app pushes its state
// here whenever it changes and this script keeps the latest copy.
const port = browser.runtime.connectNative('browser');
let state = JSON.stringify({ state: 'idle', deviceId: '', deviceName: '' });
let version = '';
const page = window.wrappedJSObject;
const send = (type, extra) => port.postMessage(Object.assign({ type }, extra || {}));

port.onMessage.addListener((m) => {
  if (!m || typeof m !== 'object') return;
  if (typeof m.state === 'string') state = m.state;
  if (typeof m.version === 'string') version = m.version;
  if (m.type !== 'event') return;
  let handled = false;
  try {
    const fn = page.onBikeBridge;
    if (typeof fn === 'function') handled = fn(m.json) === true;
  } catch (e) { /* a page error must not break the bridge */ }
  if (m.replyId) send('reply', { replyId: m.replyId, handled });
});

const api = {
  scan() { send('scan'); },
  stopScan() { send('stopScan'); },
  connect(deviceId) { send('connect', { deviceId: String(deviceId || '') }); },
  disconnect() { send('disconnect'); },
  refresh() { send('refresh'); },
  getState() { return state; },
  version() { return version; },
};
page.BikeBridge = cloneInto(api, window, { cloneFunctions: true });
