import { align, inspect, rate } from '../src/align.ts'
import { execFileSync } from 'node:child_process'

function decode(path) {
  const bytes = execFileSync(
    'ffmpeg',
    ['-v', 'error', '-i', path, '-f', 'f32le', '-ar', String(rate), '-ac', '1', 'pipe:1'],
    { maxBuffer: 8e6 },
  )
  return new Float32Array(Uint8Array.from(bytes).buffer)
}
const sources = [decode('media/apollo.wav'), decode('qa/launch.wav')]
const seed = 1834051
let current = seed
const sample = () => (current = (Math.imul(current, 1664525) + 1013904223) >>> 0) / 2 ** 32
const tolerance = 0.085
const tests = []
for (const [seconds, noise] of [
  [0.65, 0],
  [1.35, 0],
  [2.65, 0],
  [2.65, 0.009],
]) {
  let exact = 0,
    mapped = 0,
    crossMatches = 0
  const trials = 50
  const size = Math.round(seconds * rate)
  for (let i = 0; i < trials; i++) {
    const src = sources[i % 2],
      other = sources[1 - (i % 2)]
    const third = Math.floor(src.length / 3)
    const starts = [0, 1, 2].map(
      (n) => n * third + Math.round(rate * 0.25) + Math.floor(sample() * (third - size - rate * 0.5)),
    )
    const reversed = i % 4 >= 2
    if (reversed) starts.reverse()
    const clip = new Float32Array(3 * size)
    starts.forEach((start, n) => {
      for (let j = 0; j < size; j++) clip[n * size + j] = 0.73 * src[start + j] + noise * (sample() - 0.5)
    })
    const pieces = align(src, clip)
    const good = starts.map((start, n) =>
      pieces.some(
        (p) =>
          Math.abs(p.from - start / rate) < tolerance &&
          Math.abs(p.until - (start + size) / rate) < tolerance &&
          Math.abs(p.at - n * seconds) < tolerance &&
          Math.abs(p.to - (n + 1) * seconds) < tolerance,
      ),
    )
    mapped += good.filter(Boolean).length
    const report = inspect(pieces)
    if (pieces.length === 3 && good.every(Boolean) && (reversed ? report.turns === 2 : report.gaps.length === 2))
      exact++
    if (align(other, clip).length) crossMatches++
  }
  tests.push({ seconds, noise, trials, exact, mapped, pieces: trials * 3, crossMatches })
}
console.log(JSON.stringify({ seed, tolerance, tests }, null, 2))
