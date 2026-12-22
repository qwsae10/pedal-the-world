#!/usr/bin/env python3
"""Composes and records the ride music: assets/music/tunes/NAME-{base,beat,tune}.ogg.

Every tune is original, written below as chords, rhythms and a melody. Each is
one 16-bar loop in three layers that start together: base (chords and bass),
beat (percussion and strumming) and tune (the melody). src/ui/music.js brings
the layers in as the rider pedals.

Needs: fluidsynth, the FluidR3 GM sound font (MIT licence), and
  pip install mido numpy soundfile pyloudnorm
Usage (from the project root):  python3 tools/make_music.py [name ...]
"""
import os, random, subprocess, sys, tempfile
import mido, numpy as np, pyloudnorm, soundfile as sf

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'assets', 'music', 'tunes')
FONT = '/usr/share/sounds/sf2/FluidR3_GM.sf2'
RATE = 44100
TARGET_LUFS = -18.0        # every tune, all layers together
PPQ = 480
MAJOR = [0, 2, 4, 5, 7, 9, 11]
MINOR = [0, 2, 3, 5, 7, 8, 10]

# General MIDI instruments
PIANO, EPIANO, GLOCK, VIBES, MARIMBA, ACCORDION, NYLON, STEEL, CLEAN = 0, 4, 9, 11, 12, 21, 24, 25, 27
ABASS, FBASS, STRINGS, PIZZ, CLARINET, FLUTE, RECORDER, WHISTLE, KALIMBA, STEELDRUM = 32, 33, 48, 45, 71, 73, 74, 78, 108, 114
# Percussion notes
KICK, RIM, CLAP, SNARE, HAT, SHAKER, TAMB, CONGA_HI, CONGA_LO, BONGO_HI, BONGO_LO, CLAVE, BRUSH, RIDE, TRI = (
    36, 37, 39, 38, 42, 82, 54, 63, 64, 60, 61, 75, 40, 51, 81)

