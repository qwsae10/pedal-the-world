// Background music during a ride: plays the bundled tracks in a shuffled order,
// fades in and out, and drops low while a question is on screen. With no
// tracks bundled (config.MUSIC_TRACKS is empty) it does nothing.
const FADE_STEP_MS = 50;

/**
 * @param {Object} opts
 * @param {Array<{file: string, title: string, artist: string, credit?: string}>} opts.tracks
 * @param {string} [opts.baseUrl]   folder the files are in
 * @param {number} [opts.level]     volume 0..1; 0 = music off
 */
export function createMusic({ tracks = [], baseUrl = 'assets/music/', level = 0.5 } = {}) {
  const available = tracks.length > 0;
  let audio = null;
  let order = [];
  let index = 0;
  let wanted = false;     // a ride wants music playing
  let ducked = false;
  let fadeTimer = 0;
  let failures = 0;

  const target = () => (ducked ? level * 0.35 : level);

  function shuffle() {
    order = tracks.slice();
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    index = 0;
  }
  function load() {
    audio.src = baseUrl + encodeURIComponent(order[index].file);
  }
  function next() {
    index++;
    if (index >= order.length) shuffle();
    load();
    if (wanted) audio.play().catch(() => {});
  }
  function ensure() {
    if (audio) return;
    audio = new Audio();
    audio.preload = 'auto';
    audio.addEventListener('ended', () => { failures = 0; next(); });
    // A missing or broken file: move on, but give up if every track fails.
    audio.addEventListener('error', () => { if (++failures < tracks.length) next(); });
    shuffle();
    load();
  }
  function fadeTo(volume, ms, then) {
    clearInterval(fadeTimer);
    const from = audio.volume;
    const steps = Math.max(1, Math.round(ms / FADE_STEP_MS));
    let n = 0;
    fadeTimer = setInterval(() => {
      n++;
      audio.volume = Math.min(1, Math.max(0, from + ((volume - from) * n) / steps));
      if (n >= steps) { clearInterval(fadeTimer); if (then) then(); }
    }, FADE_STEP_MS);
  }

  return {
    available,
    tracks,
    /** Start or carry on playing. Call from a tap (starting a ride), or the browser may refuse. */
    play() {
      wanted = true;
      if (!available || !(level > 0)) return;
      ensure();
      if (audio.paused) { audio.volume = 0; audio.play().catch(() => {}); }
      fadeTo(target(), 1200);
    },
    /** Fade out and hold the place in the track. */
    pause() {
      wanted = false;
      if (!audio || audio.paused) return;
      fadeTo(0, 500, () => { if (!wanted) audio.pause(); });
    },
    /** Lower the music while something needs her attention. */
    duck(on) {
      ducked = !!on;
      if (audio && !audio.paused && wanted) fadeTo(target(), 300);
    },
    /** Volume 0..1 from settings; 0 turns music off. */
    setLevel(v) {
      level = v > 0 ? Math.min(1, v) : 0;
      if (!audio) return;
      if (!(level > 0)) { clearInterval(fadeTimer); audio.pause(); } else if (wanted) { if (audio.paused) audio.play().catch(() => {}); fadeTo(target(), 300); }
    },
    /** For tests and for showing what is playing. */
    state() {
      return { playing: !!audio && !audio.paused, volume: audio ? audio.volume : 0, track: audio && order[index] ? order[index].title : null };
    },
  };
}
