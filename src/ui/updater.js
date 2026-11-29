// Updates with nobody at the bike. The game is a web page served from GitHub,
// so a new version is published by pushing to main (tools/release.sh). This
// notices when the published version.json no longer matches the one the page
// started with, and reloads, but only from the main menu, never mid-ride.
//
// Inside the Android app it asks the app to reload, because the app clears its
// web cache first; a plain reload could mix old cached files with new ones.
const CHECK_EVERY_MS = 20 * 60 * 1000;

export function createUpdater() {
  let running = null;      // version this page started with
  let lastCheck = 0;
  let checking = false;

  async function published() {
    const res = await fetch(`version.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) throw new Error(`version ${res.status}`);
    const v = (await res.json()).version;
    return typeof v === 'string' && v ? v : null;
  }
  // Learn our own version as early as possible; if that fails we never update, which is safe.
  const ready = published().then((v) => { running = v; }).catch(() => {});

  return {
    /** The version on screen, or '' if it could not be read. */
    version: () => running || '',
    /**
     * Call when it is safe to restart (the main menu is showing). Reloads if a
     * newer version has been published. Quiet when offline or when nothing changed.
     * @param {{force?: boolean}} [opts]  force: check now, whatever the last check time
     */
    async check({ force = false } = {}) {
      const now = Date.now();
      if (checking || (!force && now - lastCheck < CHECK_EVERY_MS)) return false;
      checking = true;
      lastCheck = now;
      try {
        await ready;
        const latest = await published();
        if (!running || !latest || latest === running) return false;
        const bridge = window.BikeBridge;
        if (bridge && typeof bridge.refresh === 'function') bridge.refresh();
        else window.location.reload();
        return true;
      } catch (e) {
        return false;
      } finally {
        checking = false;
      }
    },
  };
}
