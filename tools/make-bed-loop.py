"""Turn "calm space music" (Clavier-Music, Pixabay) into the site's endless bed.

The whole song is the loop. It opens out of near silence (a 0.3 s lead-in) and
ends on its own fade, so the fade is folded back onto the opening: the last
notes ring on under the first glockenspiel hit, exactly as the next repeat
will hear them, and the seam is a point where the signal is continuous.

A slow level rider then halves the song's swings in loudness (it runs from
-19 LUFS sections to a -10 peak), computed circularly so it too is periodic.
Output: the loop padded with 1 s of its own continuation either side.

The site's bed.mp3 was made with:
  python -I tools/make-bed-loop.py clavier-music-calm-space-music-312291.mp3 \
      public/sfx/bed.mp3 seam-preview.mp3 0.3213 150.5 6 2
(start just before the first note, end where the last full bar ends, 6 s of
the song's fade folded under the opening, level swings halved).
"""
import subprocess, sys
import numpy as np
from scipy.signal import butter, sosfiltfilt

SR = 48000

def load(path):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-ac', '2', '-ar', str(SR), '-f', 'f32le', '-'],
                         capture_output=True, check=True).stdout
    return np.frombuffer(raw, dtype=np.float32).astype(np.float64).reshape(-1, 2)

def enc(x, path, br):
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f64le', '-ar', str(SR), '-ac', '2', '-i', '-',
                    '-c:a', 'libmp3lame', '-b:a', br, path], input=x.astype(np.float64).tobytes(), check=True)

def main(src, out_mp3, out_preview, a_s, b_s, tail_s, ratio):
    x = load(src)
    a, b, T = int(a_s * SR), int(b_s * SR), int(tail_s * SR)
    loop = x[a:b].copy()
    # The loop starts 4 ms before the first note, where the song is not quite
    # at zero; a 2 ms ramp makes that step a slope, not a click.
    r = int(0.002 * SR)
    loop[:r] *= np.linspace(0, 1, r)[:, None]
    tail = x[b:b + T].copy()
    # The very end of the tail fades to nothing, so nothing is cut off mid-sound.
    tail *= np.linspace(1, 0, len(tail))[:, None] ** 2
    loop[: len(tail)] += tail
    L = len(loop)

    # Slow level rider: loudness over 3 s windows, smoothed over ~8 s, both circular.
    mono = loop.mean(axis=1)
    hp = sosfiltfilt(butter(2, 60, btype='high', fs=SR, output='sos'), np.tile(mono, 3))[L: 2 * L]
    hop = SR // 10
    win = 3 * SR
    p = np.concatenate([hp, hp[:win]]) ** 2
    c = np.concatenate([[0], np.cumsum(p)])
    centres = np.arange(0, L, hop)
    ms = np.array([(c[i + win] - c[i]) / win for i in centres])
    db = 10 * np.log10(ms + 1e-12)
    ref = np.median(db)
    gain_db = -(1 - 1 / ratio) * (db - ref)
    k = int(8 / 0.1)
    ker = np.hanning(2 * k + 1); ker /= ker.sum()
    g = np.convolve(np.concatenate([gain_db[-k:], gain_db, gain_db[:k]]), ker, mode='valid')
    g = np.clip(g, -6, 6)
    # Back to samples (window centre is 1.5 s after its start), circularly.
    t_c = (centres + win // 2) % L
    order = np.argsort(t_c)
    tc, gc = t_c[order], g[order]
    tc = np.concatenate([tc - L, tc, tc + L]); gc = np.concatenate([gc, gc, gc])
    env = 10 ** (np.interp(np.arange(L), tc, gc) / 20)
    loop *= env[:, None]

    P = SR
    full = np.concatenate([loop[-P:], loop, loop[:P]])
    full *= 10 ** (-1 / 20) / np.max(np.abs(full))
    enc(full, out_mp3, '80k')
    pv = np.concatenate([loop[-15 * SR:], loop[: 15 * SR]])  # the seam, centred
    pv *= 10 ** (-1 / 20) / np.max(np.abs(pv))
    enc(pv, out_preview, '128k')
    d = np.abs(np.diff(loop[:, 0])); seam = abs(loop[0, 0] - loop[-1, 0])
    print('loop', round(L / SR, 3), 's; seam step percentile', round(float((d < seam).mean() * 100), 2),
          '; rider range dB', round(float(g.min()), 2), round(float(g.max()), 2))

if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2], sys.argv[3], float(sys.argv[4]), float(sys.argv[5]), float(sys.argv[6]),
         float(sys.argv[7]))
