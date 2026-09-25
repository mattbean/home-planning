// Inlines the no-split build into dist-single/roomy.html: one file that
// runs anywhere, even opened straight from disk.
import { readFileSync, writeFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

const dir = 'dist-single/build'
let html = readFileSync(join(dir, 'index.html'), 'utf8')
const assets = join(dir, 'assets')
const files = readdirSync(assets)
const js = files.filter((f) => f.endsWith('.js'))
const css = files.filter((f) => f.endsWith('.css'))
if (js.length !== 1) throw new Error(`expected one script, found ${js.length}: ${js.join(', ')}`)

// Keep "</script" inside the code from closing the inline tag early.
const code = readFileSync(join(assets, js[0]), 'utf8').replace(/<\/script/gi, '<\\/script')
const styles = css.map((f) => readFileSync(join(assets, f), 'utf8')).join('\n')

html = html
  .replace(/<script type="module"[^>]*src="[^"]+"><\/script>\s*/, '')
  .replace(/<link rel="stylesheet"[^>]*>\s*/g, '')
  .replace('</head>', () => `  <style>${styles}</style>\n  </head>`)
  .replace('</body>', () => `  <script type="module">${code}</script>\n  </body>`)

writeFileSync('dist-single/roomy.html', html)
console.log(`dist-single/roomy.html (${(html.length / 1024 / 1024).toFixed(2)} MB)`)
