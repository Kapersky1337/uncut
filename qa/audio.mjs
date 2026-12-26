import { align, rate, inspect } from '../src/align.ts'
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
const wav = (path) =>
  new Float32Array(
    Uint8Array.from(
      execFileSync(
        'ffmpeg',
        ['-v', 'error', '-i', path, '-f', 'f32le', '-ar', String(rate), '-ac', '1', 'pipe:1'],
        { maxBuffer: 8e6 },
      ),
    ).buffer,
  )
const a = wav('media/apollo.wav'),
  b = wav('qa/launch.wav')
console.log('durations', a.length / rate, b.length / rate)
function slice(audio, edits) {
  return Float32Array.from(
    edits.flatMap(([i, j]) => Array.from(audio.slice(Math.round(i * rate), Math.round(j * rate)))),
  )
}
const check = (label, src, data, edits) => {
  const start = performance.now(),
    matches = align(src, data)
  console.log(
    label,
    Math.round(performance.now() - start) + 'ms',
    matches.map((m) => [m.at, m.to, m.from, m.until].map((v) => +v.toFixed(3))),
  )
  assert.equal(matches.length, edits.length)
  let t = 0
  for (const [i, [first, last]] of edits.entries()) {
    const m = matches[i]
    assert.ok(Math.abs(m.from - first) < 0.085 && Math.abs(m.until - last) < 0.085 && Math.abs(m.at - t) < 0.085)
    t += last - first
  }
}
const one = [
  [0, 2.54],
  [8, 10.1],
  [14.37, 17.11],
]
check('two cuts', a, slice(a, one), one)
const other = [
  [8.1, 10.27],
  [0.07, 2.51],
  [11.15, 13.14],
]
check('reorder', a, slice(a, other), other)
check('unrelated', a, b, [])
check('silence', a, new Float32Array(rate * 5), [])
const many = [
  [1.214, 3.801],
  [6.976, 8.915],
  [14.795, 19.5],
]
const remix = slice(b, many)
let seed = 812
const noise = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32 - 0.5
const damaged = Float32Array.from(remix, (v) => v * 0.73 + 0.009 * noise())
check('low noise', b, damaged, many)
execFileSync(
  'ffmpeg',
  [
    '-loglevel',
    'error',
    '-f',
    'f32le',
    '-ar',
    '12000',
    '-ac',
    '1',
    '-i',
    'pipe:0',
    '-b:a',
    '40k',
    '-y',
    'qa/coded.mp3',
  ],
  { input: Buffer.from(damaged.buffer) },
)
check('mp3', b, wav('qa/coded.mp3'), many)

const longer = Float32Array.from({ length: rate * 720 }, () => 0.024 * noise())
const offset = 586.37
longer.set(a, Math.round(rate * offset))
check(
  '12 minutes, radio in synthetic noise',
  longer,
  slice(a, one),
  one.map(([i, j]) => [i + offset, j + offset]),
)
check('12 minutes, unrelated radio', longer, b, [])

const quiet = a.slice(0, 10 * rate)
quiet.fill(0, 3 * rate, 5 * rate)
const identical = inspect(align(quiet, quiet.slice()))
assert.equal(identical.gaps.length, 0)
assert.equal(identical.unknown.length, 2)
const subs = a.slice(rate, rate * 8)
subs.set(b.slice(0, 0.7 * rate), 3 * rate)
const change = inspect(align(a, subs))
assert.equal(change.unknown.length, 2)
assert.equal(change.gaps.length, 0)
for (const join of [
  [
    [1, 4],
    [1, 4],
  ],
  [
    [1, 5],
    [3, 7],
  ],
]) {
  const r = inspect(align(a, slice(a, join)))
  assert.equal(r.overlaps, 1)
  assert.equal(r.gaps.length, 0)
}
console.log('PASS common silence, substitution, repetition and overlap')
