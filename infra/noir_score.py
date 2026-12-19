"""Render the original two variations of 'Останній трамвай'.
Requires NumPy and libmp3lame. All sound is synthesized here, no samples.
Run from the repository root. Not a runtime or release build dependency.
"""
from pathlib import Path
from ctypes import CDLL, c_float, c_int, c_void_p, create_string_buffer
from ctypes.util import find_library
from functools import lru_cache
import numpy as np

RATE = 32000
TAU = 2 * np.pi
# Four-bar phrases, minor sixth, half diminished and altered dominants.
CHART = [
    (38, [53, 57, 60, 64]), (33, [52, 56, 61, 65]),
    (38, [53, 57, 59, 64]), (36, [52, 55, 58, 62]),
    (29, [52, 55, 57, 60]), (34, [50, 53, 56, 60]),
    (28, [50, 55, 58, 65]), (33, [49, 55, 58, 64]),
    (31, [50, 53, 57, 58]), (36, [52, 55, 58, 62]),
    (29, [52, 55, 57, 60]), (34, [50, 53, 57, 60]),
    (28, [50, 55, 58, 62]), (33, [49, 55, 58, 65]),
    (38, [53, 57, 59, 64]), (33, [49, 55, 58, 64]),
]
# Entry offset, concert pitch in MIDI numbers and duration in beats.
MELODY = [
    [(1.68, 69, .3), (2, 72, .61), (2.67, 74, 1.17)],
    [(.03, 73, 1.72), (2.65, 69, .25), (3, 65, .83)],
    [(.68, 64, .27), (1, 65, .45), (1.68, 69, 1.75)], [],
    [(.7, 67, .26), (1, 69, .52), (1.67, 72, .28), (2, 76, 1.3)],
    [(.03, 75, .62), (.68, 74, 1.71), (3, 72, .5)],
    [(0, 70, 1.46), (1.7, 67, .27), (2, 65, 1.3)],
    [(1, 61, .56), (1.68, 64, .28), (2, 69, .75)],
    [(.02, 70, 2.2), (2.7, 69, .25), (3, 67, .54)],
    [(.68, 64, .28), (1, 67, .51), (1.67, 70, .3), (2, 74, 1.12)],
    [(0, 72, 2.4)], [(1.68, 69, .28), (2, 65, .58), (2.67, 62, .86)],
    [(0, 64, 1.35), (1.68, 67, .26), (2, 70, 1.1)],
    [(.68, 69, .26), (1, 65, .5), (1.66, 61, 1.5)],
    [(0, 62, 2.8)], [],
]

def encode(path, samples):
    lame = CDLL(find_library('mp3lame'))
    lame.lame_init.restype = c_void_p
    handle = c_void_p(lame.lame_init())
    lame.lame_set_num_channels(handle, 1)
    lame.lame_set_in_samplerate(handle, RATE)
    lame.lame_set_brate(handle, 112)
    lame.lame_set_quality(handle, 2)
    assert lame.lame_init_params(handle) >= 0
    data = np.ascontiguousarray(samples, dtype=np.float32)
    buf = create_string_buffer(2 * len(data) + 8192)
    n = lame.lame_encode_buffer_ieee_float(handle, c_void_p(data.ctypes.data), None, len(data), buf, len(buf))
    assert n > 0
    tail = create_string_buffer(8192)
    end = lame.lame_encode_flush(handle, tail, len(tail))
    assert end >= 0
    lame.lame_close(handle)
    path.write_bytes(buf.raw[:n] + tail.raw[:end])

