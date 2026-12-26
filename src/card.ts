// Draw at a consistent resolution for desktop and phone downloads.
// Cards never include the user's file names, audio samples or device metadata.
type Run = { text: string; ink: string }
const white = '#f6f6f6',
  muted = '#b3b7be',
  green = '#c7ff92',
  orange = '#ffaa82'
function card(label: string, headline: string) {
  const canvas = document.createElement('canvas')
  const w = 1200
  canvas.width = w
  canvas.height = 2400
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#101113'
  ctx.fillRect(0, 0, w, canvas.height)
  function draw(text: string, y: number, size: number, ink = white, bold = false, x = 64) {
    ctx.font = (bold ? 'bold ' : '') + size + 'px -apple-system,BlinkMacSystemFont,Arial,sans-serif'
    ctx.fillStyle = ink
    ctx.fillText(text, x, y, w - 128)
  }
  function paragraph(runs: Run[], top: number, size: number, lines: number) {
    ctx.font = size + 'px -apple-system,BlinkMacSystemFont,Arial,sans-serif'
    let x = 64,
      y = top,
      line = 1
    const space = ctx.measureText(' ').width
    let pad = 0
    for (const { text, ink } of runs) {
      for (const word of text.split(/(\s+)/u)) {
        if (!word) continue
        if (!word.trim()) {
          pad = space
          continue
        }
        const length = ctx.measureText(word).width
        if (x + pad + length > w - 114 && x !== 64) {
          if (line >= lines) {
            draw('…', y, size, muted, false, x)
            return y
          }
          x = 64
          y += Math.ceil(1.36 * size)
          line++
        }
        if (x > 64) x += pad
        pad = 0
        draw(word, y, size, ink, false, x)
        x += Math.min(length, w - 128)
      }
    }
    return y
  }
  function line(y: number) {
    ctx.fillStyle = '#36383d'
    ctx.fillRect(64, y, w - 128, 2)
  }
  draw('uncut', 83, 42, green, true)
  draw(label, 80, 24, muted, false, 231)
  line(116)
  const title = paragraph([{ text: headline, ink: white }], 197, 52, 3)
  function download(bottom: number, note: string) {
    draw(note, bottom + 60, 23, muted)
    line(bottom + 104)
    draw('Uncut by Zeel Patel', bottom + 164, 27, white, true)
    draw('kapersky1337.github.io/uncut', bottom + 164, 25, muted, false, 785)
    const copy = document.createElement('canvas')
    copy.width = w
    copy.height = Math.min(canvas.height, bottom + 215)
    copy.getContext('2d')!.drawImage(canvas, 0, 0)
    const link = document.createElement('a')
    link.href = copy.toDataURL('image/png')
    link.download = 'Uncut.png'
    link.click()
  }
  return { draw, paragraph, download, ctx, title }
}
export function audioCard(map: HTMLCanvasElement, demo: boolean, summary: string, clip: string, source: string) {
  const { draw, download, ctx, title } = card(
    demo
      ? 'NASA · Apollo 13 mission radio · Deliberate test edit'
      : 'User-supplied recordings · Possible alignment',
    summary,
  )
  draw(clip, title + 72, 29, muted)
  ctx.drawImage(map, 64, title + 100, 1072, 275)
  draw(source, title + 423, 29, muted)
  download(title + 455, 'Matching colors connect shared sound. A match cannot establish authenticity or intent.')
}
export function textCard(q: string, spans: Run[], example: boolean, summary: string) {
  const { draw, download, paragraph, title } = card(
    example ? 'Fictional example · Quote comparison' : 'User-supplied text · Possible match',
    summary,
  )
  draw('Quote', title + 70, 27, muted, true)
  const low = paragraph([{ text: q, ink: white }], title + 132, 37, 6)
  draw('Source excerpt  /  Green matches the quote. Orange falls between matches.', low + 88, 26, muted, true)
  const high = paragraph(spans, low + 154, 37, 18)
  download(
    high + 20,
    'Excerpts may be shortened. Check the original wording, speaker and punctuation before sharing.',
  )
}
export const cardInk = { green, orange, muted, white }
