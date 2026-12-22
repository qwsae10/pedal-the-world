// Sound effects, made in code with Web Audio: no files to load. Browsers only
// allow sound after a tap, so call unlock() from a tap handler (starting a ride).
/**
 * @param {{volume?: number, muted?: boolean}} [opts]  volume is 0..1. Whether sound is on is a rider setting; the app passes it in.
 */
export function createSound({ volume = 0.5, muted: startMuted = false } = {}) {
  let ctx = null;
  let master = null;
  let muted = !!startMuted;
  let pitch = 1;

  function ensure() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      try {
        ctx = new AC();
        master = ctx.createGain();
        master.gain.value = volume;
        master.connect(ctx.destination);
      } catch (e) {
        ctx = null;
        return null;
      }
    }
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    return ctx;
  }

  /** One note with a quick attack and a smooth fade. */
  function tone(freq, at, dur, { type = 'sine', gain = 0.3, slideTo = 0 } = {}) {
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq * pitch, at);
    if (slideTo > 0) osc.frequency.exponentialRampToValueAtTime(slideTo * pitch, at + dur);
    env.gain.setValueAtTime(0.0001, at);
    env.gain.exponentialRampToValueAtTime(gain, at + 0.012);
    env.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    osc.connect(env);
    env.connect(master);
    osc.start(at);
    osc.stop(at + dur + 0.03);
  }

  /** A rush of air: filtered noise sweeping from one pitch to another. */
  function rush(at, dur, from, to, gain = 0.25) {
    const length = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 1.2;
    filter.frequency.setValueAtTime(from, at);
    filter.frequency.exponentialRampToValueAtTime(to, at + dur);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, at);
    env.gain.exponentialRampToValueAtTime(gain, at + dur * 0.35);
    env.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    src.connect(filter);
    filter.connect(env);
    env.connect(master);
    src.start(at);
    src.stop(at + dur + 0.03);
  }

  const run = (notes, at, step, opts) => notes.forEach((f, i) => tone(f, at + i * step, opts.dur || 0.22, opts));

  // Written in C and moved to the key of the music playing (setKey).
  // Notes: G4 392, C5 523, E5 659, G5 784, C6 1047, E6 1319, G6 1568, C7 2093.
  const bell = (f, t, gain = 0.22, dur = 0.9) => { tone(f, t, dur, { gain }); tone(f * 3, t, dur * 0.4, { gain: gain * 0.18 }); };
  const sounds = {
    /** A right answer: a bright run up to a ringing chord. */
    correct: (t) => { run([523.25, 659.25, 783.99], t, 0.08, { type: 'triangle', dur: 0.25, gain: 0.26 }); bell(1046.5, t + 0.24, 0.26); bell(1318.5, t + 0.24, 0.16); },
    /** Not this one: a soft question, never a buzzer. */
    wrong: (t) => { bell(523.25, t, 0.2, 0.4); bell(440, t + 0.14, 0.2, 0.6); },
    /** The answer after a miss: gentle and still friendly. */
    reveal: (t) => { bell(392, t, 0.2, 0.6); bell(523.25, t + 0.12, 0.2, 0.6); bell(659.25, t + 0.24, 0.16, 0.9); },
    /** A clue. */
    clue: (t) => { bell(1046.5, t, 0.2); bell(1568, t + 0.1, 0.16); },
    /** A setting changed. */
    drop: (t) => tone(540, t, 0.1, { type: 'triangle', gain: 0.16, slideTo: 380 }),
    /** She reached the flag. */
    flag: (t) => run([783.99, 1046.5, 1318.5], t, 0.09, { dur: 0.3, gain: 0.24 }),
    /** A right answer that makes the streak worth more. */
    streak: (t) => { run([523.25, 659.25, 783.99, 1046.5, 1318.5], t, 0.07, { type: 'triangle', dur: 0.24, gain: 0.24 }); bell(1568, t + 0.36, 0.22); },
    /** Flying to a new country. */
    fly: (t) => rush(t, 1.1, 220, 1800, 0.2),
    /** A mile or kilometre done. */
    split: (t) => { bell(783.99, t, 0.18); bell(1046.5, t + 0.1, 0.18); },
    /** A country stamped in the passport for the first time: the stamp lands, then a fanfare. */
    stamp: (t) => {
      run([523.25, 659.25, 783.99], t, 0.08, { type: 'triangle', dur: 0.25, gain: 0.26 });
      bell(1046.5, t + 0.24, 0.26);
      tone(196, t + 0.6, 0.14, { type: 'triangle', gain: 0.45, slideTo: 80 });
      run([1046.5, 1318.5, 1568, 2093], t + 0.72, 0.07, { dur: 0.4, gain: 0.18 });
    },
    /** A sprint is starting. */
    sprint: (t) => run([392, 392, 783.99], t, 0.16, { type: 'triangle', dur: 0.14, gain: 0.26 }),
    /** A sprint won. */
    sprintWon: (t) => run([659.25, 783.99, 1046.5, 1318.5, 1568], t, 0.07, { type: 'triangle', dur: 0.24, gain: 0.24 }),
    /** The clock has run out: this is the last one. */
    lastOne: (t) => { bell(783.99, t, 0.2, 0.5); bell(783.99, t + 0.22, 0.2, 0.7); },
    /** The ride is over. */
    finish: (t) => { run([392, 523.25, 659.25, 783.99], t, 0.13, { type: 'triangle', dur: 0.4, gain: 0.26 }); for (const f of [523.25, 659.25, 1046.5]) bell(f, t + 0.52, 0.18, 1.6); },
    /** A new high score, after the finish. */
    record: (t) => run([1046.5, 1318.5, 1568, 2093], t + 1, 0.09, { dur: 0.4, gain: 0.2 }),
  };

  return {
    /** Call from a tap, so the browser lets later sounds play. */
    unlock() { if (!muted) ensure(); },
    /** @param {keyof typeof sounds} name */
    play(name) {
      if (muted || !sounds[name]) return;
      const c = ensure();
      if (!c) return;
      try { sounds[name](c.currentTime + 0.01); } catch (e) { /* a sound must never break the ride */ }
    },
    /** semitones: how far the music's key is from C. */
    setKey(semitones) { pitch = 2 ** (semitones / 12); },
    setMuted(v) {
      muted = !!v;
    },
  };
}