def render(night):
    rng = np.random.default_rng(1931 + int(night))
    beat = 60 / (68 if night else 84)
    length = int(beat * 4 * len(CHART) * RATE)
    mix = np.zeros(length + RATE * 6)
    @lru_cache(None)
    def keys(note, bass):
        t = np.arange(int(RATE * (1.6 if bass else 3.7))) / RATE
        x = TAU * 440 * 2 ** ((note - 69) / 12) * t
        partials = [1, .77, .36, .12, .21, .091, .038] if bass else [1, .38, .25, .077, .06, .035, .015]
        y = np.zeros_like(t)
        for i, a in enumerate(partials, 1):
            w = x * i * (1 + i*i*.000064)
            y += a * (np.sin(w) + .62*np.sin(w*1.0017)) * np.exp(-(1.45 if bass else .81)*i**.66*t)
        noise = rng.normal(size=len(t))
        y += .5*np.exp(-t*72)*np.convolve(noise, np.ones(12)/12, 'same')
        return y * (1 - np.exp(-t*220))

    def add(offset, y, gain):
        i = max(0, int((offset*beat + rng.uniform(-.011, .012))*RATE))
        mix[i:i+len(y)] += gain*y
    def piano(at, note, duration, gain, bass=False):
        sample = keys(note,bass)
        t = np.arange(len(sample))/RATE
        add(at, sample * np.exp(-15*np.maximum(0,t-duration*beat)),gain)
    def brass(at, note, duration):
        t = np.arange(int(RATE*(duration*beat+.14)))/RATE
        hz = 440 * 2 ** ((note-69)/12)
        vibrato = .003*np.sin(5.2*TAU*t)*np.minimum(t*2.1,1)
        phi = hz*TAU*np.cumsum(1 + vibrato - .036*np.exp(-26*t))/RATE
        env = (1-np.exp(-22*t))*np.minimum(1,np.maximum(0,(t[-1]-t)/.17))
        y = np.sin(phi) + .59*np.sin(2*phi)+.45*np.sin(3*phi)+.18*np.sin(4*phi)+.09*np.sin(5*phi)
        add(at,y*env*(1-.2*t/t[-1]),.116)
    for i,(root, chord) in enumerate(CHART):
        bar = 4*i
        nxt = CHART[(i+1)%16][0]
        for j,n in enumerate([root, chord[0]-12, root+7, nxt+(1 if i%2 else -1)]):
            if night and j%2: continue
            piano(bar+j,n,.92 if not night else 1.48,.165 if j%2==0 else .115,True)
        for offset,duration,gain in ([(.02,2.6,.065)] if night else
            ([(.01,1.16,.065),(2.66,.63,.05)] if i%2==0 else [(.66,.56,.064),(2,1.37,.05)])):
            for j,n in enumerate(chord):
                piano(bar+offset+j*.018,n,duration,gain)
        for off,n,d in MELODY[i]:
            if night or i in (3,6,7,11,13,14):
                piano(bar+off,n,d,.104)
            else:
                brass(bar+off,n,d)
        if i in (3,7,11,15):
            for k,n in enumerate(chord[::-1]):piano(bar+2.33+k*.333,n+12,.65,.056)
        for j in range(4):
            t = np.arange(int(RATE*beat))/RATE
            noise=rng.normal(size=len(t))
            brush=np.diff(np.convolve(noise,np.ones(6)/6,'same'),prepend=0)
            add(bar+j,brush*(.3+.7*np.sin(np.pi*t/beat)**2),.04 if night else .067)
            if j%2:
                add(bar+j,noise*np.exp(-t*28),.012 if night else .038)
                if not night:add(bar+j+.66,brush*np.exp(-t*20),.063)
            else:
                add(bar+j,np.sin(TAU*(51*t-.76*np.exp(-36*t)))*np.exp(-t*17),.082)
    out = mix[:length].copy()
    out[:len(mix)-length] += mix[length:]
    wet = out.copy()
    for delay, amplitude in ((.043,.091),(.061,.075),(.093,.065),(.143,.05),(.227,.04),(.346,.03),(.51,.02)):
        wet += np.roll(out,int(delay*RATE))*amplitude
    result = .8*np.tanh(wet*1.12)
    path = Path('client/public/assets/score') / ('midnight.mp3' if night else 'tram.mp3')
    path.parent.mkdir(parents=True,exist_ok=True)
    encode(path,result)
    print(path,round(len(result)/RATE,1),'seconds',float(np.max(abs(result))),float(np.sqrt(np.mean(result**2))),flush=True)

if __name__ == '__main__':
    render(False)
    render(True)
