// Screenshot a swing take or a release flourish from the capture build.
// Usage: node scripts/takes_capture.mjs LABEL [--take N] [--trick name]
//        [--size 1200x675] [--zoom 1.6]
// Builds nothing: run `npm run capture` first. Loads ?proof with the take
// or trick pinned, casts a line from the summit, and saves a PNG every
// few steps of the swing, plus one after the release.
import { chromium } from 'playwright-core'
import { readFileSync, readdirSync, existsSync, writeFileSync, mkdirSync } from 'node:fs'
import { resolve, join, extname } from 'node:path'
import { homedir } from 'node:os'
import { parseArgs } from 'node:util'

const { values, positionals } = parseArgs({
  allowPositionals: true, options: {
    take: { type: 'string' }, trick: { type: 'string' }, mode: { type: 'string' },
    size: { type: 'string', default: '1200x675' }, zoom: { type: 'string', default: '1.4' },
    origin: { type: 'string' },
    source: { type: 'string', default: 'out/capture' }
  }})
if (positionals.length !== 1) {
  console.log('Usage: node scripts/takes_capture.mjs LABEL [--take N] [--trick name]')
  process.exit(1)
}
const [label] = positionals
if (!/^[a-z0-9][-_.a-z0-9/]*$/i.test(label) || label.includes('..')) throw Error('Invalid label')
const dest = resolve('out/replay/', label)
mkdirSync(dest, { recursive: true })
const root = resolve(values.source)
const [width, height] = values.size.split('x').map(Number)
const query = new URLSearchParams()
if (values.mode) query.set('mode', values.mode)
if (values.take) query.set('take', values.take)
if (values.trick) query.set('trick', values.trick)

// Run to the roof edge, leap and catch, ride the swing, let go on the rise.
const frames = [
  { steps: 0, view: { zoom: Number(values.zoom) } },
  { steps: 110, input: { y: 1, run: true } },
  { steps: 40, input: { y: 1, run: true, grip: true } },
  { steps: 40, input: { y: 1, grip: true } },
  { steps: 55, input: { y: 1, grip: true } },
  { steps: 55, input: { y: 1, grip: true } },
  { steps: 55, input: { y: 1, grip: true } },
  { steps: 55, input: { y: 1, grip: true } },
  { steps: 55, input: { y: 1, grip: true } },
  { steps: 55, input: { y: 1, grip: true } },
  { steps: 20, input: { y: 1 } },
  { steps: 26, input: { y: 1 } },
  { steps: 26, input: { y: 1 } },
  { steps: 30, input: { y: 1 } }
]

const cache = join(homedir(), '.cache/ms-playwright')
const executablePath = process.env.CHROME || (existsSync(cache) && readdirSync(cache)
  .filter(n => n.startsWith('chromium_headless_shell-')).sort().reverse()
  .map(n => join(cache, n, 'chrome-headless-shell-linux64/chrome-headless-shell')).find(f => existsSync(f))) || undefined
const args = ['--use-angle=swiftshader', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader', '--enable-webgl']
const browser = await chromium.launch({ executablePath, args })
const start = performance.now()
try {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1, serviceWorkers: 'block' })
  const errors = []
  page.on('pageerror', err => { errors.push(err.message); console.error(err) })
  page.on('console', msg => {
    // Offline captures abort the radio's stream and any pack the capture
    // build does not ship; those log as resource errors. Keep the rest.
    if (msg.type() === 'error' && !/Failed to load resource/.test(msg.text())) errors.push(msg.text())
    if (!msg.text().includes('GPU stall')) console.log(msg.type(), msg.text().slice(0, 400))
  })
  if (!values.origin) {
    await page.route('**/*', route => {
      const url = new URL(route.request().url())
      const path = resolve(root, url.pathname === '/' ? 'index.html' : '.' + url.pathname)
      if (url.origin !== 'http://localhost' || !path.startsWith(root + '/') || !existsSync(path)) return route.abort()
      const type = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css' }
      return route.fulfill({ path, contentType: type[extname(path)] || 'application/octet-stream' })
    })
  }
  // With --origin, a server that also speaks the encrypted /scene protocol
  // (scripts/boot_proxy.js with SCENE_ROOT=out/capture) serves the page, so
  // the figure packs load and the real character is drawn.
  await page.goto((values.origin || 'http://localhost') + '/?proof' + (query.toString() ? '&' + query : ''))
  await page.waitForFunction(() => window.study || document.querySelector('#dawn.error'), {}, { timeout: 150000 })
  if (errors.length) throw Error(errors.join('\n'))
  console.log('Ready in', Math.round(performance.now() - start), 'ms  label=' + label, query.toString())
  for (let i = 0; i < frames.length; i++) {
    const { record, png, error, probe } = await page.evaluate(frame => {
      const record = window.study.draw(frame)
      const canvas = document.querySelector('#scene')
      // Pose sanity: walk the actor's bones and report NaN quaternions and
      // how far the skeleton spreads. A sane figure stays within a few
      // metres of itself however the card skins it.
      const root = window.study?.game?.actor?.root || window.__2d5?.game?.actor?.root
      let probe = null
      if (root) {
        root.updateMatrixWorld(true)
        let bones = 0, nan = 0
        const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]
        root.traverse(o => {
          if (!o.isBone) return
          bones++
          const q = o.quaternion
          if (![q.x, q.y, q.z, q.w].every(Number.isFinite)) nan++
          const e = o.matrixWorld.elements
          for (let k = 0; k < 3; k++) {
            const v = e[12 + k]
            if (!Number.isFinite(v)) { nan++; return }
            if (v < lo[k]) lo[k] = v
            if (v > hi[k]) hi[k] = v
          }
        })
        probe = { bones, nan, spread: lo[0] < 1e8 ? [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]].map(v => Math.round(v * 100) / 100) : null }
      }
      return { record, png: canvas.toDataURL().split(',')[1], error: canvas.getContext('webgl2').getError(), probe }
    }, frames[i])
    if (error || errors.length) throw Error('GL ' + error + ' ' + errors.join('\n'))
    const file = String(i).padStart(3, '0')
    writeFileSync(join(dest, file + '.png'), Buffer.from(png, 'base64'))
    console.log(file, record.mode.padEnd(6), record.position.map(x => x.toFixed(1)).join(' '),
      probe ? `bones=${probe.bones} nan=${probe.nan} spread=${JSON.stringify(probe.spread)}` : 'no-actor')
  }
} finally {
  await browser.close()
}
