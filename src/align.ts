// Landmark voting finds plausible time offsets. Waveform correlation then
// checks the candidates and locates cuts below the analysis hop size.
export const rate = 12000
export type Piece = { at: number; to: number; from: number; until: number; strength: number }
type Run = { a: number; b: number; offset: number; witnesses: number; score: number }
const windowSize = 512,
  hop = 192,
  bands = 32,
  stages = 4,
  buckets = 4096
const hann = Float32Array.from(
  { length: windowSize },
  (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (windowSize - 1)),
)
const twiddle = Float32Array.from(hann, (_, i) => Math.cos((2 * Math.PI * i) / windowSize))
const flip = Uint16Array.from(hann, (_, i) => {
  let r = 0
  for (let k = 1; k < windowSize; k *= 2) {
    r = r * 2 + (i & 1)
    i >>= 1
  }
  return r
})
const edges = Int16Array.from({ length: bands + 1 }, (_, i) => Math.floor(4 + 29 * (Math.exp(i * 0.067) - 1)))
function fingerprint(input: Float32Array) {
  const n = Math.max(0, 1 + Math.floor((input.length - windowSize) / hop))
  const table = new Float32Array(n * bands)
  const re = new Float32Array(windowSize),
    im = new Float32Array(windowSize)
  for (let t = 0; t < n; t++) {
    const o = t * hop
    for (let i = 0; i < windowSize; i++) re[flip[i]] = hann[i] * input[o + i]
    im.fill(0)
    for (let size = 1; size < windowSize; size *= 2) {
      const jump = windowSize / (size * 2)
      for (let m = 0; m < windowSize; m += 2 * size) {
        for (let i = 0; i < size; i++) {
          const k = i * jump,
            a = m + i,
            b = a + size
          const s = twiddle[(k + windowSize / 4) & (windowSize - 1)],
            c = twiddle[k]
          const u = c * re[b] - s * im[b],
            v = s * re[b] + c * im[b]
          re[b] = re[a] - u
          im[b] = im[a] - v
          re[a] += u
          im[a] += v
        }
      }
    }
    const f = t * bands
    let total = 0,
      mean = 0
    for (let b = 0; b < bands; b++) {
      let p = 0
      for (let i = edges[b]; i < edges[b + 1]; i++) p += re[i] * re[i] + im[i] * im[i]
      total += p
      table[f + b] = p / (edges[b + 1] - edges[b])
    }
    if (total < 1e-6) {
      table.fill(0, f, f + bands)
      continue
    }
    for (let b = 0; b < bands; b++) {
      table[f + b] = Math.log(table[f + b] / total + 0.00001)
      mean += table[f + b] / bands
    }
    let norm = 0
    for (let b = 0; b < bands; b++) {
      table[f + b] -= mean
      norm += table[f + b] ** 2
    }
    norm = Math.sqrt(norm) || 1
    for (let b = 0; b < bands; b++) table[f + b] /= norm
  }
  return { n, table }
}
function key(table: Float32Array, i: number, s: number) {
  let code = 0
  for (let k = 0; k < 12; k++) {
    const b = (k * 7 + s * 3) % bands
    const p = i * bands + b
    const q = i * bands + ((b + 1 + (s % 3)) % bands)
    const value = table[p] - table[q] + 0.7 * (table[p] - table[p + bands * 3])
    code = 2 * code + (value > 0 ? 1 : 0)
  }
  return code + buckets * s
}
function correlation(a: Float32Array, b: Float32Array, begin: number, end: number, d: number, step: number) {
  let xx = 0,
    yy = 0,
    xy = 0,
    x = 0,
    y = 0,
    n = 0
  begin = Math.max(begin, -d, 0)
  end = Math.min(end, a.length, b.length - d)
  for (let i = begin; i < end; i += step) {
    const u = a[i],
      v = b[i + d]
    x += u
    y += v
    xx += u * u
    yy += v * v
    xy += u * v
    n++
  }
  if (n < 12) return 0
  const norm = (xx - (x * x) / n) * (yy - (y * y) / n)
  return norm < 1e-16 ? 0 : (xy - (x * y) / n) / Math.sqrt(norm)
}
export function align(source: Float32Array, clip: Float32Array): Piece[] {
  const a = fingerprint(clip),
    b = fingerprint(source)
  if (a.n < 28 || b.n < 28) return []
  const index = Array.from({ length: stages * buckets }, () => [] as number[])
  for (let j = 0; j < b.n - 3; j++) for (let s = 0; s < stages; s++) index[key(b.table, j, s)].push(j)
  const tally = new Float32Array(b.n + a.n + 6)
  const runs: Run[] = []
  const window = 24,
    interval = 8
  let lastGuess: number | undefined
  for (let pos = 0; pos + window + 3 <= a.n; pos += interval) {
    const voted: number[] = []
    const propose = (k: number, w: number) => {
      if (k < 0 || k > b.n - window) return
      if (tally[k] === 0) voted.push(k)
      tally[k] += w
    }
    for (let x = 0; x < window; x += 2) {
      for (let s = 0; s < stages; s++) {
        const list = index[key(a.table, pos + x, s)]
        if (list.length > Math.max(240, b.n / 160)) continue
        const w = 1 / Math.sqrt(1 + list.length / 12)
        for (const j of list) propose(j - x, w)
      }
    }
    if (lastGuess !== undefined) propose(pos + Math.round(lastGuess / hop), 4)
    const top: number[] = []
    for (const r of voted) {
      if (top.length === 10 && tally[r] <= tally[top[9]]) continue
      let h = 0
      while (h < top.length && tally[top[h]] >= tally[r]) h++
      top.splice(h, 0, r)
      if (top.length > 10) top.pop()
    }
    for (const k of voted) tally[k] = 0
    const candidates = top
      .map((j) => {
        let sum = 0
        for (let d = 0; d < window * bands; d += 1) sum += a.table[pos * bands + d] * b.table[j * bands + d]
        return { j, score: sum / window }
      })
      .sort((x, y) => y.score - x.score)
    let offset = 0,
      strength = 0.54
    const lo = pos * hop,
      hi = lo + window * hop
    for (const { j, score } of candidates.slice(0, 4)) {
      if (score < 0.42) continue
      const guess = (j - pos) * hop
      let best = 0.32,
        lag = guess
      for (let d = guess - hop; d <= guess + hop; d++) {
        const v = correlation(clip, source, lo, hi, d, 33)
        if (v > best) {
          best = v
          lag = d
        }
      }
      if (best < 0.43) continue
      const actual = correlation(clip, source, lo, hi, lag, 3)
      if (actual > strength) {
        strength = actual
        offset = lag
      }
      if (strength > 0.93) break
    }
    if (strength <= 0.54) {
      lastGuess = undefined
      continue
    }
    lastGuess = offset
    const prev = runs.at(-1)
    if (prev && Math.abs(prev.offset - offset) <= 6 && lo - prev.b < rate * 0.52) {
      prev.b = hi
      prev.witnesses++
      prev.score += strength
    } else runs.push({ a: lo, b: hi, offset, witnesses: 1, score: strength })
  }
  const valid = runs.filter((r) => r.witnesses >= 2)
  for (const r of valid) {
    const matches = (i: number) => correlation(clip, source, i, i + 240, r.offset, 1) > 0.49
    while (r.a + 240 < r.b && !matches(r.a)) r.a += 120
    while (r.b - 240 > r.a && !matches(r.b - 240)) r.b -= 120
    while (r.a >= 120 && matches(r.a - 120)) r.a -= 120
    while (r.b + 120 <= clip.length && matches(r.b - 120)) r.b += 120
    r.a = Math.max(0, r.a, -r.offset)
    r.b = Math.min(clip.length, r.b, source.length - r.offset)
  }
  // Verify interiors independently. An edit can replace an interval while
  // leaving the same offset on either side. Keep long silent stretches open.
  const verified: Run[] = []
  for (const r of valid) {
    let start = r.a,
      doubt = r.a
    for (let i = r.a; i + 240 <= r.b; i += 120) {
      if (correlation(clip, source, i, i + 240, r.offset, 1) < 0.43) continue
      if (i - doubt >= rate * 0.16) {
        if (doubt > start) verified.push({ ...r, a: start, b: doubt })
        start = i
      }
      doubt = i + 120
    }
    if (r.b - doubt >= rate * 0.16) r.b = doubt
    if (r.b > start) verified.push({ ...r, a: start })
  }
  const joined: Run[] = []
  for (const r of verified) {
    if (r.b - r.a < rate * 0.36) continue
    if (r.a < rate * 0.08 && r.offset >= 0) r.a = 0
    if (clip.length - r.b < rate * 0.08 && clip.length + r.offset <= source.length) r.b = clip.length
    const prev = joined.at(-1)
    if (prev && Math.abs(prev.b - r.a) < rate * 0.08) prev.b = r.a = Math.round((prev.b + r.a) / 2)
    if (prev && prev.b > r.a) r.a = prev.b
    if (r.b - r.a >= rate * 0.35) joined.push(r)
  }
  return joined.map((r) => ({
    at: r.a / rate,
    to: r.b / rate,
    from: (r.a + r.offset) / rate,
    until: (r.b + r.offset) / rate,
    strength: r.score / r.witnesses,
  }))
}

// A missing match in BOTH recordings is not evidence of a deletion.
// Common silence and substituted audio can both produce that pattern.
export function inspect(pieces: Piece[]) {
  const gaps: { side: 'source' | 'clip'; start: number; end: number }[] = []
  const unknown: typeof gaps = []
  let turns = 0,
    overlaps = 0
  for (let i = 1; i < pieces.length; i++) {
    const a = pieces[i - 1],
      b = pieces[i]
    if (b.from < a.from - 0.08) {
      turns++
      continue
    }
    if (b.from < a.until - 0.08) {
      overlaps++
      continue
    }
    if (b.at - a.to > 0.08) {
      unknown.push({ side: 'clip', start: a.to, end: b.at })
      if (b.from - a.until > 0.08) unknown.push({ side: 'source', start: a.until, end: b.from })
      continue
    }
    if (b.from - a.until > 0.1) gaps.push({ side: 'source', start: a.until, end: b.from })
  }
  return { turns, overlaps, gaps, unknown }
}
