// Parse a deliberately narrow RIFF subset without resampling or decoding media in the browser.
export const fileLimit = 32 * 1024 * 1024
export function decode(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length > fileLimit || bytes.length < 44)
    throw Error('size')
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const u16 = (i) => v.getUint16(i, true),
    u32 = (i) => v.getUint32(i, true),
    tag = (i) => String.fromCharCode(...bytes.subarray(i, i + 4))
  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE' || u32(4) + 8 !== bytes.length) throw Error('wav')
  let fmt, data, length
  for (let i = 12; i < bytes.length; ) {
    if (i + 8 > bytes.length) throw Error('wav')
    const name = tag(i),
      n = u32(i + 4)
    i += 8
    if (i + n + (n % 2) > bytes.length) throw Error('wav')
    if (name === 'fmt ') {
      if (fmt || !(n === 16 || (n === 18 && u16(i + 16) === 0))) throw Error('wav')
      fmt = i
    }
    if (name === 'data') {
      if (data || !fmt) throw Error('wav')
      data = i
      length = n
    }
    i += n + (n % 2)
  }
  if (!data) throw Error('wav')
  const code = u16(fmt),
    channels = u16(fmt + 2),
    fs = u32(fmt + 4),
    stride = u16(fmt + 12),
    bits = u16(fmt + 14),
    width = bits / 8
  if (
    !(
      [1, 2].includes(channels) &&
      ((code === 1 && [16, 24, 32].includes(bits)) || (code === 3 && bits === 32))
    )
  )
    throw Error('format')
  if (stride !== width * channels || u32(fmt + 8) !== fs * stride || length % stride) throw Error('wav')
  if (fs < 8000 || fs > 192000) throw Error('rate')
  const frames = length / stride
  if (frames > 20 * fs || frames < Math.ceil(0.12 * fs)) throw Error('duration')
  function channel(c) {
    if (!Number.isInteger(c) || c < 0 || c >= channels) throw Error('channel')
    const out = new Float64Array(frames)
    for (let j = 0, i = data + c * width; j < frames; j++, i += stride) {
      const x =
        code === 3
          ? v.getFloat32(i, true)
          : bits === 16
            ? v.getInt16(i, true) / 32768
            : bits === 24
              ? (v.getInt8(i + 2) * 65536 + u16(i)) / 8388608
              : v.getInt32(i, true) / 2147483648
      if (!Number.isFinite(x) || Math.abs(x) > 1) throw Error('range')
      out[j] = x
    }
    return out
  }
  return { channel, channels, fs, frames, bits }
}
