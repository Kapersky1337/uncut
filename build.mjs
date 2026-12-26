import { build } from 'esbuild'
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
const compile = async (path, define = {}) =>
  (
    await build({
      entryPoints: ['src/' + path],
      write: false,
      target: 'safari16',
      bundle: true,
      define,
      legalComments: 'inline',
      minify: true,
    })
  ).outputFiles[0].text
const worker = await compile('worker.ts')
const js = await compile('app.ts', {
  WORKER: JSON.stringify(worker),
  DEMO: JSON.stringify(readFileSync('media/apollo.wav', 'base64')),
})
const css = execFileSync('node_modules/.bin/tailwindcss', ['-i', '-', '--minify'], {
  encoding: 'utf8',
  input:
    '@import "tailwindcss" source(none);@source "./src";@source "./index.html";@layer base {body{font-family:-apple-system,BlinkMacSystemFont,"Helvetica Neue",Arial,sans-serif} [hidden]{display:none!important} button:not(:disabled){cursor:pointer;touch-action:manipulation} button:disabled{opacity:.55} :focus-visible{outline:2px solid #c2ff72;outline-offset:2px} dialog::backdrop{background:#020308a0;backdrop-filter:blur(9px)} }',
})
mkdirSync('dist', { recursive: true })
writeFileSync(
  'dist/index.html',
  readFileSync('index.html', 'utf8')
    .replace('<!--styles-->', () => '<style>' + css + '</style>')
    .replace('<!--script-->', () => '<script>' + js.replaceAll('</script', '<\\/script') + '</script>'),
)
