"""Conditional numerical cross-check of block power, energy curves and fits.

Condition on the engine's estimated log-power trend. Recompute the cut,
compensation, floor, energy curves and regression statistics independently.
The separate stress experiment tests how well these choices work.
"""
import base64
from collections import Counter
from itertools import batched
import json
from pathlib import Path
import subprocess

import numpy as np
import scipy
from scipy.io import wavfile
from scipy.stats import linregress

ROOT = Path(__file__).resolve().parents[1]
SEED = 292751
COUNT = 128
BRIDGE = """
import {readFileSync} from 'node:fs'
import {analyze} from './engine.mjs'
for (const {fs,data} of JSON.parse(readFileSync(0,'utf8'))) {
  const bytes = Buffer.from(data,'base64')
  const x = Float64Array.from({length:bytes.length/8}, (_,i)=>bytes.readDoubleLE(i*8))
  const {start,step,power,raw,corrected,noise,cut,compensation,trend,fits,baseline} = analyze(x,fs)
  const arr = v => Array.from(v ?? [])
  console.log(JSON.stringify({start,step,power:arr(power),raw:arr(raw),
    corrected:arr(corrected),noise,cut,compensation,trend,fits,baseline}))
}
"""


def require(condition, message):
    if not condition:
        raise AssertionError(message)


def inputs():
    fs, stereo = wavfile.read(ROOT / 'surrey.wav')
    require(fs == 48000 and stereo.dtype == np.int16 and stereo.shape[1] == 2, 'fixture')
    for ear, channel in zip(('left', 'right'), stereo.T):
        yield ear, fs, channel.astype(float) / 32768

    rng = np.random.default_rng(SEED)
    rates = [8000, 11025, 16000, 22050, 32000, 44100, 48000, 96000]
    for i in range(COUNT):
        fs = rates[i % len(rates)]
        rt = rng.uniform(0.21, 1.24)
        size = int(fs * (1.6 * rt + 0.25))
        onset = int(rng.uniform(0.005, 0.05) * fs)
        t = np.arange(size - onset) / fs
        amplitude = rng.uniform(0.02, 0.05)
        floor = amplitude * 10 ** (-rng.uniform(42, 56) / 20)
        x = rng.normal(0, floor, size)
        x[onset:] += amplitude * rng.normal(size=len(t)) * 10 ** (-3 * t / rt)
        x[onset] = (-1) ** i * 8 * amplitude
        yield str(i), fs, x


def analyse_batch(batch):
    payload = [{'fs': fs, 'data': base64.b64encode(x.astype('<f8')).decode()}
               for _, fs, x in batch]
    result = subprocess.run(['node', '--input-type=module', '-e', BRIDGE], cwd=ROOT,
                            input=json.dumps(payload), text=True, check=True,
                            stdout=subprocess.PIPE)
    return list(map(json.loads, result.stdout.splitlines()))


def decay(power, compensation=0):
    tail = np.cumsum(power[::-1], dtype=np.longdouble)[::-1] + compensation
    require(tail[0] > 0, 'total')
    with np.errstate(divide='ignore', invalid='ignore'):
        return np.asarray(10 * np.log10(np.where(tail > 0, tail / tail[0], np.nan)), float)


def regression(curve, dt, depth):
    lo = np.flatnonzero(curve <= -5)[0]
    hi = np.flatnonzero(curve <= -5 - depth)[0]
    times = np.arange(lo, hi) * dt
    fit = linregress(times, curve[lo:hi])
    residual = curve[lo:hi] - (fit.intercept + fit.slope * times)
    return {'from': lo, 'to': hi, 'seconds': -60 / fit.slope, 'slope': fit.slope,
            'intercept': fit.intercept, 'r2': fit.rvalue ** 2,
            'rmse': np.sqrt(np.mean(residual ** 2))}


