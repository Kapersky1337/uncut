import { rate, type Piece } from './align'
export type Finding = { source: Float32Array; clip: Float32Array; pieces: Piece[] }
export type Side = 'source' | 'clip'
export type Region = { side: Side; start: number; end: number }
export const colors = ['#d6ffa8', '#90d4ff', '#d5b6ff', '#faf5a0', '#99ffed']
const peakColor = '#72767d'
const accent = '#ff966d'
export function seconds(t: number) {
  const h = Math.floor(t / 60)
  return (h > 0 ? h + ':' : '') + (t - h * 60).toFixed(2).padStart(h ? 5 : 1, '0') + (h ? '' : 's')
}
function envelopes(input: Float32Array, n: number, lo: number, hi: number) {
  const result = new Float32Array(n)
  const start = Math.max(0, Math.round(lo * rate))
  const end = Math.min(input.length, Math.round(hi * rate))
  let top = 0.00001
  for (let i = 0; i < n; i++) {
    const begin = start + Math.floor(((end - start) * i) / n),
      finish = start + Math.ceil(((end - start) * (i + 1)) / n)
    let val = 0,
      s = 0
    for (let j = begin; j < finish; j++) {
      const v = input[j]
      val = Math.max(val, Math.abs(v))
      s += v * v
    }
    result[i] = Math.sqrt(0.6 * Math.sqrt(s / Math.max(1, finish - begin)) + 0.4 * val)
    top = Math.max(top, result[i])
  }
  return Array.from(result, (v) => v / top)
}
export function bounds(f: Finding) {
  const full = f.source.length / rate
  const pad = Math.min(6, Math.max(1.2, (0.25 * f.clip.length) / rate))
  const lo = f.pieces.length ? Math.max(0, Math.min(...f.pieces.map((p) => p.from)) - pad) : 0
  const hi = f.pieces.length ? Math.min(full, Math.max(...f.pieces.map((p) => p.until)) + pad) : full
  return { source: [lo, hi], clip: [0, f.clip.length / rate] }
}
export function plot(element: HTMLCanvasElement, f: Finding, size?: [number, number]) {
  const ranges = bounds(f)
  const base = document.createElement('canvas')
  const w = size?.[0] ?? element.clientWidth,
    h = size?.[1] ?? element.clientHeight,
    dpr = size ? 1 : Math.min(2, window.devicePixelRatio)
  if (!w || !h) return
  element.width = base.width = Math.round(w * dpr)
  element.height = base.height = Math.round(h * dpr)
  const ctx = base.getContext('2d')!
  ctx.scale(dpr, dpr)
  const x = (t: number, tag: Side) => (w * (t - ranges[tag][0])) / (ranges[tag][1] - ranges[tag][0])
  const strip = 52,
    top = strip + 4,
    bottom = h - top
  const sides = ['clip', 'source'] as const
  for (const [i, p] of f.pieces.entries()) {
    const a0 = x(p.at, 'clip'),
      a1 = x(p.to, 'clip'),
      b0 = x(p.from, 'source'),
      b1 = x(p.until, 'source')
    const color = colors[i % colors.length]
    function ribbon() {
      ctx.beginPath()
      ctx.moveTo(a0, top)
      ctx.lineTo(a1, top)
      ctx.bezierCurveTo(a1, h * 0.54, b1, h * 0.46, b1, bottom)
      ctx.lineTo(b0, bottom)
      ctx.bezierCurveTo(b0, h * 0.46, a0, h * 0.54, a0, top)
      ctx.closePath()
    }
    ribbon()
    const fill = ctx.createLinearGradient(0, top, 0, bottom)
    fill.addColorStop(0, color + '37')
    fill.addColorStop(0.5, color + '12')
    fill.addColorStop(1, color + '37')
    ctx.fillStyle = fill
    ctx.fill()
    ctx.strokeStyle = color + '88'
    ctx.lineWidth = 1
    ctx.stroke()
  }
  for (const side of sides) {
    const source = side === 'source'
    const y = source ? bottom : 4
    const blocks = f.pieces
      .map((p, i) => ({
        a: x(source ? p.from : p.at, side),
        b: x(source ? p.until : p.to, side),
        i,
      }))
      .sort((a, b) => a.a - b.a)
    for (const r of blocks) {
      ctx.fillStyle = colors[r.i % colors.length] + '19'
      ctx.fillRect(r.a, y, r.b - r.a, strip)
    }
    for (const [i, r] of blocks.entries()) {
      if (!i) continue
      const prev = blocks[i - 1]
      if (r.a - prev.b < 3) continue
      ctx.save()
      ctx.beginPath()
      ctx.rect(prev.b, y, r.a - prev.b, strip)
      ctx.clip()
      ctx.strokeStyle = accent + '43'
      for (let p = prev.b - strip; p < r.a; p += 7) {
        ctx.beginPath()
        ctx.moveTo(p, y + strip)
        ctx.lineTo(p + strip, y)
        ctx.stroke()
      }
      ctx.restore()
      ctx.fillStyle = accent
      ctx.fillRect(prev.b, y, 1, strip)
      ctx.fillRect(r.a - 1, y, 1, strip)
    }
    const n = Math.ceil(w / 3)
    const a = envelopes(f[side], n, ranges[side][0], ranges[side][1])
    for (let j = 0; j < a.length; j++) {
      const bx = ((j + 0.5) * w) / n
      const b = blocks.find((r) => bx >= r.a && bx < r.b)
      const v = Math.max(0.7, a[j] * strip * 0.46)
      ctx.fillStyle = b ? colors[b.i % colors.length] : peakColor
      ctx.fillRect(bx - 0.9, y + strip * 0.5 - v, 1.8, v * 2)
    }
    for (const [i, r] of blocks.entries()) {
      if (!i) continue
      const gap = r.a - blocks[i - 1].b
      if (gap < 54) continue
      ctx.font = '600 12px -apple-system,BlinkMacSystemFont,sans-serif'
      ctx.fillStyle = accent
      ctx.textAlign = 'center'
      ctx.fillText(
        seconds((gap * (ranges[side][1] - ranges[side][0])) / w),
        r.a - gap / 2,
        source ? bottom - 10 : top + 17,
      )
    }
  }
  const live = element.getContext('2d')!
  function paint(side?: Side, t = 0) {
    live.clearRect(0, 0, element.width, element.height)
    live.drawImage(base, 0, 0)
    if (!side) return
    const bx = x(t, side)
    const by = side === 'source' ? bottom : 4
    live.save()
    live.scale(dpr, dpr)
    live.shadowBlur = 6
    live.shadowColor = '#000'
    live.fillStyle = '#fff'
    live.fillRect(bx - 1, by - 3, 2, strip + 6)
    live.restore()
  }
  paint()
  return paint
}
