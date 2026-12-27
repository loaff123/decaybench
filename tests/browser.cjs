const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const http = require('node:http')
const { chromium } = require('playwright')

const prefix = '/decaybench/'
const root = process.env.STATIC_ROOT || path.resolve(__dirname, '..')
const files = new Set([
  'index.html',
  'site.css',
  'app.mjs',
  'engine.mjs',
  'chart.mjs',
  'scenario.mjs',
  'wav.mjs',
  'report.mjs',
  'worker.mjs',
  'surrey.wav',
  'NOTICE.md',
  'LICENSE',
])
const types = { mjs: 'text/javascript', html: 'text/html', css: 'text/css', wav: 'audio/wav' }
const server = http.createServer((req, res) => {
  const name = req.url.slice(prefix.length) || 'index.html'
  if (req.method !== 'GET' || !req.url.startsWith(prefix) || !files.has(name))
    return res.writeHead(404).end()
  res.setHeader('Content-Type', types[name.split('.').at(-1)] || 'text/plain')
  res.end(fs.readFileSync(path.join(root, name)))
})
const fixture = fs.readFileSync(path.join(__dirname, '..', 'surrey.wav'))

function checkCSV(text, result) {
  const lines = text.trim().split(/\r?\n/)
  assert.equal(lines.shift(), 'seconds,mean_square,full_db,corrected_db')
  assert.equal(lines.length, result.power.length)
  for (const [i, line] of lines.entries()) {
    const cells = line.split(',')
    assert.equal(cells.length, 4)
    const expected = [i * result.dt, result.power[i], result.raw[i], result.corrected[i]]
    for (const [j, value] of expected.entries()) {
      if (value == null) assert.equal(cells[j], '')
      else assert(cells[j] !== '' && Math.abs(+cells[j] - value) < 1e-8, 'bad CSV cell ' + i + ',' + j)
    }
  }
}

