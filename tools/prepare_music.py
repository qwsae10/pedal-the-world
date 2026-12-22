"""Gets the ride music ready: same loudness, no silence at the ends, small files.

The originals are not kept in this repository; assets/music/CREDITS.md says who
made each track and where to download it. Put them in one folder and run:

    python3 tools/prepare_music.py FOLDER assets/music/ride

Needs numpy, soundfile and pyloudnorm.
"""
import sys
from pathlib import Path

import numpy as np
import pyloudnorm as pyln
import soundfile as sf

LOUDNESS = -16.0      # LUFS, the same for every track
PEAK = 0.89           # about -1 dB
LONGEST_S = 210       # longer tracks fade out here
FADE_OUT_S = 5.0

# name in the game: name of the downloaded file
TRACKS = {
    'smooth-sailing': 'SmoothSailingFullTrack.mp3',
    'tropical-contact': 'TropicalContact.mp3',
    'latin-house': 'LatinHouseBed.mp3',
    'spanish-summer': 'SpanishSummer.mp3',
    'samba-isobel': 'Samba Isobel.mp3',
    'disco-lounge': 'Disco Lounge.mp3',
    'chill-wave': 'Chill Wave.mp3',
    'cuban-sandwich': 'Cuban Sandwich.mp3',
    'walking-away': 'Walking Away.mp3',
    'summer-break': 'Summer Break.mp3',
}


def prepare(source, target):
    sound, rate = sf.read(source, dtype='float32', always_2d=True)
    loud = np.flatnonzero(np.abs(sound).max(axis=1) > 0.004)
    sound = sound[max(0, loud[0] - rate // 50):loud[-1] + 1]
    if len(sound) > LONGEST_S * rate:
        sound = sound[:LONGEST_S * rate]
        fade = int(FADE_OUT_S * rate)
        sound[-fade:] *= (np.linspace(1, 0, fade, dtype='float32') ** 2)[:, None]
    gain = 10 ** ((LOUDNESS - pyln.Meter(rate).integrated_loudness(sound)) / 20)
    sound *= gain
    # Quiet originals can have peaks that would now clip: round them off gently.
    over = np.abs(sound) > PEAK * 0.8
    knee = PEAK * 0.2
    sound[over] = np.sign(sound[over]) * (PEAK * 0.8 + knee * np.tanh((np.abs(sound[over]) - PEAK * 0.8) / knee))
    sf.write(target, sound, rate, format='MP3', subtype='MPEG_LAYER_III', bitrate_mode='VARIABLE', compression_level=0.55)
    return len(sound) / rate, float(over.mean())


if __name__ == '__main__':
    source_dir, target_dir = Path(sys.argv[1]), Path(sys.argv[2])
    target_dir.mkdir(parents=True, exist_ok=True)
    for name, file in TRACKS.items():
        target = target_dir / f'{name}.mp3'
        seconds, rounded = prepare(source_dir / file, target)
        print(f'{name:18s} {seconds:5.0f} s  {target.stat().st_size / 1e6:4.1f} MB  {rounded:.3%} of samples rounded off')
