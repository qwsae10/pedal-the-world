// Ride music that follows the rider. The tracks are recordings (listed in
// src/config.js) played like a radio station. Resting, she hears them soft and
// muffled, as if through a wall; pedalling opens them up. Questions hush them.
// A long enough track gives way to another when she flies to a new country.
const FADE_S = 0.7;        // how gently the sound opens and closes
const CROSSFADE_S = 2;     // from one track to the next
const SMOOTH_MS = 1500;    // speed is followed this slowly, so a wobble is not heard
const PLAY_AT_LEAST_S = 90;   // a new country does not cut a track shorter than this
const MUFFLED_HZ = 650;
const OPEN_HZ = 18000;

const ramp = (x, from, to) => Math.min(1, Math.max(0, (x - from) / (to - from)));

/**
 * How the music sounds now.
 * @param {'ride'|'question'|'results'} scene
 * @param {number} energy   0 = resting, 1 = pedalling briskly
 * @param {boolean} [lift]  she has the wind behind her: a little more of everything
 * @returns {{volume: number, cutoffHz: number, bassDb: number}}  volume 0..1; sound above cutoffHz is muffled
 */
export function mixFor(scene, energy, lift = false) {
  if (scene === 'question') return { volume: 0.5, cutoffHz: 1100, bassDb: 0 };
  if (scene === 'results') return { volume: 0.8, cutoffHz: OPEN_HZ, bassDb: 0 };
  const open = ramp(energy, 0, 0.5);
  return {
    volume: (0.5 + 0.38 * open) * (lift ? 1.13 : 1),
    cutoffHz: Math.round(MUFFLED_HZ * (OPEN_HZ / MUFFLED_HZ) ** open),
    bassDb: lift ? 4 : 0,
  };
}

/**
 * @param {Object} opts
 * @param {Array<{file: string, title: string, key: number}>} opts.tracks
 * @param {string} [opts.baseUrl]   folder the files are in
 * @param {number} [opts.level]     volume 0..1; 0 = music off
 */
export function createMusic({ tracks, baseUrl = 'assets/music/ride/', level = 0.5 }) {
  let ctx = null;
  let master = null;
  let tone = null;          // the muffling
  let bass = null;
  let mixGain = null;
  let mix = null;
  let wanted = false;       // a ride wants music
  let scene = 'ride';
  let energy = 0;
  let energyAt = 0;
  let lift = false;
  let order = [];
  let failures = 0;         // tracks in a row that would not play
  let playing = null;       // {track, audio, gain}
  let sleepTimer = 0;
  const listeners = new Set();

  function ensure() {
    if (ctx) return true;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    try { ctx = new AC(); } catch (e) { return false; }
    tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.Q.value = 0.5;
    bass = ctx.createBiquadFilter();
    bass.type = 'lowshelf';
    bass.frequency.value = 140;
    mixGain = ctx.createGain();
    master = ctx.createGain();
    master.gain.value = 0;
    tone.connect(bass);
    bass.connect(mixGain);
    mixGain.connect(master);
    master.connect(ctx.destination);
    mix = mixFor(scene, energy, lift);
    tone.frequency.value = mix.cutoffHz;
    mixGain.gain.value = mix.volume;
    return true;
  }
  const glide = (param, to, s) => { param.cancelScheduledValues(ctx.currentTime); param.setTargetAtTime(to, ctx.currentTime, s / 3); };

  /** The track after this one. A new shuffle never repeats the last track. */
  function takeNext() {
    if (!order.length) {
      order = tracks.filter((t) => !playing || t !== playing.track);
      for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
    }
    return order.shift();
  }

  /** Fades a track out and lets go of its file. */
  function retire(old) {
    glide(old.gain.gain, 0, CROSSFADE_S);
    setTimeout(() => { old.audio.pause(); old.audio.removeAttribute('src'); old.audio.load(); old.gain.disconnect(); }, CROSSFADE_S * 2000);
  }

  function startNext() {
    const track = takeNext();
    const audio = new Audio(`${baseUrl}${track.file}.mp3`);
    const gain = ctx.createGain();
    gain.gain.value = 0;
    ctx.createMediaElementSource(audio).connect(gain);
    gain.connect(tone);
    const mine = { track, audio, gain };
    const old = playing;
    playing = mine;
    // The old track keeps going until the new one has arrived.
    audio.addEventListener('playing', () => {
      if (playing !== mine) return;
      failures = 0;
      glide(gain.gain, 1, old ? CROSSFADE_S : FADE_S);
      if (old && !mine.started) retire(old);
      mine.started = true;
      for (const l of [...listeners]) l(track);
    });
    const onward = () => { if (playing === mine && wanted) startNext(); };
    audio.addEventListener('ended', onward);
    audio.addEventListener('error', () => {
      if (playing !== mine) return;
      if (old && !mine.started) { playing = old; return; }   // no music beats a broken ride, and the old track beats none
      if (++failures <= tracks.length) setTimeout(onward, 1000 * failures);
    });
    audio.play().catch(() => {});
  }

  function remix() {
    if (!ctx) return;
    const next = mixFor(scene, energy, lift);
    if (Math.abs(next.volume - mix.volume) < 0.02 && Math.abs(Math.log(next.cutoffHz / mix.cutoffHz)) < 0.08 && next.bassDb === mix.bassDb) return;
    mix = next;
    glide(tone.frequency, mix.cutoffHz, FADE_S);
    glide(mixGain.gain, mix.volume, FADE_S);
    glide(bass.gain, mix.bassDb, FADE_S);
  }

  return {
    /** Start or carry on. Call from a tap (starting a ride), or the browser may refuse. */
    play() {
      wanted = true;
      if (!(level > 0) || !ensure()) return;
      clearTimeout(sleepTimer);
      ctx.resume().catch(() => {});
      glide(master.gain, level, FADE_S);
      if (playing && !playing.audio.ended) playing.audio.play().catch(() => {});
      else startNext();
    },
    /** Fade out and hold the place in the track. */
    pause() {
      wanted = false;
      if (!ctx) return;
      glide(master.gain, 0, 0.4);
      clearTimeout(sleepTimer);
      sleepTimer = setTimeout(() => { if (playing) playing.audio.pause(); ctx.suspend().catch(() => {}); }, 600);
    },
    /** @param {'ride'|'question'|'results'} next */
    setScene(next) { scene = next; remix(); },
    /** The wind is behind her, or has dropped. */
    setLift(on) { lift = !!on; remix(); },
    /** How hard she is pedalling, 0..1. Call often. */
    setEnergy(now) {
      const at = performance.now();
      const share = Math.min(1, (at - energyAt) / SMOOTH_MS);
      energyAt = at;
      energy += (Math.min(1, Math.max(0, now)) - energy) * share;
      remix();
    },
    /** A new country: time for another track, unless this one has only just begun. */
    nextTrack() { if (wanted && level > 0 && playing && playing.audio.currentTime >= PLAY_AT_LEAST_S) startNext(); },
    /** Called with each track as it starts. */
    onTrack(listener) { listeners.add(listener); if (playing) listener(playing.track); return () => listeners.delete(listener); },
    /** Volume 0..1 from settings; 0 turns music off. */
    setLevel(v) {
      level = v > 0 ? Math.min(1, v) : 0;
      if (level > 0 && wanted) this.play();
      else if (ctx) {
        glide(master.gain, level, FADE_S);
        if (!level && playing) playing.audio.pause();
      }
    },
    /** For tests. */
    state: () => ({ track: playing ? playing.track.title : null, at: playing ? playing.audio.currentTime : 0, mix, energy, scene, volume: master ? master.gain.value : 0 }),
  };
}
