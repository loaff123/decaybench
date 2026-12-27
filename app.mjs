import { draw } from './chart.mjs'
import { logRecord, csv } from './report.mjs'
const $ = (id) => document.getElementById(id)
const preset = () => ({ source: 'surrey', ear: 1, add: true, noise: 40, keep: 100, mode: 'T20' })
let state = preset(),
  last,
  zh = false,
  zoom = true,
  coord,
  cursor = 25,
  worker,
  busy = false,
  queued,
  output
const t = (a, b) => (zh ? b : a)
const fixed = (x, n = 1, u = '') => (Number.isFinite(x) ? x.toFixed(n) + u : '—')
const seconds = (f) => fixed(f?.seconds, 4, ' s')
const message = (code) =>
  ({
    unstable: t(
      'The final noise blocks vary too much or include silence.',
      '末尾噪声变化过大或有静音。',
    ),
    contrast: t('Too little contrast above the noise floor.', '起点与底噪的差距不足。'),
    horizon: t('No reliable noise intersection.', '无法可靠确定噪声交点。'),
    tail: t('Record a longer quiet tail.', '请采集更长的安静尾段。'),
    trend: t('The late decay is too irregular.', '后段衰减过于不规则。'),
    burst: t('Late energy after the predicted cut.', '预计截尾点后出现能量突增。'),
    margin: t(
      'The fit ends too close to the noise floor. Try T20 or reduce the noise.',
      '拟合终点太接近底噪。可尝试 T20 或降低噪声。',
    ),
    linear: t('Too short or curved for a straight-line fit.', '窗口太短或曲率过大。'),
    sensitive: t(
      'Small changes to the noise estimate destabilise the fit.',
      '底噪小幅变动即导致拟合不稳。',
    ),
    window: t('The decay does not span this window.', '衰减未覆盖此拟合窗口。'),
    clip: t('Multiple full-scale samples suggest clipping.', '多处采样达到满幅，可能已削波。'),
    unsupported: t(
      'The model predicts energy missing from the tail. Check for hard edits.',
      '尾段缺少预计的能量。请检查是否被截断。',
    ),
    jump: t('Abrupt drop near or inside the fit window.', '拟合区间内或边界有突降。'),
    size: t('Choose a WAV file between 44 bytes and 32 MiB.', '请选择 44 字节至 32 MiB 的 WAV 文件。'),
    silence: t('The channel is silent.', '声道静音。'),
    rate: t('Use 8–192 kHz.', '采样率须在 8–192 kHz。'),
    range: t('Samples must be finite and within ±1.', '采样须为 ±1 内的有限值。'),
    duration: t('Keep between 0.12 and 20 seconds of audio.', '需保留 0.12 至 20 秒。'),
    peak: t('The trim would remove the strongest sample.', '裁切会移除最强采样。'),
    short: t('Less than 0.1 s remains after the peak.', '峰值后不足 0.1 秒。'),
    load: t('Could not load the example. Use an HTTP server.', '示例未载入，请用 HTTP 服务打开。'),
  })[code] ??
  t(
    'Unsupported or damaged WAV. Use PCM or 32-bit float.',
    'WAV 损坏或格式不支持，请选择 PCM 或 32 位浮点。',
  )
