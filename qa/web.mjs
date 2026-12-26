import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { chromium, webkit } from 'playwright'
import { execFileSync } from 'node:child_process'
const audio = readFileSync('media/apollo.wav')
const clip = execFileSync('ffmpeg', [
  '-v',
  'error',
  '-ss',
  '0.8',
  '-i',
  'media/apollo.wav',
  '-t',
  '4.8',
  '-ar',
  '12000',
  '-f',
  'wav',
  'pipe:1',
])
const mp4 = execFileSync('ffmpeg', [
  '-v',
  'error',
  '-f',
  'lavfi',
  '-i',
  'color=c=blue:s=160x96:r=10',
  '-ss',
  '0.91',
  '-i',
  'media/apollo.wav',
  '-t',
  '5.4',
  '-c:v',
  'libx264',
  '-c:a',
  'aac',
  '-ar',
  '44100',
  '-b:a',
  '96k',
  '-movflags',
  'frag_keyframe+empty_moov',
  '-f',
  'mp4',
  'pipe:1',
])
for (const e of [chromium, webkit]) {
  const b = await e.launch(e === chromium ? { channel: 'chrome', args: ['--mute-audio'] } : {})
  try {
    const p = await b.newPage({
      viewport: e === chromium ? { width: 1200, height: 850 } : { width: 390, height: 844 },
      acceptDownloads: true,
    })
    p.setDefaultTimeout(6000)
    const errors = []
    p.on('pageerror', (err) => errors.push(err.message))
    p.on('console', (m) => {
      if (m.type() === 'error') console.log(m.text())
    })
    const profile = e.name()
    await p.goto(process.env.DEMO_URL ?? new URL('../dist/index.html', import.meta.url).href)
    console.log(profile, errors, await p.locator('#summary').innerText())
    await p.screenshot({ path: 'qa/' + profile + '.png', fullPage: true })
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
    assert.match(await p.locator('#summary').innerText(), /^2 gaps/)
    async function save(id) {
      const [d] = await Promise.all([p.waitForEvent('download'), p.click('#' + id)])
      assert.equal(d.suggestedFilename(), 'Uncut.png')
      const path = 'qa/' + profile + '-' + id + '.png'
      await d.saveAs(path)
      assert.equal(readFileSync(path).readUInt32BE(16), 1200)
    }
    await save('saveAudio')
    if (e === chromium) {
      await p.click('#jumps button:first-child')
      await p.waitForSelector('#jumps button:has-text("Stop")')
      await p.keyboard.press('Escape')
      assert.equal(await p.locator('#jumps button:has-text("Stop")').count(), 0)
    }
    await p.click('#shuffle')
    assert.match(await p.locator('#summary').innerText(), /out of order/)
    await p.click('#text')
    console.log('text', await p.locator('#excerpt h3').innerText())
    await p.screenshot({ path: 'qa/' + profile + '-text.png', fullPage: true })
    await save('saveText')
    await p.fill('#quote', 'We do not know if this is true or if this is an error.')
    await p.click('#trace')
    assert.match(await p.locator('#excerpt').innerText(), /No clear match/)
    await p.fill('#quote', 'We sent a new robot to the far side of the moon.')
    const text = (name, s) => ({ name, mimeType: 'text/plain', buffer: Buffer.from(s) })
    await p.setInputFiles('#textFile', [
      text('other.txt', 'The traffic continues in both directions along the highway.'),
      text(
        'space.vtt',
        'WEBVTT\n\n00:00:15.600 --> 00:00:18.100\nWe sent a new robot last night to the far side of the moon.\n',
      ),
    ])
    await p.waitForSelector('#excerpt:has-text("space.vtt")')
    assert.match(await p.locator('#excerpt').innerText(), /00:00:15.600/)
    assert.match(await p.locator('#excerpt h3').innerText(), /2 source words/)
    await p.fill('#quote', 'to the far side of the moon. We sent a new robot')
    await p.click('#trace')
    assert.match(await p.locator('#excerpt h3').innerText(), /out of order/)
    await p.fill('#reference', 'It is time to finish the experiment.')
    await p.click('#trace')
    assert.match(await p.locator('#excerpt').innerText(), /No clear match/)
    await p.click('#resetText')
    await p.click('#sound')
    await p.click('#open')
    await p.click('#go')
    assert.match(await p.locator('#message').innerText(), /Choose/)
    const load = (id, name, buffer) => p.setInputFiles(id, { name, mimeType: 'audio/wav', buffer })
    await load('#short', 'sample.wav', clip)
    await load('#long', 'sample longer.wav', audio)
    await p.click('#go')
    try {
      await p.waitForSelector('dialog', { state: 'hidden' })
    } catch (err) {
      console.log(await p.locator('#message').innerText())
      throw err
    }
    console.log(await p.locator('#summary').innerText())
    assert.match(await p.locator('#summary').innerText(), /One aligned region/)
    if (e === chromium) {
      await p.click('#open')
      await p.setInputFiles('#short', { name: 'test.mp4', mimeType: 'video/mp4', buffer: mp4 })
      await load('#long', 'source.wav', audio)
      await p.click('#go')
      try {
        await p.waitForSelector('dialog', { state: 'hidden' })
      } catch (err) {
        console.log(await p.locator('#message').innerText())
        throw err
      }
      console.log('AAC video', await p.locator('#summary').innerText())
      assert.match(await p.locator('#summary').innerText(), /One aligned region/)
    }
    await p.click('#demo')
    assert.match(await p.locator('#summary').innerText(), /^2 gaps/)
    assert.deepEqual(errors, [])
    console.log(profile, 'pass')
  } finally {
    await b.close()
  }
}