# A melody is written as "degree:beats" by bar. 1 is the key note, 8 the octave
# above, 0 the note below 1, "-" a rest.
TUNES = {
    'sunday-road': dict(
        key=67, scale=MAJOR, bpm=102, beats=4, swing=0.10,
        chords='1 5 6 4 1 5 4 5 6 4 1 5 1 5 4 1'.split(),
        chord_voice=(STEEL, 'strum', 74), pad=(STRINGS, 34), bass=(FBASS, 'walk', 86),
        drums=[(KICK, [0, 2], 78), (CLAP, [1, 3], 50), (SHAKER, [0, .5, 1, 1.5, 2, 2.5, 3, 3.5], 44), (TAMB, [1, 3], 30)],
        lead=(WHISTLE, 78, 12), second=(GLOCK, 52, 12),
        melody="""3:1 5:.5 5:.5 6:1 5:1 | 2:1 3:.5 2:.5 0:1 -:1 | 1:1 3:.5 3:.5 5:1 3:1 | 4:.5 3:.5 1:2 -:1
                  3:1 5:.5 5:.5 6:1 5:1 | 5:1 7:.5 5:.5 2:1 -:1 | 4:.5 5:.5 6:1 4:1 1:1 | 2:3 -:1
                  8:1.5 6:.5 3:1 -:1 | 6:1.5 4:.5 1:1 -:1 | 3:.5 5:.5 8:1 5:1 3:1 | 2:3 -:1
                  3:1 5:.5 5:.5 6:1 5:1 | 2:1 3:.5 2:.5 0:1 2:1 | 4:.5 6:.5 5:1 4:1 2:1 | 1:3 -:1"""),
    'island-breeze': dict(
        key=60, scale=MAJOR, bpm=98, beats=4, swing=0.0,
        chords='1 4 5 1 1 4 5 1 4 1 5 6 4 5 1 1'.split(),
        chord_voice=(NYLON, 'offbeat', 70), pad=(MARIMBA, 0), bass=(FBASS, 'calypso', 88),
        drums=[(KICK, [0, 2], 66), (CONGA_LO, [1.5, 3.5], 62), (CONGA_HI, [1, 3], 50), (SHAKER, [0, .5, 1, 1.5, 2, 2.5, 3, 3.5], 40), (CLAVE, [0, 1.5, 3], 26)],
        lead=(STEELDRUM, 86, 12), second=(MARIMBA, 56, 0),
        melody="""5:.75 5:.75 3:.5 5:1 6:1 | 6:.75 6:.75 4:.5 1:1 -:1 | 5:.75 5:.75 4:.5 2:1 4:1 | 3:.75 2:.75 1:1.5 -:1
                  5:.75 5:.75 3:.5 8:1 5:1 | 6:.75 8:.75 6:.5 4:1 -:1 | 7:.75 6:.75 5:.5 2:1 4:1 | 3:.75 2:.75 1:1.5 -:1
                  6:1 8:1 6:.5 4:.5 -:1 | 5:1 8:1 5:.5 3:.5 -:1 | 2:.75 4:.75 5:.5 7:1 5:1 | 6:2.5 -:1.5
                  4:.75 4:.75 6:.5 8:1 6:1 | 5:.75 5:.75 4:.5 2:1 0:1 | 1:.75 3:.75 5:.5 3:1 1:1 | 1:2.5 -:1.5"""),
    'old-town-waltz': dict(
        key=65, scale=MAJOR, bpm=132, beats=3, swing=0.0,
        chords='1 1 6 6 4 4 5 5 1 1 6 6 2 5 1 1 4 4 1 1 5 5 6 6 1 1 6 6 2 5 1 1'.split(),
        chord_voice=(ACCORDION, 'waltz', 50), pad=(STRINGS, 30), bass=(ABASS, 'waltz', 90),
        drums=[(BRUSH, [1, 2], 26), (TRI, [0], 18), (RIM, [2], 20)],
        lead=(CLARINET, 72, 0), second=(PIZZ, 54, 12),
        melody="""5:2 6:1 | 5:1 3:2 | 1:2 3:1 | 6:3 | 6:2 8:1 | 6:1 4:2 | 5:3 | -:3
                  5:2 6:1 | 5:1 3:2 | 1:2 3:1 | 6:3 | 6:1 4:1 2:1 | 5:1 4:1 2:1 | 1:3 | -:3
                  8:2 6:1 | 4:1 6:2 | 5:2 3:1 | 1:3 | 2:1 4:1 5:1 | 7:2 5:1 | 8:3 | 6:2 -:1
                  5:2 6:1 | 5:1 3:2 | 1:2 3:1 | 6:3 | 6:1 4:1 2:1 | 5:1 7:1 5:1 | 8:3 | -:3"""),
    'coastline': dict(
        key=69, scale=MAJOR, bpm=112, beats=4, swing=0.0,
        chords='1 6 2 5 1 6 2 5 4 5 3 6 2 5 1 1'.split(), sevenths=True,
        chord_voice=(NYLON, 'bossa', 72), pad=(EPIANO, 34), bass=(ABASS, 'bossa', 88),
        drums=[(RIM, [0, 1.5, 3], 40), (SHAKER, [0, .5, 1, 1.5, 2, 2.5, 3, 3.5], 38), (KICK, [0, 1.5, 2, 3.5], 48)],
        lead=(FLUTE, 74, 0), second=(VIBES, 56, 0),
        melody="""5:1.5 3:.5 5:1 7:1 | 6:2.5 3:.5 1:1 | 4:1.5 2:.5 4:1 6:1 | 5:3 -:1
                  5:1.5 3:.5 5:1 8:1 | 6:2.5 5:.5 3:1 | 2:1 4:1 6:1 4:1 | 5:2 2:1 -:1
                  6:1.5 8:.5 6:1 4:1 | 5:1.5 7:.5 5:1 2:1 | 3:1 5:1 7:1 5:1 | 6:3 -:1
                  4:1.5 2:.5 4:1 6:1 | 5:1.5 4:.5 2:1 0:1 | 1:3 3:.5 5:.5 | 8:2 -:2"""),
    'market-day': dict(
        key=62, scale=MAJOR, bpm=108, beats=4, swing=0.06,
        chords='1 1 4 1 1 6 5 5 4 1 4 5 1 4 5 1'.split(),
        chord_voice=(CLEAN, 'pluck', 60), pad=(STRINGS, 0), bass=(ABASS, 'walk', 90),
        drums=[(BONGO_LO, [0, 1.5, 2.5], 60), (BONGO_HI, [1, 2, 3, 3.5], 48), (CLAP, [1, 3], 34), (TAMB, [.5, 1.5, 2.5, 3.5], 26), (KICK, [0, 2], 58)],
        lead=(KALIMBA, 96, 12), second=(PIZZ, 66, 0),
        melody="""1:.5 3:.5 5:.5 3:.5 5:1 6:1 | 5:.5 3:.5 1:.5 3:.5 5:1 -:1 | 6:.5 8:.5 6:.5 4:.5 6:1 4:1 | 5:.5 3:.5 2:.5 3:.5 1:1 -:1
                  1:.5 3:.5 5:.5 3:.5 5:1 8:1 | 6:.5 5:.5 3:.5 5:.5 6:1 -:1 | 5:.5 7:.5 5:.5 4:.5 2:1 4:1 | 5:2 -:2
                  8:1 6:.5 8:.5 6:1 4:1 | 5:1 3:.5 5:.5 3:1 1:1 | 4:.5 6:.5 8:.5 6:.5 4:1 6:1 | 7:1.5 6:.5 5:1 -:1
                  1:.5 3:.5 5:.5 3:.5 5:1 6:1 | 6:.5 8:.5 6:.5 4:.5 6:1 -:1 | 5:.5 4:.5 2:.5 4:.5 5:.5 4:.5 2:1 | 1:2 -:2"""),
    'evening-glow': dict(
        key=65, scale=MAJOR, bpm=88, beats=4, swing=0.14,
        chords='1 3 4 5 1 3 4 5 6 3 4 1 2 5 1 1'.split(), sevenths=True,
        chord_voice=(EPIANO, 'soft', 66), pad=(STRINGS, 36), bass=(FBASS, 'soft', 84),
        drums=[(KICK, [0, 2.5], 60), (BRUSH, [1, 3], 34), (HAT, [0, .5, 1, 1.5, 2, 2.5, 3, 3.5], 26)],
        lead=(VIBES, 78, 12), second=(NYLON, 52, 0),
        melody="""5:1.5 3:.5 1:2 | 3:1.5 5:.5 7:2 | 6:1.5 4:.5 1:2 | 2:3 -:1
                  5:1.5 3:.5 1:2 | 3:1.5 5:.5 7:2 | 8:1.5 6:.5 4:2 | 5:3 -:1
                  6:1 8:1 6:1 3:1 | 5:3 -:1 | 4:1 6:1 8:1 6:1 | 5:3 -:1
                  4:1.5 2:.5 6:2 | 5:1.5 4:.5 2:2 | 3:1.5 5:.5 3:1 1:1 | 1:2.5 -:1.5"""),
}


