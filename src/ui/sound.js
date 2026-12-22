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

  /** An electric piano note: a warm body, and a metallic edge that fades first. */
  function key(freq, at, { dur = 1.4, gain = 0.16 } = {}) {
    const f = freq * pitch;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, at);
    env.gain.exponentialRampToValueAtTime(gain, at + 0.008);
    env.gain.exponentialRampToValueAtTime(gain * 0.35, at + dur * 0.3);
    env.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    env.connect(master);
    const body = ctx.createOscillator();
    const edge = ctx.createOscillator();
    const depth = ctx.createGain();
    body.frequency.value = f;
    edge.frequency.value = f * 2;
    depth.gain.setValueAtTime(f * 1.3, at);
    depth.gain.exponentialRampToValueAtTime(f * 0.08, at + dur * 0.35);
    edge.connect(depth);
    depth.connect(body.frequency);
    body.connect(env);
    for (const o of [body, edge]) { o.start(at); o.stop(at + dur + 0.03); }
  }
  /** A chord, rolled from the bottom up. */
  const chord = (notes, at, { roll = 0.035, dur = 1.6, gain = 0.13 } = {}) => notes.forEach((f, i) => key(f, at + i * roll, { dur, gain }));
  const thump = (at) => tone(150, at, 0.16, { type: 'triangle', gain: 0.45, slideTo: 55 });

  // Written in C and moved to the key of the music playing (setKey).
  const [G3, A3, C4, D4, E4, F4, G4, A4, B4, C5, D5, E5, G5, A5, C6] = [196, 220, 261.63, 293.66, 329.63, 349.23, 392, 440, 493.88, 523.25, 587.33, 659.25, 783.99, 880, 1046.5];
  const sounds = {
    /** A right answer. */
    correct: (t) => chord([C4, E4, G4, B4, D5], t),
    /** Not this one: a soft question, never a buzzer. */
    wrong: (t) => { key(D4, t, { dur: 0.6 }); key(A3, t + 0.16, { dur: 0.9 }); },
    /** The answer after a miss: gentle and still friendly. */
    reveal: (t) => chord([A3, C4, E4, G4], t, { roll: 0.09, gain: 0.11 }),
    /** A clue. */
    clue: (t) => { key(G4, t, { dur: 0.7, gain: 0.14 }); key(D5, t + 0.11, { dur: 1.1, gain: 0.14 }); },
    /** A setting changed. */
    drop: (t) => key(E4, t, { dur: 0.4 }),
    /** She reached the flag. */
    flag: (t) => { key(E4, t, { dur: 0.5 }); key(G4, t + 0.13, { dur: 0.5 }); key(C5, t + 0.26, { dur: 1.2 }); },
    /** A right answer that makes the streak worth more. */
    streak: (t) => { chord([C4, E4, G4, B4, D5], t); chord([F4, A4, C5, E5, G5], t + 0.34, { gain: 0.14 }); },
    /** Flying to a new country. */
    fly: (t) => rush(t, 1.3, 180, 1400, 0.16),
    /** A mile or kilometre done. */
    split: (t) => { key(C5, t, { dur: 0.6, gain: 0.12 }); key(E5, t + 0.12, { dur: 1, gain: 0.12 }); },
    /** A country stamped in the passport for the first time: the stamp lands on the chord. */
    stamp: (t) => { chord([C4, E4, G4, B4, D5], t); thump(t + 0.6); chord([F4, A4, C5, E5, G5], t + 0.6, { roll: 0.02, gain: 0.14, dur: 2 }); },
    /** The wind picks up behind her. */
    tailwind: (t) => { rush(t, 1.6, 260, 2600, 0.2); chord([G3, D4, A4, B4], t + 0.25, { roll: 0.08, gain: 0.1 }); },
    /** A golden stop. */
    golden: (t) => { chord([A3, E4, G4, C5, D5], t, { roll: 0.1 }); key(A5, t + 0.62, { gain: 0.08, dur: 2 }); },
    /** A whole journey stamped. */
    journey: (t) => { chord([F4, A4, C5, E5], t, { dur: 0.9 }); chord([G4, B4, D5, F4 * 2], t + 0.42, { dur: 0.9 }); thump(t + 0.84); chord([C4, G4, B4, D5, E5, G5, C6], t + 0.84, { dur: 2.8 }); },
    /** A sprint is starting. */
    sprint: (t) => { for (const [f, i] of [[G4, 0], [G4, 1], [C5, 2]]) key(f, t + i * 0.18, { dur: 0.4 }); },
    /** A sprint won. */
    sprintWon: (t) => chord([C4, E4, G4, B4, D5, G5], t, { roll: 0.05 }),
    /** The clock has run out: this is the last one. */
    lastOne: (t) => { key(G4, t, { dur: 0.8 }); key(E4, t + 0.3, { dur: 1.2 }); },
    /** The ride is over. */
    finish: (t) => { chord([F4, A4, C5, E5], t, { dur: 1.2 }); chord([C4, E4, G4, B4, D5, G5], t + 0.55, { roll: 0.06, dur: 3 }); },
    /** A new high score, or a new traveller level, after the finish. */
    record: (t) => chord([C5, D5, E5, G5, C6], t + 1.5, { roll: 0.09, gain: 0.09, dur: 2 }),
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