function controls() {
  document.documentElement.lang = t('en', 'zh-CN')
  for (const el of document.querySelectorAll('[data-t]')) el.textContent = t(...el.dataset.t.split('|'))
  for (const el of document.querySelectorAll('[data-a]'))
    el.setAttribute('aria-label', t(...el.dataset.a.split('|')))
  $('lang').textContent = t('简中', 'English')
  const s = state
  const options = [
    new Option(t('Surrey · measured', '萨里 · 实测'), 'surrey'),
    new Option(t('Simulated · 0.8 s', '模拟 · 0.8 秒'), 'synthetic'),
  ]
  if (s.source === 'local') options.push(new Option(t('Local WAV', '本地 WAV'), 'local'))
  $('source').replaceChildren(...options)
  $('ear').replaceChildren(
    new Option(output?.channels === 1 ? t('Mono', '单声道') : t('Left', '左声道'), 1),
    new Option(t('Right', '右声道'), 2),
  )
  $('ear').disabled = output?.channels === 1
  for (const id of ['source', 'ear', 'mode', 'noise', 'keep']) $(id).value = String(s[id])
  $('add').checked = s.add
  $('noise').disabled = !s.add
  $('noiseText').textContent = s.add ? '−' + s.noise + ' dB' : t('Off', '关闭')
  $('keepText').textContent = s.keep + '%'
  $('controls').setAttribute('aria-label', t('Analysis controls', '分析设置'))
  $('noise').setAttribute('aria-valuetext', $('noiseText').textContent)
}
function graph() {
  if (!output) return
  const { run } = output,
    r = run.result
  $('zoom').textContent = zoom ? t('Full length', '查看全长') : t('Fit view', '查看拟合')
  coord = draw($('graph'), run, last.mode, zoom, cursor, zh)
  cursor = coord.cursor
  $('probe').textContent =
    fixed(cursor * r.dt * 1000, 1, ' ms') +
    '   ·   ' +
    t('Corrected ', '校正 ') +
    fixed(r.corrected[cursor], 2, ' dB') +
    '   ·   ' +
    t('Full ', '全尾 ') +
    fixed(r.raw[cursor], 2, ' dB')
}
function render() {
  if (!output) return
  const s = last,
    { run, original } = output,
    r = run.summary,
    k = s.mode,
    f = r.fits[k],
    b = original.fits[k]
  const issues = f?.reasons ?? [...r.issues, 'window']
  $('metric').textContent = k + '   /   ' + t('Reverberation time', '混响时间')
  $('score').classList.toggle('fail', !f?.accepted)
  $('value').textContent = f?.accepted ? seconds(f) : '—'
  $('badge').textContent = f?.accepted
    ? t('Passed fit checks', '通过拟合检查')
    : t('Estimate withheld', '暂不采用')
  $('reason').textContent = issues.length
    ? issues.map(message).join(' ')
    : t('A stable fit over ', '稳定拟合区间为 ') +
      (k === 'T20' ? '−5 → −25 dB' : '−5 → −35 dB') +
      t(', extrapolated to a 60 dB drop.', '，外推至衰减 60 分贝。')
  $('base').textContent = b?.accepted ? seconds(b) : '—'
  $('raw').textContent = seconds(r.baseline[k])
  $('sub').textContent = seconds(r.subtract[k])
  $('compare').textContent =
    s.source === 'synthetic'
      ? t('Simulated exponential decay with a target of 0.8000 s.', '模拟指数衰减，目标为 0.8000 秒。')
      : t(
          'The original uses the full recording without added noise. Its true decay time is unknown.',
          '原始信号采用完整录音，不额外加噪。真实混响时间未知。',
        )
  if (!b?.accepted && f?.accepted)
    $('compare').textContent = t(
      'The original failed its checks. Added noise can mask an uneven tail. A pass here cannot validate the original.',
      '原始信号未通过筛查。加噪可能掩盖尾段不均匀。当前结果不能证明原始数据可靠。',
    )
  if (Math.abs(r.peak - original.peak) > r.step)
    $('compare').textContent += t(
      ' The detected peak also moved by more than one block.',
      ' 检测峰值的偏移也超过了一个块。',
    )
  $('origin').textContent =
    $('source').selectedOptions[0].text +
    ' · ' +
    r.fs / 1000 +
    ' kHz · ' +
    fixed(r.blocks * r.dt, 3, ' s')
  const data = [
    [t('Peak time', '峰值时刻'), fixed((r.peak / r.fs) * 1000, 1, ' ms')],
    [t('Noise contrast', '信噪差'), fixed(r.contrast, 1, ' dB')],
    [t('Integration cut', '积分截尾'), r.cut ? fixed(r.cut * r.dt * 1000, 1, ' ms') : '—'],
    [t('Headroom', '余量'), fixed(f?.margin, 1, ' dB')],
    [t('Fit R²', '拟合 R²'), fixed(f?.r2, 4)],
    [t('Residual RMS', '残差均方根'), fixed(f?.rmse, 2, ' dB')],
  ]
  $('metrics').replaceChildren(
    ...data.map(([key, value]) => {
      const d = document.createElement('div')
      for (const [tag, x] of [
        ['dt', key],
        ['dd', value],
      ]) {
        const n = document.createElement(tag)
        n.textContent = x
        d.append(n)
      }
      return d
    }),
  )
  $('detail').textContent =
    (f
      ? t('Fit from ', '拟合区间 ') +
        fixed(f.from * r.dt * 1000, 1) +
        '–' +
        fixed(f.to * r.dt * 1000, 1, ' ms') +
        ' · ' +
        t('Noise floor probes (−1.5 / +1.5 dB) ', '底噪扰动（−1.5 / +1.5 dB） ') +
        f.probes.map((v) => fixed(v, 4, ' s')).join(' / ')
      : t('No complete fit window.', '没有完整拟合窗口。')) +
    t(' · Tap the chart or use ← → to inspect a block.', ' · 点击曲线或用 ← → 检查各块。')
  graph()
}
let series = null,
  testing = false