def pitch(t, degree):
    d = degree - 1
    return t['key'] + 12 * (d // 7) + t['scale'][d % 7]


def chord_notes(t, root):
    """The chord on a scale degree, voiced around middle C."""
    notes = [pitch(t, root + k) for k in ((0, 2, 4, 6) if t.get('sevenths') and root != 5 else (0, 2, 4))]
    return sorted({52 + (n - 52) % 12 for n in notes})


class Layer:
    """Collects notes on MIDI channels, with a player's small unevenness that repeats exactly each loop."""
    def __init__(self, t, seed):
        self.t, self.rng, self.notes, self.programs = t, random.Random(seed), [], {}

    def channel(self, program):
        if program not in self.programs:
            self.programs[program] = [c for c in range(16) if c != 9][len(self.programs)]
        return self.programs[program]

    def add(self, program, note, at, beats, velocity, drum=False):
        if velocity <= 0:
            return
        if abs(at % 1 - .5) < 1e-6:
            at += self.t['swing'] * .5
        at += self.rng.gauss(0, .006)
        ch = 9 if drum else self.channel(program)
        self.notes.append((max(0, at), beats, ch, note, int(min(120, max(8, velocity + self.rng.gauss(0, 4))))))

    def render(self, total, folder):
        """Plays the loop twice and keeps the second time round, so notes ringing over the end carry into the start."""
        track = mido.MidiTrack()
        events = []
        for loop in range(2):
            for at, beats, ch, note, vel in self.notes:
                on = at + loop * total
                events += [(on, 1, 'note_on', ch, note, vel), (on + beats, 0, 'note_off', ch, note, 0)]
        for program, ch in self.programs.items():
            track.append(mido.Message('program_change', channel=ch, program=program))
        now = 0
        for at, _, kind, ch, note, vel in sorted(events):
            tick = round(at * PPQ)
            track.append(mido.Message(kind, channel=ch, note=note, velocity=vel, time=tick - now))
            now = tick
        midi = mido.MidiFile(ticks_per_beat=PPQ)
        midi.tracks.append(mido.MidiTrack([mido.MetaMessage('set_tempo', tempo=round(60e6 / self.t['bpm']))]))
        midi.tracks.append(track)
        mid, wav = os.path.join(folder, 'x.mid'), os.path.join(folder, 'x.wav')
        midi.save(mid)
        subprocess.run(['fluidsynth', '-ni', '-g', '0.5', '-r', str(RATE), '-F', wav, FONT, mid], check=True, capture_output=True)
        audio, _ = sf.read(wav)
        n = round(total * 60 / self.t['bpm'] * RATE)
        audio = np.pad(audio, ((0, max(0, 2 * n - len(audio))), (0, 0)))
        return audio[n:2 * n]


def compose(name, t):
    seed = sum(map(ord, name))
    base, beat, tune = Layer(t, seed), Layer(t, seed + 1), Layer(t, seed + 2)
    bars, per = len(t['chords']), t['beats']
    voice, style, loud = t['chord_voice']
    bass, bass_style, bass_loud = t['bass']
    pad, pad_loud = t['pad']
    for b, ch in enumerate(t['chords']):
        root, at = int(ch), b * per
        notes = chord_notes(t, root)
        low = 36 + (pitch(t, root) - 36) % 12
        fifth = low + 7 if low + 7 <= 50 else low - 5
        for n in notes:
            base.add(pad, n, at, per * .98, pad_loud)
        for beat_at, n, length, v in {
            'walk': [(0, low, .9, 0), (1.5, low, .4, -14), (2, fifth, .9, -4), (3, low, .8, -10)],
            'calypso': [(0, low, 1.3, 0), (1.5, fifth, .9, -6), (3, low + 12, .8, -12)],
            'waltz': [(0, low if b % 2 == 0 else fifth, 1.4, 0)],
            'bossa': [(0, low, 1.3, 0), (1.5, low, .4, -12), (2, fifth, 1.3, -4), (3.5, fifth, .4, -12)],
            'soft': [(0, low, 2.2, 0), (2.5, fifth, 1.2, -10)],
        }[bass_style]:
            base.add(bass, n, at + beat_at, length, bass_loud + v)
        # strums and plucks: (when, which notes, how long, louder or softer)
        everything = range(len(notes))
        part = beat if style in ('strum', 'offbeat', 'pluck') else base
        for beat_at, which, length, v in {
            'strum': [(0, everything, .9, 0), (1, everything, .4, -12), (1.5, everything, .4, -18), (2.5, everything, .4, -14), (3, everything, .8, -8)],
            'offbeat': [(x + .5, everything, .35, -4 * (x % 2)) for x in range(4)],
            'waltz': [(1, everything, .7, 0), (2, everything, .7, -6)],
            'bossa': [(0, everything, .9, 0), (1, everything, .4, -8), (2.5, everything, .9, -4)],
            'pluck': [(x * .5, [[0, 2, 1, 2][x % 4]], .5, -6 * (x % 2)) for x in range(8)],
            'soft': [(0, everything, 2.3, 0), (2.5, everything, 1.3, -12)],
        }[style]:
            for k, i in enumerate(which):
                part.add(voice, notes[i % len(notes)] + (12 if style == 'pluck' else 0), at + beat_at + k * .018, length, loud + v)
        if part is beat:   # the base has to stand on its own while she rests
            for i, n in enumerate(notes):
                base.add(NYLON, n, at + i * per / 4, per / 2, 54)
        for note, hits, v in t['drums']:
            for h in hits:
                beat.add(None, note, at + h, .2, v + (5 if h == 0 else 0), drum=True)
    lead, lead_loud, lead_up = t['lead']
    second, second_loud, second_up = t['second']
    chordal = strong = 0
    for b, bar in enumerate(x for line in t['melody'].split('\n') for x in line.split('|')):
        at, notes = b * per, chord_notes(t, int(t['chords'][b]))
        for token in bar.split():
            degree, beats = token.split(':')
            beats = float(beats)
            if degree != '-':
                n = pitch(t, int(degree))
                tune.add(lead, n + (lead_up if n + lead_up <= 89 else 0), at, beats * .92, lead_loud + (6 if at % per == 0 else 0))
                if at % per == 0 or at % per == per / 2:
                    strong += 1
                    chordal += n % 12 in {x % 12 for x in notes}
            elif beats >= 1:   # answer the melody in its rests
                for k in range(int(beats * 2)):
                    tune.add(second, notes[k % len(notes)] + 12 + second_up, at + k * .5, .45, second_loud - 3 * k)
            at += beats
        assert abs(at - (b + 1) * per) < 1e-6, f'{name}: bar {b + 1} has {at - b * per} beats'
    assert b + 1 == bars, f'{name}: {b + 1} bars of melody for {bars} chords'
    return {'base': base, 'beat': beat, 'tune': tune}, bars * per, chordal / strong


def main():
    os.makedirs(OUT, exist_ok=True)
    meter = pyloudnorm.Meter(RATE)
    for name in sys.argv[1:] or TUNES:
        t = TUNES[name]
        layers, total, fit = compose(name, t)
        with tempfile.TemporaryDirectory() as folder:
            audio = {k: v.render(total, folder) for k, v in layers.items()}
        # Balance the layers against each other, then bring the whole tune to the target.
        for k, want in {'base': -21.0, 'beat': -24.5, 'tune': -20.5}.items():
            audio[k] = audio[k] * 10 ** ((want - meter.integrated_loudness(audio[k])) / 20)
        mix = sum(audio.values())
        gain = 10 ** ((TARGET_LUFS - meter.integrated_loudness(mix)) / 20)
        peak = np.abs(mix * gain).max()
        for k, a in audio.items():
            a = a * gain
            sf.write(os.path.join(OUT, f'{name}-{k}.ogg'), a if k == 'base' else a.mean(axis=1), RATE, format='OGG', subtype='VORBIS')
        print(f'{name}: {len(mix) / RATE:.1f} s, peak {20 * np.log10(peak):.1f} dBFS, melody on the chord {fit:.0%}')


if __name__ == '__main__':
    main()
