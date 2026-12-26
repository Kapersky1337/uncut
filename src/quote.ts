import { textCard, cardInk } from './card'
import { compile, type Match } from '../engine/index'
const input = document.querySelector<HTMLTextAreaElement>('#quote')!
const ref = document.querySelector<HTMLTextAreaElement>('#reference')!
const box = document.getElementById('excerpt')!
const explain = document.getElementById('explain')!
const file = document.querySelector<HTMLInputElement>('#textFile')!
const library = document.getElementById('library')!
const candidates = document.getElementById('candidates')!
const demo =
  'We plan to make the entire service free for everyone during the first month. After that, existing members can keep their current plan. Only the new family plan will go up in price. No one needs to change their account today.'
const extract = 'We plan to make the entire service free for everyone. No one needs to change their account today.'
const count = (s: string) => s.match(/[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu)?.length ?? 0
type Entry = { id: string; name: string; text: string; times: { at: number; time: string }[] }
let sources: Entry[] = []
let lookup: ReturnType<typeof compile> | undefined
function entry(id: string, name: string, raw: string): Entry {
  const times: Entry['times'] = []
  let text = raw
  if (/\.(srt|vtt)$/i.test(name)) {
    text = ''
    for (const group of raw.replace(/\r/g, '').split(/\n\s*\n/)) {
      const lines = group.split('\n')
      const n = lines.findIndex((s) => s.includes('-->'))
      if (n < 0) continue
      const words = lines
        .slice(n + 1)
        .join(' ')
        .replace(/<[^>]+>/g, '')
        .trim()
      if (!words) continue
      times.push({ at: text.length, time: lines[n].split('-->')[0].trim() })
      text += words + ' '
    }
  }
  return { id, name, text, times }
}
function node(text: string, style: string) {
  const el = document.createElement('span')
  el.className = style
  el.textContent = text
  return el
}
function report(text: string) {
  candidates.replaceChildren()
  box.replaceChildren(node(text, 'text-lg font-medium'))
  explain.textContent = ''
}
function show(best: Match, source: Entry, q: string) {
  const full = source.text
  ref.value = full
  const ordered = [...best.spans].sort((a, b) => a.start - b.start)
  const lo = ordered[0].start,
    hi = ordered.at(-1)!.end
  const jumps = best.spans.some((a, i) => i > 0 && a.start < best.spans[i - 1].start)
  let missing = 0,
    skipped = 0
  const legend = document.createElement('p')
  const message = document.createElement('h3')
  message.className = 'text-xl font-semibold tracking-tight'
  legend.className = 'mt-1 mb-4 text-sm text-white/70'
  const rendered = document.createElement('p')
  rendered.className = 'whitespace-pre-line break-words text-[17px] leading-[1.9]'
  const append = (s: string, color: string) => rendered.append(node(s, color))
  const begin = Math.max(0, lo - 220)
  append((begin ? '…' : '') + full.slice(begin, lo), 'text-white/60')
  let prev = lo
  for (const s of ordered) {
    const gap = full.slice(prev, s.start)
    const words = count(gap)
    const display = gap.length > 1800 ? gap.slice(0, 740) + ' … [excerpt shortened] … ' + gap.slice(-740) : gap
    missing += words
    append(display, words ? 'rounded-sm bg-[#653622] text-[#ffad89]' : '')
    const stamp = source.times.findLast((c) => c.at <= s.start)
    if (jumps || stamp)
      append(
        ' ' + [jumps ? String(best.spans.indexOf(s) + 1) : '', stamp?.time].filter(Boolean).join(' · ') + ' ',
        'rounded-sm bg-white text-xs font-bold text-black',
      )
    append(full.slice(s.start, s.end), 'rounded-sm bg-[#334526] text-[#d1ffa7]')
    prev = s.end
  }
  append(full.slice(hi, hi + 220) + (full.length > hi + 220 ? '…' : ''), 'text-white/60')
  const unknown: string[] = []
  let cursor = 0
  for (const s of best.spans) {
    const text = q.slice(cursor, s.qStart)
    if (count(text)) unknown.push(text.trim())
    skipped += count(text)
    cursor = s.qEnd
  }
  const tail = q.slice(cursor)
  if (count(tail)) unknown.push(tail.trim())
  skipped += count(tail)
  const labels = []
  if (jumps) labels.push('Fragments out of order')
  if (missing) labels.push(missing + ' source word' + (missing === 1 ? '' : 's') + ' between matches')
  if (skipped) labels.push(skipped + ' unmatched quote word' + (skipped === 1 ? '' : 's'))
  message.textContent = labels.join(' · ') || 'Matching words in sequence'
  legend.textContent =
    'Source order. Green marks shared text. Orange marks words between fragments.' +
    (jumps ? ' Numbers give the order in the quote.' : '')
  const tag = node('Possible match · ' + source.name, 'mb-2 block break-all text-sm font-medium text-white/75')
  const save = document.createElement('button')
  save.textContent = 'Save comparison'
  save.id = 'saveText'
  save.className = 'mt-5 rounded-full bg-white/10 px-4 py-2 text-sm font-medium hover:bg-white/15'
  save.onclick = () => {
    const segments = Array.from(rendered.children, (el) => ({
      text: el.textContent ?? '',
      ink: el.className.includes('#d1ffa7')
        ? cardInk.green
        : el.className.includes('#ffad89')
          ? cardInk.orange
          : el.className.includes('text-xs')
            ? cardInk.white
            : cardInk.muted,
    }))
    textCard(q, segments, full === demo, message.textContent ?? 'Possible match')
  }
  box.replaceChildren(tag, message, legend, rendered)
  if (unknown.length)
    box.append(node('Unmatched in the quote: ' + unknown.join(' / '), 'mt-4 block text-[15px] text-[#ffaf95]'))
  box.append(save)
  explain.textContent =
    (full === demo ? 'Fictional example. ' : '') +
    'Comparison ignores case and punctuation, including signs. A source may contain more than one speaker or repeated phrases. Check the original before drawing conclusions.'
}
function recover() {
  const q = input.value
  if (!q.trim() || (!ref.value.trim() && !sources.length))
    return report('Paste both the quote and the source to compare them.')
  if (q.length > 50000) return report('Use a shorter quote under 50,000 characters.')
  if (count(q) < 4 || count(q) > 512) return report('Use between 4 and 512 words for the quote.')
  if (!sources.length && ref.value.length > 1400000)
    return report('Choose a section under 1.4 million characters.')
  const docs = sources.length ? sources : [entry('0', ref.value === demo ? 'Example' : 'Pasted text', ref.value)]
  lookup ??= compile(docs)
  const results = lookup(q)
  if (!results[0]?.spans.length)
    return report('No clear match. Try a longer verbatim fragment or a different source.')
  candidates.replaceChildren()
  if (results.length > 1) {
    results.forEach((match, i) => {
      const b = document.createElement('button')
      b.className =
        'max-w-48 truncate rounded-lg bg-white/10 px-3 py-2 text-sm aria-pressed:bg-white aria-pressed:text-black'
      b.textContent = docs[+match.id].name
      b.setAttribute('aria-pressed', String(!i))
      b.onclick = () => {
        for (const other of Array.from(candidates.children))
          other.setAttribute('aria-pressed', String(other === b))
        show(match, docs[+match.id], q)
      }
      candidates.append(b)
    })
  }
  show(results[0], docs[+results[0].id], q)
}
function clearLibrary() {
  sources = []
  lookup = undefined
  library.textContent = ''
}
function reset() {
  clearLibrary()
  input.value = extract
  ref.value = demo
  recover()
}
document.getElementById('trace')!.onclick = recover
document.getElementById('resetText')!.onclick = reset
document.getElementById('loadText')!.onclick = () => file.click()
file.onchange = async () => {
  const files = Array.from(file.files ?? [])
  file.value = ''
  if (!files.length) return
  if (files.length > 100 || files.reduce((a, b) => a + b.size, 0) > 2400000)
    return report('Choose up to 100 text files under 2.4 MB combined.')
  try {
    const all = await Promise.all(files.map(async (f, i) => entry(String(i), f.name, await f.text())))
    if (!all.some((f) => f.text.trim())) return report('Could not read any text. Try pasting the transcript.')
    clearLibrary()
    sources = all
    ref.value = all[0].text
    library.textContent =
      files.length +
      ' ' +
      (files.length === 1 ? 'source' : 'sources') +
      ' loaded. Editing source text switches to that text alone.'
    recover()
  } catch {
    report('Could not read these files. Try pasting the text.')
  }
}
input.oninput = () => report('Select Recover context to compare the new text.')
ref.oninput = () => {
  clearLibrary()
  report('Select Recover context to compare the new text.')
}
reset()
