import { decode, fileLimit } from './wav.mjs'
import { synthetic } from './scenario.mjs'
import { experiment, sweep } from './report.mjs'
let measured
self.onmessage = async ({ data: s }) => {
  try {
    let d
    if (s.source === 'synthetic') {
      const x = synthetic(0.8, 75, 16)
      d = { fs: 24000, channels: 1, channel: () => x }
    } else if (s.source === 'local') {
      if (!s.file || s.file.size > fileLimit) throw Error('size')
      d = decode(new Uint8Array(await s.file.arrayBuffer()))
    } else {
      if (!measured) {
        const res = await fetch('./surrey.wav')
        if (!res.ok) throw Error('load')
        measured = decode(new Uint8Array(await res.arrayBuffer()))
      }
      d = measured
    }
    const x = d.channel(s.ear - 1)
    if (s.sweep) {
      postMessage({ series: sweep(x, d.fs, s.keep) })
      return
    }
    const original = experiment(x, d.fs).summary
    const run = experiment(x, d.fs, s.add ? s.noise : null, s.keep)
    postMessage({ original, run, channels: d.channels })
  } catch (e) {
    postMessage({ error: e.message })
  }
}
