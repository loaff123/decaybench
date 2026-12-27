import { inspect, analyze, db, subtractOnly } from './engine.mjs'
import { stress } from './scenario.mjs'

export function experiment(input, fs, level = null, keep = 100, seed = 3023) {
  const result = analyze(stress(input, fs, level, keep, seed), fs)
  const original = inspect(input, fs)
  if (original.rails >= 3 && !result.issues.includes('clip')) {
    result.issues.push('clip')
    for (const f of Object.values(result.fits))
      if (f) {
        f.reasons.push('clip')
        f.accepted = false
      }
  }
  const { power, raw, corrected, ...rest } = result
  const summary = {
    ...rest,
    inputFrames: input.length,
    inputPeak: original.peak,
    inputRails: original.rails,
    contrast: db(rest.reference / rest.noise),
    blocks: power.length,
    subtract: subtractOnly(result),
  }
  if (!Number.isFinite(summary.contrast)) summary.contrast = null
  return { result, summary, level, keep, seed }
}
export function logRecord(run, source, ear) {
  const { summary, level, keep, seed } = run
  return { format: 'decaybench/1', source, ear, level, keep, seed, summary }
}
export function csv({ result: r }) {
  const rows = ['seconds,mean_square,full_db,corrected_db']
  for (let i = 0; i < r.power.length; i++)
    rows.push([i * r.dt, r.power[i], r.raw[i], r.corrected[i]].join(','))
  return rows.join('\n') + '\n'
}
// A common random sequence isolates the effect of changing its level.
// Return only accepted fits. This series is a sensitivity check.
export function sweep(x, fs, keep) {
  return [null, 65, 60, 55, 50, 45, 40, 35, 30, 25, 20].map((level) => {
    try {
      const { summary: s } = experiment(x, fs, level, keep)
      const value = (k) => (s.fits[k]?.accepted ? s.fits[k].seconds : null)
      return {
        level,
        T20: value('T20'),
        T30: value('T30'),
        full20: s.baseline.T20?.seconds ?? null,
        peak: s.peak,
      }
    } catch (e) {
      if (!['peak', 'short', 'silence'].includes(e.message)) throw e
      return { level, T20: null, T30: null, full20: null, error: e.message }
    }
  })
}