async function run(browser, url, width, expected) {
  const mobile = width < 500
  const p = await browser.newPage({
    viewport: { width, height: mobile ? 844 : 940 },
    isMobile: mobile,
    hasTouch: mobile,
  })
  p.setDefaultTimeout(24000)
  const errors = [],
    issues = [],
    requests = []
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('console', (e) => {
    if (e.type() === 'error') errors.push(e.text())
  })
  p.on('requestfailed', (r) => errors.push([r.url(), r.failure()?.errorText]))
  p.on('response', (r) => {
    if (!r.ok() && r.status() !== 304) errors.push([r.url(), r.status()])
  })
  p.on('request', (r) => requests.push([r.method(), r.url()]))
  const get = (id) => p.locator('#' + id)
  const click = (id) => (mobile ? get(id).tap() : get(id).click())
  const wait = () => p.waitForFunction(() => !document.querySelector('#json').disabled)
  const value = (s) =>
    p.waitForFunction(
      (target) =>
        document.querySelector('#value').textContent.trim() === target &&
        !document.querySelector('#json').disabled,
      s,
    )
  async function set(id, option) {
    await get(id).selectOption(option)
    await wait()
    assert.equal(await get(id).inputValue(), option)
  }
  async function scan(name) {
    assert(
      await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      'overflow at ' + name,
    )
    const violations = await p.evaluate(async () => {
      const audit = await window.axe.run(document, {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa'] },
      })
      return audit.violations.map((v) => [v.id, v.nodes.map((n) => n.target)])
    })
    if (violations.length) issues.push({ name, violations })
    if (process.env.CAPTURE)
      await p.screenshot({
        path: path.join(process.env.CAPTURE, width + '-' + name + '.png'),
        fullPage: true,
      })
  }
  async function download(id) {
    const event = p.waitForEvent('download')
    await click(id)
    const file = await event
    assert(
      file
        .suggestedFilename()
        .toLowerCase()
        .endsWith('.' + id),
    )
    return fs.readFileSync(await file.path(), 'utf8')
  }
  const summary = async () => JSON.parse(await download('json'))
  const upload = (buffer) =>
    get('file').setInputFiles({
      name: 'test-response.wav',
      mimeType: 'audio/wav',
      buffer,
    })
  const reset = async () => {
    await click('reset')
    await value('0.2034 s')
  }

  try {
    await p.goto(url)
    await value('0.2034 s')
    await p.addScriptTag({ path: require.resolve('axe-core/axe.min.js') })
    await scan('demo')
    assert.equal(await get('source').inputValue(), 'surrey')
    assert.equal(await get('mode').inputValue(), 'T20')
    assert(await get('add').isChecked())
    const first = await summary()
    assert.equal(first.format, 'decaybench/1')
    assert.equal(first.level, 40)
    assert.equal(first.keep, 100)
    assert.equal(first.summary.fs, 48000)
    assert.equal(first.summary.fits.T20.accepted, true)
    assert.equal(first.summary.fits.T30.accepted, false)
    assert(Math.abs(first.summary.fits.T20.seconds - expected.fits.T20.seconds) < 1e-9)
    if (process.env.CAPTURE)
      fs.writeFileSync(path.join(process.env.CAPTURE, width + '-summary.json'), JSON.stringify(first))
    checkCSV(await download('csv'), expected)
    assert(
      await p.evaluate(
        (raw) => {
          const doc = new DOMParser().parseFromString(raw, 'image/svg+xml')
          return (
            doc.documentElement.localName === 'svg' &&
            !doc.querySelector('parsererror') &&
            !!doc.querySelector('path,polyline')
          )
        },
        await download('svg'),
      ),
    )
    await click('graph')
    const probe = await get('probe').textContent()
    await get('graph').press('ArrowRight')
    assert.notEqual(await get('probe').textContent(), probe)

    await click('zoom')
    await get('graph').press('End')
    assert.match(await get('probe').textContent(), /1327/)
    await click('zoom')
    await click('sweep')
    await wait()
    const series = (await summary()).series
    assert.equal(series.length, 11)
    assert.equal(series[6].T20, first.summary.fits.T20.seconds)
    assert.equal(series[6].T30, null)
    await scan('sweep')
    await get('seriesRows').locator('button').last().click()
    await value('—')
    await reset()
    await set('mode', 'T30')
    await value('—')
    assert((await get('reason').textContent()).trim())
    await click('lang')
    await wait()
    assert.match(await p.locator('html').getAttribute('lang'), /^zh/)
    await scan('fail')
    await set('mode', 'T20')
    await value('0.2034 s')
    await get('noise').press('Home')
    await value('—')
    assert.equal(await get('noise').inputValue(), '20')
    assert((await get('reason').textContent()).trim())
    await scan('noise')
    await reset()
    await set('ear', '2')
    await value('0.1960 s')
    assert.match(await get('compare').textContent(), /未通过/)
    await reset()
    await click('add')
    await value('0.2049 s')
    assert.equal((await summary()).level, null)
    await get('keep').press('ArrowLeft')
    await wait()
    const keep = Number(await get('keep').inputValue())
    assert(keep < 100)
    assert.equal((await summary()).series, null)
    assert.equal((await summary()).keep, keep)
    await reset()
    await set('source', 'synthetic')
    assert.equal((await summary()).source, 'synthetic')
    await reset()

    await upload(fixture.subarray(0, 42))
    await p.waitForFunction(() => document.querySelector('#status').textContent.trim() !== '')
    await scan('invalid')
    await value('0.2034 s')
    await upload(fixture)
    await p.waitForFunction(
      () =>
        document.querySelector('#source').value === 'local' && !document.querySelector('#json').disabled,
    )
    const local = await summary()
    assert.equal(local.source, 'local')
    assert.equal(local.summary.fs, 48000)
    assert.equal(local.summary.inputFrames, 65536)
    assert(!JSON.stringify(local).includes('test-response.wav'))
    await p.reload()
    await value('0.2034 s')
    assert.equal(await get('source').inputValue(), 'surrey')
    assert(requests.every(([method, u]) => method === 'GET' && u.startsWith(url)))
    assert.deepEqual(errors, [])
    assert.deepEqual(issues, [])
  } finally {
    console.log(JSON.stringify({ width, requests: requests.length, errors, issues }))
    await p.close()
  }
}
async function main() {
  const { experiment } = await import('../report.mjs')
  const { decode } = await import('../wav.mjs')
  const response = decode(fixture)
  const expected = experiment(response.channel(0), response.fs, 40).result
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium' })
  try {
    let url = process.argv[2]
    if (!url) {
      await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
      url = 'http://127.0.0.1:' + server.address().port + prefix
    }
    if (process.env.CAPTURE) fs.mkdirSync(process.env.CAPTURE, { recursive: true })
    for (const width of [1280, 390]) await run(browser, url, width, expected)
  } finally {
    await browser.close()
    if (server.listening) server.close()
  }
}
main().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