def compare(case, result):
    _, fs, x = case
    step = int(fs / 1000 + 0.5)
    start = max(0, int(np.argmax(np.abs(x))) - step)
    require(start == result['start'] and step == result['step'], 'block grid')
    n = (len(x) - start) // step
    blocks = x[start:start + n * step].reshape(n, step)
    power = np.square(blocks).mean(axis=1)
    require(n == len(result['power']) and np.allclose(
        power, result['power'], rtol=1e-11, atol=0), 'power')
    size = n // 25
    floor = np.median(power[-5 * size:].reshape(5, size).mean(axis=1))
    require(np.isclose(floor, result['noise'], rtol=1e-11, atol=0), 'noise')

    # Sum the infinite geometric series from the first omitted block.
    # The fitted straight line is supplied in dB above the noise floor.
    trend = result['trend']
    delta = trend['slope'] * step / fs
    cut = int(-trend['intercept'] / delta + 0.5)
    require(0 < cut <= n and cut == result['cut'], 'cut')
    ratio = np.longdouble(10) ** (delta / 10)
    extra = floor * 10 ** (trend['intercept'] / 10) * ratio ** cut / (1 - ratio)
    require(np.isclose(extra, result['compensation'], rtol=1e-10, atol=0), 'compensation')
    maxima = Counter()
    checked = Counter()
    for method, key in [('baseline', 'raw'), ('fits', 'corrected')]:
        if key == 'raw':
            curve = decay(power)
        else:
            curve = decay(power[:cut] - floor, extra)
        observed = np.array(result[key], dtype=float)
        require(len(observed) == len(curve) and np.allclose(
            curve, observed, atol=1e-7, rtol=0, equal_nan=True), key)
        maxima['dB'] = max(maxima['dB'], float(np.nanmax(abs(curve - observed))))
        for depth in (20, 30):
            label = f'T{depth}'
            fit = result[method].get(label)
            if fit is None:
                continue
            ref = regression(curve, step / fs, depth)
            for bound in ('from', 'to'):
                require(fit[bound] == ref.pop(bound), bound)
            for field, target in ref.items():
                error = abs(float(fit[field]) - target)
                require(error < (1e-6 if field == 'seconds' else 1e-7), field)
                maxima[field] = max(maxima[field], float(error))
            checked[method + '_' + label] += 1
    return maxima, checked


def mutations(case, result):
    trials = [(result[key], 2, key) for key in ('power', 'raw', 'corrected')]
    trials.extend((result, key, key) for key in ('noise', 'cut', 'compensation'))
    for field in ['from', 'to', 'seconds', 'intercept', 'slope', 'r2', 'rmse']:
        trials.append((result['fits']['T20'], field, field))
    for obj, key, reason in trials:
        saved = obj[key]
        obj[key] += 1 if key in ('from', 'to', 'cut') else 0.012
        try:
            compare(case, result)
        except AssertionError as exc:
            require(str(exc) == reason, 'unexpected rejection')
        else:
            raise AssertionError('accepted mutated ' + reason)
        finally:
            obj[key] = saved
    return len(trials)


def main():
    # Closed-form infinite geometric tail at the chosen step, including omitted energy.
    for rt in (0.22, 0.76, 1.89):
        step = 0.001
        ratio = 10 ** (-6 * step / rt)
        p = ratio ** np.arange(2000)
        curve = decay(p, ratio ** len(p) / (1 - ratio))
        for depth in (20, 30):
            require(abs(regression(curve, step, depth)['seconds'] - rt) < 1e-10,
                    'geometric reference')
    counts, worst = Counter(), Counter()
    checked = rejected = 0
    for batch in batched(inputs(), 8):
        for case, result in zip(batch, analyse_batch(batch), strict=True):
            try:
                error, fits = compare(case, result)
                if case[0] in ('left', 'right'):
                    require(fits['fits_T20'] == 1, 'missing measured T20')
                if not rejected and fits['fits_T20']:
                    rejected = mutations(case, result)
                worst |= error
                counts.update(fits)
                checked += 1
            except Exception as exc:
                raise AssertionError(f'case {case[0]}, {case[1]} Hz') from exc
    require(checked == COUNT + 2 and len(counts) == 4
            and min(counts.values()) >= 100 and rejected == 13, 'insufficient checks')
    print(json.dumps(dict(seed=SEED, synthetic=COUNT, measured_channels=2,
                          fits=counts, max_absolute_error=worst, mutations_rejected=rejected,
                          numpy=np.__version__, scipy=scipy.__version__)))


if __name__ == '__main__':
    main()
