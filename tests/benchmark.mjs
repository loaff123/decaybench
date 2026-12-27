import assert from 'node:assert/strict'
import fs from 'node:fs'
import { analyze, subtractOnly } from '../engine.mjs'
import { synthetic, stress } from '../scenario.mjs'
import { decode } from '../wav.mjs'
import { experiment } from '../report.mjs'
const quantile = (values, q) =>
  values.length ? [...values].sort((a, b) => a - b)[Math.ceil(q * values.length) - 1] : null
const stats = (a) => ({
  n: a.length,
  median: quantile(a, 0.5),
  p95: quantile(a, 0.95),
  worst: quantile(a, 1),
})
const rows = []
const rates = [8000, 16000, 24000, 44100]
for (const level of [20, 30, 40, 45, 50, 65]) {
  for (const rt of [0.24, 0.55, 0.95, 1.7]) {
    for (let k = 0; k < 30; k++) {
      const seed = 80231 + 1000 * level + k + Math.round(100 * rt),
        fs = rates[k % rates.length]
      const x = synthetic(rt, level, seed, fs, rt * 1.9)
      const r = analyze(x, fs),
        sub = subtractOnly(r)
      for (const name of ['T20', 'T30']) {
        const a = r.fits[name]
        rows.push({
          seed,
          rt,
          fs,
          level,
          name,
          raw: r.baseline[name]?.seconds ?? null,
          subtract: sub[name]?.seconds ?? null,
          corrected: a?.seconds ?? null,
          accepted: a?.accepted ?? false,
          issues: a?.reasons ?? [...r.issues, 'window'],
        })
      }
    }
  }
}
function summarize(name, levels) {
  const set = rows.filter((r) => r.name === name && levels.includes(r.level))
  const pass = set.filter((r) => r.accepted)
  const paired = pass.filter((r) => r.raw !== null)
  const err = (xs, key) =>
    stats(xs.filter((r) => r[key] !== null).map((r) => Math.abs(r[key] / r.rt - 1)))
  const trio = paired.filter((r) => r.subtract !== null)
  const worst = pass.sort(
    (a, b) => Math.abs(b.corrected / b.rt - 1) - Math.abs(a.corrected / a.rt - 1),
  )[0]
  return {
    name,
    levels,
    n: set.length,
    accepted: pass.length,
    pairedFull: err(paired, 'raw'),
    pairedCorrected: err(paired, 'corrected'),
    allFull: err(set, 'raw'),
    allSubtract: err(set, 'subtract'),
    ungated: err(set, 'corrected'),
    threeWay: [err(trio, 'raw'), err(trio, 'subtract'), err(trio, 'corrected')],
    worst,
    firstRejection: set.find((r) => !r.accepted),
  }
}
const byNoise = ['T20', 'T30'].flatMap((k) =>
  [[40, 45, 50], [20], [30], [40], [45], [50], [65]].map((levels) => summarize(k, levels)),
)
const wav = decode(fs.readFileSync('surrey.wav')),
  measured = []
for (const c of [0, 1]) {
  const input = wav.channel(c)
  for (const level of [null, 60, 50, 45, 40, 35, 30, 25, 20]) {
    const r = experiment(input, wav.fs, level).summary
    const a = r.fits.T20
    measured.push({
      ear: c + 1,
      level,
      full: r.baseline.T20?.seconds,
      subtract: r.subtract.T20?.seconds,
      estimate: a?.seconds,
      accepted: !!a?.accepted,
      issues: a?.reasons ?? [...r.issues, 'window'],
    })
  }
}
const trials = []
for (const keep of [20, 30, 45, 60, 80, 100]) {
  const x = synthetic(0.9, 45, 3023, 24000, 1.8)
  const r = analyze(x.slice(0, Math.floor((keep * x.length) / 100)), 24000)
  trials.push({
    keep,
    contrast: 10 * Math.log10(r.reference / r.noise),
    t20: r.fits.T20?.seconds,
    accepted: !!r.fits.T20?.accepted,
    reasons: r.fits.T20?.reasons ?? r.issues,
  })
}
const nonlinear = []
for (const relative of [0.5, 0.2, 0.05]) {
  const x = synthetic(0.28, 65, 5),
    y = synthetic(1.2, 60, 9)
  for (let i = 0; i < x.length; i++) x[i] += relative * y[i]
  const r = analyze(x, 24000)
  nonlinear.push({ relative, t20: r.fits.T20, t30: r.fits.T30 })
}
const long = synthetic(2, 48, 7821, 48000, 10)
const t = performance.now(),
  fit = analyze(long, 48000).fits.T20
const cpu = { ms: performance.now() - t, peakKiB: process.resourceUsage().maxRSS, seconds: fit?.seconds }
console.log(
  JSON.stringify(
    {
      node: process.version,
      platform: process.platform,
      arch: process.arch,
      byNoise,
      measured,
      trials,
      nonlinear,
      cpu,
    },
    null,
    2,
  ),
)
const a = byNoise[0]
assert(
  a.accepted >= a.n * 0.85 &&
    a.pairedCorrected.n === a.accepted &&
    a.pairedCorrected.median < 0.05 &&
    a.pairedCorrected.median < a.pairedFull.median,
)
assert(cpu.ms < 1000 && cpu.peakKiB < 262144 && fit?.accepted)
assert.equal(byNoise[1].accepted, 0)
assert(trials.slice(0, 2).every((x) => !x.accepted))
