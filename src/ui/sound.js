// Sound effects, made in code with Web Audio: no files to load. Browsers only
// allow sound after a tap, so call unlock() from a tap handler (starting a ride).
import { el } from './dom.js';

/**
 * @param {{volume?: number, muted?: boolean}} [opts]  volume is 0..1. Whether sound is on is a rider setting; the app passes it in.
 */
export function createSound({ volume = 0.5, muted: startMuted = false } = {}) {
  let ctx = null;
  let master = null;
  let muted = !!startMuted;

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
    osc.frequency.setValueAtTime(freq, at);
    if (slideTo > 0) osc.frequency.exponentialRampToValueAtTime(slideTo, at + dur);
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

  // Notes: C5 523, E5 659, G5 784, A5 880, C6 1047, E6 1319.
  const sounds = {
    /** A right answer: three bright notes going up. */
    correct: (t) => run([659.25, 880, 1318.5], t, 0.09, { type: 'triangle', dur: 0.3 }),
    /** A wrong answer: two soft notes going down. Gentle, never a buzzer. */
    wrong: (t) => { tone(233, t, 0.28, { gain: 0.28, slideTo: 196 }); tone(175, t + 0.16, 0.36, { gain: 0.28, slideTo: 147 }); },
    /** A wrong choice falls off the board. */
    drop: (t) => tone(540, t, 0.1, { type: 'triangle', gain: 0.16, slideTo: 380 }),
    /** She reached the flag. */
    flag: (t) => run([783.99, 1046.5], t, 0.1, { dur: 0.26, gain: 0.26 }),
    /** A streak multiplier kicks in. */
    streak: (t) => run([523.25, 659.25, 783.99, 1046.5, 1318.5], t, 0.06, { type: 'triangle', dur: 0.2, gain: 0.24 }),
    /** Flying to a new country. */
    fly: (t) => rush(t, 0.7, 260, 2600),
    /** A mile or kilometre done. */
    split: (t) => run([987.77, 1318.5], t, 0.08, { dur: 0.18, gain: 0.2 }),
    /** A country stamped in the passport for the first time. */
    stamp: (t) => { tone(196, t, 0.12, { type: 'triangle', gain: 0.35, slideTo: 98 }); run([1046.5, 1568], t + 0.12, 0.09, { dur: 0.3, gain: 0.22 }); },
    /** A sprint is starting. */
    sprint: (t) => run([440, 440, 880], t, 0.16, { type: 'square', dur: 0.12, gain: 0.12 }),
    /** A sprint won. */
    sprintWon: (t) => run([659.25, 783.99, 1046.5, 1318.5, 1568], t, 0.07, { type: 'triangle', dur: 0.22, gain: 0.24 }),
    /** The clock has run out: this is the last one. */
    lastOne: (t) => run([880, 880], t, 0.18, { dur: 0.14, gain: 0.22 }),
    /** The ride is over. */
    finish: (t) => run([523.25, 659.25, 783.99, 1046.5], t, 0.13, { type: 'triangle', dur: 0.4 }),
    /** A new high score, after the finish. */
    record: (t) => run([1046.5, 1318.5, 1568, 2093], t + 0.6, 0.08, { dur: 0.35, gain: 0.22 }),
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
    get muted() { return muted; },
    setMuted(v) {
      muted = !!v;
    },
  };
}

/**
 * A button that turns the sound effects on and off.
 * @param {(on: boolean) => void} [onChange]  to save the choice
 */
export function createSoundToggle(sound, onChange = () => {}) {
  const b = el('button', { type: 'button', class: 'btn sound-toggle' });
  const render = () => {
    b.textContent = sound.muted ? '🔇 Sound off' : '🔊 Sound on';
    b.setAttribute('aria-pressed', String(!sound.muted));
  };
  b.addEventListener('click', () => {
    sound.setMuted(!sound.muted);
    render();
    onChange(!sound.muted);
    sound.play('drop');
  });
  render();
  return b;
}
