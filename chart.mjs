export function draw(svg, run, mode, zoom, cursor, zh, credit, exporting = false) {
  const t = (en, cn) => (zh ? cn : en)
  const r = run.result,
    f = r.fits[mode]
  const small = !exporting && svg.clientWidth < 520
  const w = exporting ? 820 : small ? 355 : 680,
    h = small ? 268 : 320
  const l = 43,
    right = w - 16,
    top = 27,
    bottom = h - 45
  const length = r.raw.length - 1
  const last =
    zoom && r.cut
      ? Math.min(
          length,
          Math.ceil(Math.max((f?.to ?? 0) * 1.45, Math.min(r.cut * 1.25, (f?.to ?? r.cut) * 2))),
        )
      : length
  const x = (i) => l + ((right - l) * i) / last,
    y = (v) => top - (v * (bottom - top)) / 60
  const s = last * r.dt >= 1 ? 1 : 1000
  const bg = exporting ? 88 : 0
  svg.setAttribute('viewBox', [0, 0, w, h + bg].join(' '))
  svg.replaceChildren()
  function put(tag, props, label = '') {
    const e = document.createElementNS('http://www.w3.org/2000/svg', tag)
    for (const [k, v] of Object.entries(props)) e.setAttribute(k, v)
    e.textContent = label
    svg.append(e)
  }
  const line = (x1, y1, x2, y2, stroke = '#d7e2e2', dash = 'none') =>
    put('line', { x1, y1, x2, y2, stroke, 'stroke-dasharray': dash })
  const label = (x, y, value, anchor = 'middle', fill = '#405862') =>
    put(
      'text',
      { x, y, 'text-anchor': anchor, fill, 'font-size': small ? 12 : 14, 'font-family': 'system-ui' },
      value,
    )
  put('rect', { x: 0, y: 0, width: w, height: h + bg, fill: 'white' })
  if (f)
    put('rect', {
      x: x(f.from),
      y: top,
      width: x(f.to) - x(f.from),
      height: bottom - top,
      fill: '#dbefeb',
    })
  for (let i = 0; i <= 60; i += 10) {
    line(l, y(-i), right, y(-i))
    label(l - 7, y(-i) + 4, i ? -i : 0, 'end')
  }
  const ticks = small ? 4 : 6
  for (let j = 0; j <= ticks; j++) {
    const i = (last * j) / ticks
    line(x(i), top, x(i), bottom)
    label(
      x(i),
      bottom + 17,
      Number((i * r.dt * s).toFixed(s === 1 ? 2 : 0)),
      j === ticks ? 'end' : 'middle',
    )
  }
  label(l, 17, t('Relative energy · dB', '相对能量 · dB'), 'start')
  label(
    (l + right) / 2,
    h - 3,
    t('Time from analysis start', '分析起点后时间') + (s === 1 ? ' (s)' : ' (ms)'),
  )
  if (r.cut && r.cut <= last) {
    line(x(r.cut), top, x(r.cut), bottom, '#647b81', '3 3')
    label(x(r.cut) - 3, 17, t('Cut', '截尾'), 'end')
  }
  function curve(series, stroke, dash) {
    let d = '',
      move = true
    for (let i = 0; i <= Math.min(last, series.length - 1); i++) {
      const v = series[i]
      if (v === null) {
        move = true
        continue
      }
      if (v < -60 && move) continue
      d += (move ? 'M' : 'L') + x(i).toFixed(2) + ',' + y(Math.min(0, Math.max(-60, v))).toFixed(2)
      move = v < -60
    }
    put('path', {
      d,
      stroke,
      fill: 'none',
      'stroke-width': dash ? 2.2 : 3,
      'stroke-dasharray': dash ?? 'none',
      'stroke-linejoin': 'round',
    })
  }
  curve(r.raw, '#bc501e', '7 4')
  curve(r.corrected, '#006c68')
  if (f) {
    for (const i of [f.from, f.to])
      put('circle', {
        cx: x(i),
        cy: y(Math.max(-60, r.corrected[i])),
        r: 4,
        fill: '#053a44',
        stroke: 'white',
      })
  }
  cursor = Math.min(cursor, last)
  line(x(cursor), top, x(cursor), bottom, '#102836', '2 2')
  for (const [v, fill] of [
    [r.raw[cursor], '#bc501e'],
    [r.corrected[cursor], '#006c68'],
  ])
    if (v != null && v >= -60) put('circle', { cx: x(cursor), cy: y(v), r: 4, fill, stroke: 'white' })
  if (exporting) {
    label(
      l,
      h + 24,
      t(
        'Solid · corrected     Dashed · full tail     Shade · fit window',
        '实线 · 校正     虚线 · 全尾积分     阴影 · 拟合区间',
      ),
      'start',
    )
    label(
      l,
      h + 48,
      mode +
        ' · ' +
        (f?.accepted ? f.seconds.toFixed(4) + ' s' : t('Withheld', '暂不采用')) +
        ' · ' +
        credit,
      'start',
    )
    label(
      l,
      h + 72,
      t('Added noise', '添加噪声') +
        ' ' +
        (run.level ? '−' + run.level + ' dB' : t('off', '关闭')) +
        ' · ' +
        t('Kept ', '保留 ') +
        run.keep +
        '%',
      'start',
    )
  }
  return {
    last,
    cursor,
    position: (v) => Math.round(Math.max(0, Math.min(1, (v * w - l) / (right - l))) * last),
  }
}
