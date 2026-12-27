// Time-domain broadband room-decay diagnostics. All powers are linear
// until conversion for plotting and regression.
export const db = (x) => (x > 0 ? 10 * Math.log10(x) : null)
const sum = (a, i = 0, j = a.length) => {
  let s = 0
  for (; i < j; i++) s += a[i]
  return s
}
const avg = (a, i, j) => sum(a, i, j) / (j - i)
function ols(points) {
  if (points.length < 5) return null
  const x = points.reduce((a, p) => a + p[0], 0) / points.length,
    y = points.reduce((a, p) => a + p[1], 0) / points.length
  let xy = 0,
    xx = 0,
    yy = 0
  for (const [u, v] of points) {
    xy += (u - x) * (v - y)
    xx += (u - x) ** 2
    yy += (v - y) ** 2
  }
  if (!(xy < 0 && xx > 0 && yy > 0)) return null
  const slope = xy / xx,
    intercept = y - slope * x
  return {
    slope,
    intercept,
    r2: Math.min(1, (xy * xy) / (xx * yy)),
    seconds: -60 / slope,
    rmse: Math.sqrt(Math.max(0, (yy - xy * slope) / points.length)),
  }
}
function integrate(power, noise, cut, compensation) {
  const out = new Array(cut)
  let a = compensation
  for (let i = cut - 1; i >= 0; i--) {
    a += power[i] - noise
    out[i] = a
  }
  if (!(a > 0)) return []
  return out.map((v) => db(v / a))
}
function regress(curve, dt, end) {
  const from = curve.findIndex((y) => y !== null && y <= -5)
  if (from < 0) return null
  let to = from
  while (to < curve.length && curve[to] !== null && curve[to] > -end) to++
  if (to === curve.length || curve[to] === null) return null
  const r = ols(curve.slice(from, to).map((v, i) => [(i + from) * dt, v]))
  return r ? { ...r, from, to } : null
}
function fits(curve, dt) {
  return { T20: regress(curve, dt, 25), T30: regress(curve, dt, 35) }
}
export function inspect(samples, fs) {
  if (!Number.isInteger(fs) || fs < 8000 || fs > 192000) throw Error('rate')
  if (
    !(samples instanceof Float64Array) ||
    samples.length < Math.ceil(0.12 * fs) ||
    samples.length > 20 * fs
  )
    throw Error('duration')
  let peak = 0,
    rails = 0
  for (let i = 0; i < samples.length; i++) {
    if (!Number.isFinite(samples[i]) || Math.abs(samples[i]) > 1) throw Error('range')
    if (Math.abs(samples[i]) >= 0.99996) rails++
    if (Math.abs(samples[i]) > Math.abs(samples[peak])) peak = i
  }
  if (Math.abs(samples[peak]) < 1e-12) throw Error('silence')
  const step = Math.round(fs / 1000),
    start = Math.max(0, peak - step),
    dt = step / fs
  const count = Math.floor((samples.length - start) / step)
  if (count * dt < 0.1) throw Error('short')
  const power = new Array(count)
  for (let i = 0, k = start; i < count; i++) {
    let a = 0
    for (let j = 0; j < step; j++) a += samples[k++] ** 2
    power[i] = a / step
  }
  const reference = avg(power, 0, 10)
  return { power, reference, step, start, dt, peak, rails }
}
// Locate the intersection of an estimated falling signal power and a
// stationary residual. Refit in a late, still audible range with blocks
// sized to span about 2 dB. The truncation correction is a geometric sum.
function horizon(p, dt, noise) {
  if (!(noise > 0)) return null
  let width = 6,
    fit,
    cross
  for (let iteration = 0; iteration < 4; iteration++) {
    const points = []
    for (let i = 0; i + width <= p.length; i += width) {
      const above = avg(p, i, i + width) - noise
      if (above > 0) points.push([(i + (width - 1) / 2) * dt, db(above / noise)])
    }
    if (!points.length) return null
    const top = Math.max(...points.map((a) => a[1]))
    const band = points.filter(
      ([x, y]) => y >= 8 && y <= Math.min(top - 2, iteration ? 32 : 55) && (!iteration || x < cross),
    )
    fit = ols(band)
    if (!fit || fit.seconds < 0.04 || fit.seconds > 40) return null
    cross = -fit.intercept / fit.slope
    if (cross <= 0) return null
    width = Math.max(2, Math.min(60, Math.round(fit.seconds / (30 * dt))))
  }
  const cut = Math.round(cross / dt)
  if (cut < 10 || cut > p.length) return null
  const first = noise * 10 ** ((fit.intercept + fit.slope * cut * dt) / 10)
  const compensation = first / -Math.expm1((Math.LN10 * fit.slope * dt) / 10)
  return { cut, compensation, trend: fit }
}
export function analyze(samples, fs) {
  const s = inspect(samples, fs),
    { power: p, reference, dt } = s
  const raw = integrate(p, 0, p.length, 0)
  const chunk = Math.floor(p.length / 25)
  const parts = Array.from({ length: 5 }, (_, i) =>
    avg(p, p.length - (5 - i) * chunk, p.length - (4 - i) * chunk),
  )
  const noise = [...parts].sort((a, b) => a - b)[2]
  const spread = parts.every((x) => x > 0) ? db(Math.max(...parts) / Math.min(...parts)) : null
  const issues = []
  if (s.rails >= 3) issues.push('clip')
  if (spread === null || spread > 7) issues.push('unstable')
  if (!noise || db(reference / noise) < 23) issues.push('contrast')
  const h = horizon(p, dt, noise)
  const output = {
    ...s,
    fs,
    noise,
    spread,
    issues,
    raw,
    baseline: fits(raw, dt),
    cut: 0,
    compensation: 0,
    corrected: [],
    fits: { T20: null, T30: null },
    trend: null,
  }
  if (!h) {
    issues.push('horizon')
    return output
  }
  Object.assign(output, h)
  if (h.cut > p.length - 5 * chunk) issues.push('tail')
  // Check that a model extrapolated from early blocks has not silently
  // crossed a hard edit. Expect observable energy 8 to 12 dB above noise.
  const supportAt = (d) => Math.max(0, Math.round(h.cut + d / (h.trend.slope * dt)))
  const lo = supportAt(12),
    hi = supportAt(8)
  output.support = hi > lo ? db(avg(p, lo, hi) / noise) : null
  if (output.support === null || output.support < 5) issues.push('unsupported')
  if (h.trend.r2 < 0.75) issues.push('trend')
  for (let i = h.cut + 10; i + 10 <= p.length; i += 10)
    if (avg(p, i, i + 10) > noise * 20) {
      issues.push('burst')
      break
    }
  const corrected = integrate(p, noise, h.cut, h.compensation)
  output.corrected = corrected
  output.fits = fits(corrected, dt)
  const alternatives = [-1.5, 1.5].map((v) => {
    const level = noise * 10 ** (v / 10),
      a = horizon(p, dt, level)
    return a ? fits(integrate(p, level, a.cut, a.compensation), dt) : {}
  })
  for (const [k, r] of Object.entries(output.fits)) {
    if (!r) continue
    r.margin = (h.cut - r.to) * dt * -h.trend.slope
    r.probes = alternatives.map((a) => a[k]?.seconds ?? null)
    r.reasons = [...issues]
    r.jump = 0
    for (let i = r.from; i < r.to; i++) r.jump = Math.max(r.jump, corrected[i] - corrected[i + 1])
    if (r.jump > 4) r.reasons.push('jump')
    if (r.margin < 7) r.reasons.push('margin')
    if (r.r2 < 0.975 || r.to - r.from < 12) r.reasons.push('linear')
    if (r.probes.some((t) => !t || Math.abs(t / r.seconds - 1) > 0.08)) r.reasons.push('sensitive')
    r.accepted = !r.reasons.length
  }
  return output
}
// Ablation for the benchmark. No truncation or missing-tail model.
export function subtractOnly(result) {
  return fits(integrate(result.power, result.noise, result.power.length, 0), result.dt)
}
