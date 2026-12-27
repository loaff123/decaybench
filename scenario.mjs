import { inspect } from './engine.mjs'
function random(seed) {
  let state = seed >>> 0
  const u = () => ((state = (Math.imul(state, 1664525) + 1013904223) >>> 0) + 0.5) / 4294967296
  return () => Math.sqrt(-2 * Math.log(u())) * Math.sin(2 * Math.PI * u())
}
export function synthetic(rt = 0.8, floor = 45, seed = 16, fs = 24000, duration = 2) {
  const draw = random(seed),
    noise = 10 ** (-floor / 20)
  return Float64Array.from(
    { length: Math.round(fs * duration) },
    (_, i) => 0.1 * (draw() * 10 ** ((-3 * i) / (fs * rt)) + draw() * noise),
  )
}
// Keep full-file reference fixed as the observation time changes.
export function stress(input, fs, level = null, keep = 100, seed = 3023) {
  if (
    !Number.isInteger(keep) ||
    keep < 10 ||
    keep > 100 ||
    !(level === null || (Number.isInteger(level) && level >= 10 && level <= 90))
  )
    throw Error('controls')
  const out = input.slice(0, Math.round((input.length * keep) / 100))
  const { reference, peak } = inspect(input, fs)
  if (peak >= out.length) throw Error('peak')
  if (level === null) return out
  const draw = random(seed),
    amp = Math.sqrt(reference) * 10 ** (-level / 20)
  let scale = 1
  for (let i = 0; i < out.length; i++) {
    out[i] += amp * draw()
    scale = Math.max(scale, Math.abs(out[i]))
  }
  if (scale > 1) for (let i = 0; i < out.length; i++) out[i] /= scale
  return out
}
