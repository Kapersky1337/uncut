import { audioCard } from './card'
import { align, rate, inspect } from './align'
import { bounds, plot, seconds, type Side, type Region, type Finding } from './plot'
import './quote'
declare const DEMO: string, WORKER: string
const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const button = (id: string) => el<HTMLButtonElement>(id)
const set = (id: string, t: string) => {
  el(id).textContent = t
}
const map = el<HTMLCanvasElement>('map'),
  dialog = el<HTMLDialogElement>('dialog')
const playHTML = (label: string, stop = false) =>
  '<svg class="size-4"><use href="#i-' + (stop ? 'stop' : 'play') + '"/></svg>' + (stop ? 'Stop' : label)
const duration = (s: Float32Array) => s.length / rate
let finding: Finding
let paint: ReturnType<typeof plot>
let ac: AudioContext | undefined
let playback:
  | {
      node: AudioBufferSourceNode
      button: HTMLButtonElement
      restore: string
      side: Side
      started: number
      time: number
    }
  | undefined
let frame = 0,
  job: Worker | undefined,
  generation = 0
let reordered = false,
  mode: 'audio' | 'text' = 'audio'

function stop() {
  cancelAnimationFrame(frame)
  if (playback) {
    const { node, button, restore } = playback
    playback = undefined
    node.onended = null
    node.stop()
    node.disconnect()
    button.innerHTML = restore
    paint?.()
  }
}
async function listen(button: HTMLButtonElement, which: Side, from = 0, to = duration(finding[which])) {
  const same = playback?.button === button
  stop()
  if (same) return
  try {
    const ctx = (ac ??= new AudioContext())
    if (ctx.state !== 'running') await ctx.resume()
    if (ctx.state !== 'running') throw Error()
    stop()
    const samples = finding[which].subarray(Math.round(from * rate), Math.round(to * rate))
    if (!samples.length) return
    const buffer = ctx.createBuffer(1, samples.length, rate)
    buffer.getChannelData(0).set(samples)
    const node = ctx.createBufferSource()
    node.buffer = buffer
    node.connect(ctx.destination)
    playback = { node, button, restore: button.innerHTML, side: which, started: ctx.currentTime, time: from }
    button.innerHTML = playHTML('Stop', true)
    function tick() {
      if (!playback || playback.node !== node) return
      paint?.(playback.side, playback.time + (ctx.currentTime - playback.started))
      frame = requestAnimationFrame(tick)
    }
    node.onended = () => {
      if (playback?.node === node) stop()
    }
    node.start()
    tick()
  } catch {
    stop()
    set('disclaimer', 'Could not play this audio. Check sound permissions in your browser.')
  }
}
function render(f: Finding) {
  stop()
  finding = f
  const { turns, overlaps, gaps, unknown } = inspect(f.pieces)
  const skipped = gaps.reduce((total, g) => total + g.end - g.start, 0)
  const length = duration(f.clip),
    whole = duration(f.source)
  const coverage = f.pieces.reduce((sum, p) => sum + p.to - p.at, 0)
  const ranges = bounds(f)
  set('editDur', seconds(length) + ' clip')
  set(
    'srcDur',
    ranges.source[0] > 0 || ranges.source[1] < whole
      ? seconds(ranges.source[0]) + ' – ' + seconds(ranges.source[1]) + ' of ' + seconds(whole)
      : seconds(whole) + ' source',
  )
  button('playSource').innerHTML = playHTML(
    ranges.source[0] > 0 || ranges.source[1] < whole ? 'Play range' : 'Play source',
  )
  const missed = length - coverage
  set(
    'summary',
    !f.pieces.length
      ? 'No reliable alignment'
      : turns
        ? 'Fragments appear out of order'
        : overlaps
          ? 'Source audio appears more than once'
          : unknown.length
            ? 'Unaligned audio between matches'
            : gaps.length
              ? gaps.length + (gaps.length === 1 ? ' gap · ' : ' gaps · ') + seconds(skipped) + ' left out'
              : missed > 0.2
                ? 'Only part of the clip matched'
                : f.pieces.length === 1
                  ? 'One aligned region'
                  : 'Multiple aligned regions',
  )
  const stack = el('jumps')
  stack.replaceChildren()
  const add = (label: string, r: Region, style: string) => {
    const b = document.createElement('button')
    b.className = 'flex h-10 items-center gap-2 rounded-full px-4 text-sm font-medium transition-colors ' + style
    b.innerHTML = playHTML(label)
    b.onclick = () => void listen(b, r.side, r.start, r.end)
    stack.append(b)
  }
  if (!turns && !overlaps)
    unknown.forEach((g) =>
      add(
        (g.side === 'clip' ? 'Clip' : 'Source') + ' at ' + seconds(g.start),
        g,
        'border border-white/20 hover:bg-white/10',
      ),
    )
  if (!turns && !overlaps)
    gaps.forEach((g, i) =>
      add(
        'Gap ' + (i + 1) + ' · ' + seconds(g.end - g.start),
        g,
        'bg-[#ffac89] text-[#301708] hover:bg-[#ffccb2]',
      ),
    )
  const srcSet = turns || overlaps || (!gaps.length && !unknown.length) ? f.pieces : []
  srcSet.forEach((p, i) =>
    add(
      'Part ' + (i + 1) + ' at ' + seconds(p.from),
      { side: 'source', start: p.from, end: p.until },
      'border border-white/20 hover:bg-white/10',
    ),
  )
  if (f.pieces.length) {
    const begin = Math.max(0, Math.min(...f.pieces.map((p) => p.from)) - 2)
    const end = Math.min(whole, Math.max(...f.pieces.map((p) => p.until)) + 2)
    add('Hear in context', { side: 'source', start: begin, end }, 'border border-white/20 hover:bg-white/10')
  }
  set(
    'disclaimer',
    !f.pieces.length
      ? 'The files may be unrelated, shifted in pitch or played at different speeds. No match does not prove an edit.'
      : (missed > 0.2 ? seconds(missed) + ' of the clip did not align. ' : '') +
          (unknown.length ? 'Silence, noise and substitutions can all break a match. ' : '') +
          'Matches show shared sound. Short edits may be missed and repeated sounds can line up in several places.',
  )
  paint = plot(map, f)
  map.style.cursor = 'pointer'
}
function wav(s: string) {
  const binary = atob(s),
    buf = Uint8Array.from(binary, (c) => c.charCodeAt(0)),
    v = new DataView(buf.buffer)
  let at = 12
  while (at + 8 < v.byteLength) {
    const id = v.getUint32(at),
      n = v.getUint32(at + 4, true)
    if (id === 0x64617461) return Float32Array.from(new Int16Array(v.buffer, at + 8, n / 2), (x) => x / 32768)
    at += 8 + n + (n % 2)
  }
  throw Error('The example is incomplete.')
}
function sample(reverse: boolean) {
  reordered = reverse
  const source = wav(DEMO)
  const pairs = reverse
    ? [
        [8.1, 10.27],
        [0.07, 2.51],
        [11.15, 13.14],
      ]
    : [
        [0, 2.54],
        [8, 10.1],
        [14.37, 17.11],
      ]
  const clip = Float32Array.from(
    pairs.flatMap(([start, end]) => Array.from(source.slice(Math.round(start * rate), Math.round(end * rate)))),
  )
  set('title', 'Apollo 13 · Mission radio')
  set('example', reverse ? 'Reordered test edit made from NASA audio' : 'Shortened test edit made from NASA audio')
  button('shuffle').hidden = false
  button('demo').hidden = true
  el('origin').hidden = false
  set('shuffle', reverse ? 'Try a shortened edit' : 'Try a reordered edit')
  render({ source, clip, pieces: align(source, clip) })
}
async function durationHint(file: File) {
  const audio = document.createElement('audio')
  const path = URL.createObjectURL(file)
  try {
    return await new Promise<number>((done) => {
      const timer = window.setTimeout(() => done(0), 3000)
      const finish = (seconds: number) => {
        window.clearTimeout(timer)
        done(seconds)
      }
      audio.onloadedmetadata = () => finish(Number.isFinite(audio.duration) ? audio.duration : 0)
      audio.onerror = () => finish(0)
      audio.preload = 'metadata'
      audio.src = path
    })
  } finally {
    audio.onloadedmetadata = null
    audio.onerror = null
    audio.removeAttribute('src')
    audio.load()
    URL.revokeObjectURL(path)
  }
}
async function decode(file: File, limit: number) {
  if (file.size > 160000000) throw Error('File is over 160 MB. Export just the audio or trim the recording first.')
  if ((await durationHint(file)) > limit + 0.1)
    throw Error('“' + file.name + '” exceeds the ' + limit / 60 + ' minute limit. Trim it first.')
  const session = new OfflineAudioContext(1, rate, rate)
  let buffer: AudioBuffer
  try {
    buffer = await session.decodeAudioData(await file.arrayBuffer())
  } catch {
    throw Error('Can’t decode “' + file.name + '”. Export the audio to WAV, M4A or MP3 and try again.')
  }
  if (buffer.duration < 0.7) throw Error('Use at least a second of clear audio.')
  if (buffer.duration > limit + 0.1)
    throw Error('“' + file.name + '” exceeds the ' + limit / 60 + ' minute limit. Trim it first.')
  const out = new Float32Array(buffer.length)
  for (let k = 0; k < buffer.numberOfChannels; k++) {
    const channel = buffer.getChannelData(k)
    for (let i = 0; i < out.length; i++) out[i] += channel[i] / buffer.numberOfChannels
  }
  return out
}
function busy(v: boolean) {
  button('go').disabled = v
  for (const id of ['short', 'long']) el<HTMLInputElement>(id).disabled = v
}
async function analyze() {
  const first = el<HTMLInputElement>('short').files?.[0],
    second = el<HTMLInputElement>('long').files?.[0]
  if (!first || !second) {
    set('message', 'Choose a clip and its full source first.')
    return
  }
  const ticket = ++generation
  busy(true)
  try {
    set('message', 'Opening the clip…')
    const clip = await decode(first, 120)
    if (generation !== ticket) return
    set('message', 'Reading source audio…')
    const source = await decode(second, 2700)
    if (generation !== ticket) return
    set('message', 'Locating matching sounds…')
    const url = URL.createObjectURL(new Blob([WORKER], { type: 'text/javascript' }))
    try {
      job = new Worker(url)
    } finally {
      URL.revokeObjectURL(url)
    }
    job.onerror = () => {
      if (generation !== ticket) return
      set('message', 'Could not compare these files. Try shorter audio tracks.')
      busy(false)
      job?.terminate()
      job = undefined
    }
    job.onmessage = ({ data }: { data: Finding }) => {
      if (generation !== ticket) return
      set('title', 'Clip comparison')
      set('example', first.name.slice(0, 36) + ' · ' + second.name.slice(0, 36))
      button('shuffle').hidden = true
      button('demo').hidden = false
      el('origin').hidden = true
      render(data)
      dialog.close()
    }
    job.postMessage({ source, clip }, [source.buffer, clip.buffer])
  } catch (e) {
    if (generation !== ticket) return
    busy(false)
    set('message', e instanceof Error ? e.message : 'Failed to open the recording.')
  }
}
dialog.onclose = () => {
  for (const id of ['short', 'long']) el<HTMLInputElement>(id).value = ''
  generation++
  job?.terminate()
  job = undefined
  busy(false)
}
button('open').onclick = () => {
  stop()
  set('message', 'Max 160 MB per file. Only the audio will be used.')
  dialog.showModal()
}
button('close').onclick = () => dialog.close()
button('go').onclick = () => void analyze()
button('demo').onclick = () => sample(false)
button('saveAudio').onclick = () => {
  stop()
  const exportMap = document.createElement('canvas')
  plot(exportMap, finding, [1072, 275])
  audioCard(
    exportMap,
    !el('origin').hidden,
    el('summary').innerText,
    el('editDur').innerText,
    el('srcDur').innerText,
  )
}
button('shuffle').onclick = () => sample(!reordered)
button('playEdit').onclick = () => void listen(button('playEdit'), 'clip')
button('playSource').onclick = () => {
  const [from, to] = bounds(finding).source
  void listen(button('playSource'), 'source', from, to)
}
map.onclick = (e) => {
  const b = map.getBoundingClientRect()
  const x = Math.min(1, Math.max(0, (e.clientX - b.left) / b.width))
  const side: Side = e.clientY - b.top < b.height / 2 ? 'clip' : 'source'
  const region = bounds(finding)[side]
  stop()
  void listen(
    button(side === 'source' ? 'playSource' : 'playEdit'),
    side,
    region[0] + x * (region[1] - region[0]),
    region[1],
  )
}
function tab(text: boolean) {
  stop()
  mode = text ? 'text' : 'audio'
  button('sound').setAttribute('aria-pressed', String(!text))
  button('text').setAttribute('aria-pressed', String(text))
  el('audio').hidden = text
  el('open').hidden = text
  el('quotes').hidden = !text
  set(
    'purpose',
    text
      ? 'Compare a quote with the full text. See the words in between.'
      : 'Compare a short clip with the original. Play the missing seconds.',
  )
  if (!text) paint = plot(map, finding)
}
function selectMode(text: boolean) {
  tab(text)
  if (location.protocol === 'https:') history.replaceState(null, '', text ? '#quote' : '#clip')
}
button('text').onclick = () => selectMode(true)
button('sound').onclick = () => selectMode(false)
window.addEventListener('hashchange', () => tab(location.hash === '#quote'))
window.addEventListener('pagehide', stop)
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') stop()
})
window.addEventListener('resize', () => {
  if (mode === 'audio') paint = plot(map, finding)
})
sample(false)
if (location.hash === '#quote') tab(true)
