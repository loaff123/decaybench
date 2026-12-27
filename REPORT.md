# Reading a decay in noise

A 1.36 s impulse response can produce a 7 s reverberation estimate. The fit extrapolates a slope to a 60 dB drop. If the integrated tail is dominated by stationary noise, that slope can describe how much recording time remains.

The [Room EQ Wizard manual](https://www.roomeqwizard.com/rewv5_help.pdf#page=85) describes the T20 and T30 windows and the role of regression quality. [pyrato](https://pyrato.readthedocs.io/en/develop/modules/edc.html) documents Schroeder integration, Chu noise subtraction and Lundeby-style tail compensation. DecayBench implements its own block-based variant. Its practical contribution is a reproducible what-if experiment around the same recording, including refusal reasons, raw curves and an ablation. Demand for this workflow among room measurement users is inferred. There was no user study or formal standards validation.

## What is estimated

1. [Decode](wav.mjs) an ordinary uncompressed WAV without resampling or summing ears. [Start](engine.mjs) one block before the first absolute maximum, bounded at zero. A block has round(sample rate / 1000) samples. Discard any incomplete final block. Use the actual block duration dt. A strong later reflection may set the origin. The reported peak time is file-relative, while curve times start at the analysis origin.
2. Let P[i] be mean squared amplitude. Estimate stationary noise power N as the median of five consecutive chunk means ending at the last block, each of length floor(block count / 25). The first ten blocks define the reference for contrast and the added noise control.
3. Regress log signal power relative to N against block-centre time, after subtracting N in linear power. Start with groups of six blocks. Keep points 8 to 55 dB above N, excluding the top 2 dB. In three further fits use groups spanning roughly 2 dB (2–60 blocks), cap at 32 dB and stop before the previous intersection. Require at least five points, negative slope and extrapolated time between 0.04 and 40 s. Round the zero crossing to block K. A crossing outside [10, block count] is unusable.
4. If the final trend is a + bt dB, integrate backwards using the following geometric missing-tail model.

```text
q = 10^(b dt / 10)
C = N × 10^((a + b K dt) / 10) / (1 − q)
E[i] = C + sum(P[j] − N, j = i ... K−1)
D[i] = 10 log10(E[i] / E[0])
```

The raw baseline sums all P to the recording end. The subtraction-only comparison sums P − N to the end without C. Each curve is normalised separately. Nonpositive energies are gaps. The algorithm leaves local increases visible. The returned compensation uses summed block-power units.

5. Fit a line by ordinary least squares from the first block at or below −5 dB until just before the first block at or below −25 dB for T20 or −35 dB for T30. Require a continuous window with both crossings. The time is −60 divided by slope in dB/s. Recompute the intersection, correction and fit for two alternative noise powers, ±1.5 dB from N.

### Why a value can be withheld

The following are engineering guardrails selected for this tool. The fit window conventions follow common practice. The thresholds have no claim to certification.

- Flag at least three near-rail samples (absolute value ≥ 0.99996), absent noise, contrast below 23 dB, a silent tail chunk or chunk spread over 7 dB. A cut inside the noise measurement interval or trend R² below 0.75 is suspect.
- Check for observed power at least 5 dB above N where the trend predicts 12 to 8 dB. Reject a ten-block mean over 20 N in nonoverlapping chunks starting ten blocks past K.
- Require at least 12 regression blocks, R² ≥ 0.975 and at least 7 dB between the fit end and K at the trend slope. Reject any single drop above 4 dB through the lower crossing or a missing probe or probe shift over 8%.

[Review fixtures](tests/check.mjs) include an abrupt 350 ms edit followed by added noise. Before the support check, a nominal 0.8 s response passed with T30 around 0.624 s. A transient near the lower crossing passed with T20 around 1.001 s before the jump check. Both now fail. Additional controls include clipping, late bursts, missing peaks, silence and malformed chunks. Thresholds informed by these counterexamples need further independent validation.

## What the tests found

### Known target

[Benchmark](tests/benchmark.mjs) and [raw summaries](results.json). In 720 trials the signal is Gaussian noise with amplitude envelope 10^(−3t/T) plus independent stationary Gaussian noise. Nominal T is the exponential energy-decay parameter. It is not an exact finite-realisation fit. Duration is 1.9 T, with T in {0.24, 0.55, 0.95, 1.7} seconds, four sample rates (8, 16, 24 and 44.1 kHz) and 30 trials per T and noise level. Seed = 80231 + 1000 × attenuation + trial index + round(100 T). [Generator](scenario.mjs) uses a 32-bit linear congruential stream and Box–Muller. Synthetic noise attenuation here refers to nominal onset power. The interactive intervention instead scales a fixed sequence against the original first ten blocks, trims the end, then re-detects the peak. A common gain prevents overflow.

Median absolute relative errors use nearest-rank quantiles and the same samples, rates, analysis start, regression procedure and fit window for all three methods. The table pairs only returned corrected estimates with both alternatives available. No rejected fit is counted as a success. Separate ungated counts, high percentiles, failures and worst seeds are in the JSON. The order of the three-way arrays is full, subtract only, corrected.

| Attenuation | Fit | Paired / total | Full tail | Subtract only | Corrected |
|---|---|---:|---:|---:|---:|
| 40–50 dB | T20 | 360/360 | 4.559% | 0.716% | 0.718% |
| 40–50 dB | T30 | 238/360 | 22.402% | 0.513% | 0.472% |
| 65 dB | T20 | 120/120 | 0.603% | 0.661% | 0.661% |
| 20 or 30 dB | T20 | 0/240 | — | — | — |

The main gain in these T20 trials comes from subtracting noise. Tail modelling added no median advantage over that simpler alternative. With quiet backgrounds the raw baseline even had a small edge. The 40–50 dB T20 95th percentile was 2.75%, worst 6.34% (seed 125271). At 30 dB many potentially useful estimates are withheld. A short-recording probe rejected the 20% and 30% crops. A mixture of 0.28 and 1.2 s decays with relative amplitude 0.2 passed both windows at 1.053 and 1.122 s. A pass cannot rule out a second decay.

### Measured responses

[All 288 records](room.json) and [reproduction](tests/room.py) cover the 24 loudspeakers and both ears of one dummy head at one angle in one room. The bundled example is part of this set. There is no known broadband target. Compare each method's absolute fractional change relative to its own original reading on the same channel. Keep only pairs where the corrected fit passed before and after and both comparators are available. The same seed 3023 is reused across levels and channels. These correlated cases are a sensitivity test.

| Added noise | Passed / 48 | Paired | Median full drift | Subtract only | Corrected |
|---|---:|---:|---:|---:|---:|
| Off | 19 | 19 | 0% | 0% | 0% |
| −55 dB | 47 | 19 | 2.26% | 0.031% | 0.349% |
| −45 dB | 47 | 19 | 112.20% | 0.186% | 1.155% |
| −40 dB | 47 | 19 | 3371.77% | 0.702% | 1.836% |
| −35 dB | 45 | 18 | 3526.02% | 2.861% | 3.060% |
| −30 dB | 7 | 1 | 3360.87% | 4.167% | 3.222% |

Of the 29 original refusals, 25 involved an unstable floor. Adding stationary noise can conceal that instability. At −40 dB the worst paired corrected drift was 8.36%. Subtraction alone gave lower median drift there. The last row has one pair and offers little evidence. No generalisation to other rooms, coloured backgrounds, RT by octave, or speech intelligibility is warranted.

### Independent checks and resources

[Python reference](tests/reference.py) and [results](reference.json). NumPy and SciPy recompute the peak, power, noise estimator, cut, geometric correction, curves and regressions conditional on the JS trend slope and intercept. The comparison covers 128 independent synthetic draws (PCG64 seed 292751, eight rates) plus both measured example channels. For 520 numerical fits before gating the largest difference was 7.55 × 10⁻¹⁵ s. Thirteen deliberate corruptions failed. This checks implementation consistency. It does not independently validate the trend estimator or thresholds.

Linux x64, Node 24.22.3, Python 3.12.14. One warmed 10 s, 48 kHz input took 8.8 ms for the engine on one JS thread, excluding generation, file parsing and rendering. Process high-water RSS was 103,416 KiB including earlier trials. Timing varies with load. Analysis is linear in samples plus blocks, with bounded passes. The [browser worker](worker.mjs) runs comparisons locally. A sweep repeats analysis eleven times. The [browser test](tests/browser.cjs) uses Chromium 156 at 1280×940 and emulated touch at 390×844. It checks controls, keyboard, refresh, invalid input, local import, CSV parity, SVG parsing, JSON, resource errors and selected axe tags. Automated checks do not cover all assistive technologies or physical phones.

## Rebuild the measured example

See [NOTICE.md](NOTICE.md) for the CC BY 4.0 source and changes. The [extractor](tests/extract.py) and room test check the source digest before reading the MATLAB file. With the README test environment installed, run these optional commands in a clean checkout.

```sh
curl -fsSL 'https://raw.githubusercontent.com/IoSR-Surrey/IoSR_ListeningRoom_BRIRs/d36af1bbd0f4083a9f9ee678ff8f499044e851a7/IoSR_ListeningRoom_BRIRs_MATLAB/angle_0.0.mat' -o angle.mat
.venv/bin/python tests/extract.py angle.mat example.wav
cmp example.wav surrey.wav
.venv/bin/python tests/room.py angle.mat > measured.json
cmp measured.json room.json
```

The static build contains original code and the credited measurement. No third-party runtime dependency is shipped. Optional test dependencies include SciPy and NumPy (BSD-3-Clause with separate bundled notices), Playwright (Apache-2.0), axe-core (MPL-2.0) and optional macOS fsevents (MIT). The source archive excludes installed packages, caches and original MATLAB data.
