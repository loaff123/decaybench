import { strict as assert } from 'node:assert'
import fs from 'node:fs'
import { decode } from '../wav.mjs'
import { analyze } from '../engine.mjs'
import { synthetic, stress } from '../scenario.mjs'
import { experiment, csv } from '../report.mjs'
const bytes = fs.readFileSync('surrey.wav'),
  d = decode(bytes)
assert.deepEqual([d.channels, d.frames, d.bits, d.fs], [2, 65536, 16, 48000])
assert.throws(() => d.channel(2), /channel/)
const x = d.channel(0),
  a = experiment(x, d.fs, 40)
assert.deepEqual(a, experiment(x, d.fs, 40))
assert.equal(a.summary.fits.T20.accepted, true)
assert.equal(a.summary.fits.T30.accepted, false)
assert.equal(a.summary.fits.T20.seconds.toFixed(4), '0.2034')
assert(csv(a).trim().split('\n').length === a.summary.blocks + 1)
for (const factor of [0.03, 0.7]) {
  const scaled = experiment(
    x.map((v) => v * factor),
    d.fs,
    40,
  )
  assert(Math.abs(a.summary.fits.T20.seconds - scaled.summary.fits.T20.seconds) < 1e-10)
}
const change = (i, n) => {
  const b = Buffer.from(bytes)
  b.writeUInt32LE(n, i)
  return b
}
for (const bad of [
  bytes.subarray(0, 42),
  bytes.subarray(0, -1),
  change(0, 0),
  change(4, 5),
  change(16, 17),
  change(20, 6),
  change(24, 0),
  change(28, 99),
  change(32, 11),
  change(40, 99999999),
]) {
  assert.throws(() => decode(bad))
}
for (const [code, bits] of [
  [1, 16],
  [1, 24],
  [1, 32],
  [3, 32],
]) {
  const w = bits / 8,
    n = 4800
  const b = Buffer.alloc(44 + n * w)
  b.write('RIFF')
  b.writeUInt32LE(b.length - 8, 4)
  b.write('WAVEfmt ', 8)
  b.writeUInt32LE(16, 16)
  b.writeUInt16LE(code, 20)
  b.writeUInt16LE(1, 22)
  b.writeUInt32LE(24000, 24)
  b.writeUInt32LE(w * 24000, 28)
  b.writeUInt16LE(w, 32)
  b.writeUInt16LE(bits, 34)
  b.write('data', 36)
  b.writeUInt32LE(n * w, 40)
  for (const [j, v] of [-1, -0.5, 0, 0.25, 0.875].entries()) {
    if (code === 1) b.writeIntLE(v * 2 ** (bits - 1), 44 + j * w, w)
    else b.writeFloatLE(v, 44 + j * w)
  }
  assert.deepEqual(Array.from(decode(b).channel(0).slice(0, 5)), [-1, -0.5, 0, 0.25, 0.875])
  if (code === 3) {
    b.writeFloatLE(NaN, 44)
    assert.throws(() => decode(b).channel(0), /range/)
  }
}
const padded = Buffer.concat([bytes.subarray(0, 36), Buffer.from([255, 255]), bytes.subarray(36)])
padded.writeUInt32LE(18, 16)
padded.writeUInt32LE(padded.length - 8, 4)
assert.throws(() => decode(padded), /wav/)
padded.writeUInt16LE(0, 36)
assert.equal(decode(padded).frames, d.frames)
assert.throws(() => analyze(new Float64Array(9000), 8000), /silence/)
assert.throws(() => analyze(x, 3000), /rate/)
assert.throws(() => analyze(x.slice(-2000), 48000), /duration/)
assert.throws(() => analyze(new Float64Array(160001), 8000), /duration/)
assert.throws(() => stress(x, 48000, 0), /controls/)
const late = synthetic()
late[40000] = 0.9
assert.throws(() => stress(late, 24000, null, 30), /peak/)
const splice = synthetic(0.8, 90)
splice.fill(0, 350 * 24)
const clipped = synthetic().map((v) => Math.max(-1, Math.min(1, v / 0.04)))
const burst = synthetic()
burst[32000] = 0.14
for (const [v, level, issue] of [
  [splice, 45, 'unsupported'],
  [clipped, 40, 'clip'],
  [burst, null, 'burst'],
]) {
  const r = experiment(v, 24000, level).summary
  assert(r.issues.includes(issue), issue)
  assert(!r.fits.T20?.accepted && !r.fits.T30?.accepted)
}
console.log(
  'Determinism, scaling, WAV formats, 11 malformed containers, NaN, silence, late peak, hard cut, burst and clipping checked',
)
for (const [at, v, k] of [
  [350, 0.24, 'T20'],
  [500, 0.1, 'T30'],
]) {
  const w = synthetic()
  w[358 + at * 24] = v
  const f = analyze(w, 24000).fits[k]
  assert(!f.accepted && f.reasons.includes('jump'))
}
console.log('Isolated transient at each fit boundary rejected')
const { sweep } = await import('../report.mjs')
const levels = sweep(x, d.fs, 100)
assert.equal(levels.length, 11)
assert.equal(levels[6].T20, a.summary.fits.T20.seconds)
assert.equal(levels[10].T20, null)
