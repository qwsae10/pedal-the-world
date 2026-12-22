// Ride music that follows the rider. A tune is three loops played in step: base,
// beat and tune. Resting, she hears the base; the beat joins as she pedals and
// the melody when she is rolling. Questions hush it, and every new country
// brings another tune. The tunes are listed in src/config.js.
const LAYERS = ['base', 'beat', 'tune'];
const FADE_S = 0.6;        // how gently layers come and go
const CROSSFADE_S = 1.4;   // from one tune to the next
const SMOOTH_MS = 1500;    // speed is followed this slowly, so a wobble is not heard
const TUNES_KEPT = 2;      // decoded tunes are big

const ramp = (x, from, to) => Math.min(1, Math.max(0, (x - from) / (to - from)));

/** How loud each layer is, 0..1. energy: 0 = resting, 1 = pedalling briskly. */
export function mixFor(scene, energy) {
  if (scene === 'question') return { base: 0.6, beat: 0, tune: 0.15 };
  if (scene === 'results') return { base: 0.8, beat: 0.5, tune: 0.8 };
  return { base: 0.75 + 0.25 * energy, beat: ramp(energy, 0.05, 0.45), tune: ramp(energy, 0.2, 0.7) };
}

/**
 * @param {Object} opts
 * @param {Array<{file: string, title: string, key: number}>} opts.tunes
 * @param {string} [opts.baseUrl]   folder the files are in
 * @param {number} [opts.level]     volume 0..1; 0 = music off
 */
export function createMusic({ tunes, baseUrl = 'assets/music/tunes/', level = 0.5 }) {
  let ctx = null;
  let master = null;
  let wanted = false;       // a ride wants music
  let scene = 'ride';
  let energy = 0;
  let energyAt = 0;
  let order = [];
  let playing = null;       // {tune, gain, layers: {base: GainNode, ...}, stop()}
  let starting = 0;         // counts starts, so an old one that loads late is dropped
  let sleepTimer = 0;
  const loaded = new Map();   // file -> Promise of {base, beat, tune} buffers
  const listeners = new Set();

  function ensure() {
    if (ctx) return true;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    try { ctx = new AC(); } catch (e) { return false; }
    master = ctx.createGain();
    master.gain.value = 0;
    master.connect(ctx.destination);
    return true;
  }
  const glide = (param, to, s) => { param.cancelScheduledValues(ctx.currentTime); param.setTargetAtTime(to, ctx.currentTime, s / 3); };

  function load(tune) {
    if (!loaded.has(tune.file)) {
      const all = Promise.all(LAYERS.map(async (layer) => {
        const res = await fetch(`${baseUrl}${tune.file}-${layer}.ogg`);
        if (!res.ok) throw new Error(`music ${res.status}`);
        return ctx.decodeAudioData(await res.arrayBuffer());
      }));
      loaded.set(tune.file, all);
      all.catch(() => loaded.delete(tune.file));   // try again next time it comes round
      if (loaded.size > TUNES_KEPT) loaded.delete(loaded.keys().next().value);
    }
    return loaded.get(tune.file);
  }
  /** The tune after this one. A new shuffle never repeats the last tune. */
  function upNext() {
    if (order.length < 2) {
      const last = order[order.length - 1] || (playing && playing.tune);
      const rest = tunes.filter((t) => t !== last);
      for (let i = rest.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [rest[i], rest[j]] = [rest[j], rest[i]]; }
      order.push(...rest);
    }
    return order[0];
  }

  async function startNext() {
    const mine = ++starting;
    const tune = upNext();
    order.shift();
    let buffers;
    try { buffers = await load(tune); } catch (e) { return; }   // no music beats a broken ride
    if (mine !== starting || !wanted) { if (mine === starting) order.unshift(tune); return; }
    const old = playing;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    gain.connect(master);
    const at = ctx.currentTime + 0.05;
    const mix = mixFor(scene, energy);
    const layers = {};
    const sources = LAYERS.map((name, i) => {
      const source = ctx.createBufferSource();
      source.buffer = buffers[i];
      source.loop = true;
      layers[name] = ctx.createGain();
      layers[name].gain.value = mix[name];
      source.connect(layers[name]);
      layers[name].connect(gain);
      source.start(at);
      return source;
    });
    playing = { tune, gain, layers, mix, stop() { glide(gain.gain, 0, CROSSFADE_S); for (const s of sources) s.stop(ctx.currentTime + CROSSFADE_S * 2); } };
    glide(gain.gain, 1, CROSSFADE_S);
    if (old) old.stop();
    for (const l of [...listeners]) l(tune);
    load(upNext()).catch(() => {});   // ready for the next country
  }

  function remix() {
    if (!playing) return;
    const mix = mixFor(scene, energy);
    for (const name of LAYERS) {
      if (Math.abs(mix[name] - playing.mix[name]) < 0.03) continue;
      playing.mix[name] = mix[name];
      glide(playing.layers[name].gain, mix[name], FADE_S);
    }
  }

  return {
    /** Start or carry on. Call from a tap (starting a ride), or the browser may refuse. */
    play() {
      wanted = true;
      if (!(level > 0) || !ensure()) return;
      clearTimeout(sleepTimer);
      ctx.resume().catch(() => {});
      glide(master.gain, level, FADE_S);
      if (!playing) startNext();
    },
    /** Fade out and hold the place in the tune. */
    pause() {
      wanted = false;
      if (!ctx) return;
      glide(master.gain, 0, 0.4);
      clearTimeout(sleepTimer);
      sleepTimer = setTimeout(() => { ctx.suspend().catch(() => {}); }, 600);
    },
    /** @param {'ride'|'question'|'results'} next */
    setScene(next) { scene = next; remix(); },
    /** How hard she is pedalling, 0..1. Call often. */
    setEnergy(now) {
      const at = performance.now();
      const share = Math.min(1, (at - energyAt) / SMOOTH_MS);
      energyAt = at;
      energy += (Math.min(1, Math.max(0, now)) - energy) * share;
      remix();
    },
    /** Another tune, for another country. */
    nextTune() { if (wanted && level > 0 && ctx) startNext(); },
    /** Called with each tune as it starts. */
    onTune(listener) { listeners.add(listener); if (playing) listener(playing.tune); return () => listeners.delete(listener); },
    /** Volume 0..1 from settings; 0 turns music off. */
    setLevel(v) {
      level = v > 0 ? Math.min(1, v) : 0;
      if (level > 0 && wanted) this.play();
      else if (ctx) glide(master.gain, level, FADE_S);
    },
    /** For tests. */
    state: () => ({ tune: playing ? playing.tune.title : null, mix: playing ? { ...playing.mix } : null, energy, scene, volume: master ? master.gain.value : 0 }),
  };
}