function displaySeries() {
  $('seriesBox').hidden = !series
  $('seriesStatus').textContent = testing ? t('Computing…', '正在计算…') : ''
  if (!series) return
  $('seriesRows').replaceChildren(
    ...series.map((row) => {
      const tr = document.createElement('tr'),
        btn = document.createElement('button')
      btn.textContent = row.level === null ? t('Off', '关闭') : '−' + row.level + ' dB'
      btn.disabled = !!row.error
      btn.onclick = () => {
        state.add = row.level !== null
        state.noise = row.level ?? 40
        compute()
      }
      tr.classList.toggle('chosen', (state.add ? state.noise : null) === row.level)
      tr.insertCell().append(btn)
      for (const v of [row.T20, row.T30, row.full20]) tr.insertCell().textContent = fixed(v, 4)
      return tr
    }),
  )
}
$('sweep').onclick = () => {
  if (busy || !output) return
  testing = true
  busy = true
  lock(true)
  displaySeries()
  worker.postMessage({ ...last, sweep: true })
}
function lock(on) {
  for (const id of ['json', 'csv', 'svg', 'zoom', 'sweep']) $(id).disabled = on || !output
}
function finish(data) {
  busy = false
  if (testing) {
    testing = false
    if (data.series && !queued) {
      series = data.series
      lock(false)
      displaySeries()
      return
    }
  }
  if (queued) {
    queued = false
    compute()
    return
  }
  if (data.error) {
    state = last ? { ...last } : preset()
    $('status').textContent =
      message(data.error) + ' ' + (last ? t('Previous settings restored.', '已恢复上次设置。') : '')
  } else {
    if (!last || ['source', 'ear', 'keep', 'file'].some((k) => state[k] !== last[k])) series = null
    output = data
    last = { ...state }
    cursor = Math.round(
      ((data.run.summary.fits[state.mode]?.from ?? 0) + (data.run.summary.fits[state.mode]?.to ?? 40)) /
        2,
    )
    $('status').textContent = ''
  }
  controls()
  lock(false)
  render()
  displaySeries()
}
function compute() {
  controls()
  lock(true)
  if (busy) {
    queued = true
    return
  }
  busy = true
  $('status').textContent = ''
  try {
    if (!worker) {
      worker = new Worker('./worker.mjs', { type: 'module' })
      worker.onmessage = (e) => finish(e.data)
      worker.onerror = () => {
        worker.terminate()
        worker = null
        finish({ error: 'load' })
      }
    }
    worker.postMessage(state)
  } catch {
    finish({ error: 'load' })
  }
}
for (const id of ['keep', 'noise', 'ear', 'source', 'mode', 'add']) {
  $(id)[id === 'noise' || id === 'keep' ? 'oninput' : 'onchange'] = () => {
    const v = $(id).value
    if (id === 'source') {
      state = { ...preset(), source: v, mode: state.mode }
      zoom = true
    } else state[id] = id === 'add' ? $('add').checked : id === 'mode' ? v : Number(v)
    compute()
  }
}
$('lang').onclick = () => {
  zh = !zh
  $('status').textContent = ''
  controls()
  if (!busy) render()
  displaySeries()
}
$('reset').onclick = () => {
  zoom = true
  state = preset()
  compute()
}
$('open').onclick = () => $('file').click()
$('file').onchange = (e) => {
  const file = e.target.files[0]
  e.target.value = ''
  if (file) {
    state = { ...preset(), source: 'local', add: false, file }
    zoom = true
    compute()
  }
}
$('zoom').onclick = () => {
  zoom = !zoom
  graph()
}
$('graph').onclick = (e) => {
  if (!coord) return
  const rect = $('graph').getBoundingClientRect()
  cursor = coord.position((e.clientX - rect.left) / rect.width)
  graph()
}
$('graph').onkeydown = (e) => {
  if (!coord || !['Home', 'End', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return
  e.preventDefault()
  cursor =
    e.key === 'Home'
      ? 0
      : e.key === 'End'
        ? coord.last
        : Math.max(0, cursor + (e.key === 'ArrowRight' ? 1 : -1) * (e.shiftKey ? 10 : 1))
  graph()
}
function save(ext, type, data) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([data], { type }))
  a.download = 'decaybench.' + ext
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 3000)
}
$('csv').onclick = () => save('csv', 'text/csv', csv(output.run))
$('json').onclick = () =>
  save(
    'json',
    'application/json',
    JSON.stringify(
      {
        ...logRecord(output.run, last.source, last.ear),
        mode: last.mode,
        original: output.original,
        series,
        credit:
          last.source === 'surrey'
            ? 'Adapted from Jon Francombe (2017), doi:10.15126/surreydata.00813511 https://creativecommons.org/licenses/by/4.0/'
            : undefined,
      },
      null,
      2,
    ),
  )
$('svg').onclick = () => {
  const svg = $('graph').cloneNode(false)
  svg.removeAttribute('tabindex')
  const credit =
    last.source === 'surrey'
      ? 'Adapted · Jon Francombe (2017), doi:10.15126/surreydata.00813511 · CC BY 4.0'
      : last.source
  draw(svg, output.run, last.mode, zoom, cursor, zh, credit, true)
  const meta = document.createElementNS('http://www.w3.org/2000/svg', 'metadata')
  meta.textContent =
    'Channel ' +
    last.ear +
    (last.source === 'surrey' ? ' · https://creativecommons.org/licenses/by/4.0/' : '')
  svg.append(meta)
  save('svg', 'image/svg+xml', new XMLSerializer().serializeToString(svg))
}
compute()
new ResizeObserver(graph).observe($('graph'))
