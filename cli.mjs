import fs from 'node:fs'
import { decode, fileLimit } from './wav.mjs'
import { experiment, logRecord, csv } from './report.mjs'
function fixed(x) {
  return Number.isFinite(x) ? x.toFixed(4) : '—'
}
try {
  const args = process.argv.slice(2)
  const mode = args[0] ?? '--demo'
  if (!['--demo', '--json', '--csv'].includes(mode) || args.length > 5) throw Error('usage')
  const [path, channel = '1', noise = path ? 'off' : '40', keep = '100'] = args.slice(1)
  if (!/^[12]$/.test(channel) || !/^\d+$/.test(keep) || !(noise === 'off' || /^\d+$/.test(noise)))
    throw Error('usage')
  const input = path ?? new URL('./surrey.wav', import.meta.url)
  const stat = fs.statSync(input)
  if (!stat.isFile() || stat.size > fileLimit) throw Error('size')
  const d = decode(fs.readFileSync(input)),
    x = d.channel(+channel - 1),
    level = noise === 'off' ? null : +noise
  const run = experiment(x, d.fs, level, +keep)
  if (mode === '--json') console.log(JSON.stringify(logRecord(run, path ? 'local' : 'surrey', +channel)))
  else if (mode === '--csv') process.stdout.write(csv(run))
  else {
    console.log(
      (path ? 'Local WAV' : 'Surrey IoSR · front centre') +
        ' | channel ' +
        channel +
        ' | ' +
        d.fs +
        ' Hz | keep ' +
        keep +
        '% | added noise ' +
        (level === null ? 'off' : '−' + level + ' dB'),
    )
    console.log('Broadband decay | full tail | corrected | fit check')
    for (const k of ['T20', 'T30']) {
      const a = run.summary.fits[k]
      console.log(
        [
          k,
          fixed(run.summary.baseline[k]?.seconds),
          a?.accepted ? fixed(a.seconds) : 'withheld',
          a?.accepted ? 'pass' : (a?.reasons ?? [...run.summary.issues, 'window']).join(', '),
        ].join(' | '),
      )
    }
    console.log('Seconds extrapolated to 60 dB. Full tail is an unchecked comparison.')
    if (!path)
      console.log(
        'Measured BRIR adapted from Jon Francombe (2017), doi:10.15126/surreydata.00813511, CC BY 4.0.',
      )
  }
} catch (e) {
  console.error('Cannot complete:', e.code || e.message)
  console.error('node cli.mjs [--demo|--json|--csv] [file.wav [1|2 [off|10..90 [10..100]]]]')
  process.exitCode = 1
}
