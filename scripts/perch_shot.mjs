// Screenshot the perch takes from the capture build, staged by ?rehearse=perch.
// Usage: node scripts/perch_shot.mjs LABEL [--vary .15] [--marks .2,1,4]
//        [--who spider] [--size 900x600] [--yaw 0,1.57,3.14] [--arm 2.8]
//        [--pitch 0] [--settle 45] [--origin http://...]
// The player stands still, so the rehearsal stages the perch crouch; the
// game's own lens is steered (yaw/pitch/arm) and eased over a few blind
// steps, then the official film pass paints the shot.
import { chromium } from 'playwright-core'
import { readFileSync, readdirSync, existsSync, writeFileSync, mkdirSync } from 'node:fs'
import { resolve, join, extname } from 'node:path'
import { homedir } from 'node:os'
import { parseArgs } from 'node:util'

const { values, positionals } = parseArgs({
  allowPositionals: true, options: {
    vary: { type: 'string' }, who: { type: 'string' }, rehearse: { type: 'string', default: 'perch' },
    size: { type: 'string', default: '900x600' }, marks: { type: 'string', default: '.2,1,4' },
    yaw: { type: 'string', default: '0,1.05,2.09,3.14' }, arm: { type: 'string', default: '2.8' },
    pitch: { type: 'string', default: '0' }, settle: { type: 'string', default: '45' },
    origin: { type: 'string' }, source: { type: 'string', default: 'out/capture' }
  }})
if (positionals.length !== 1) {
  console.log('Usage: node scripts/perch_shot.mjs LABEL [--vary .15] [--yaw 0,1.57,3.14]')
  process.exit(1)
}
const [label] = positionals
if (!/^[a-z0-9][-_.a-z0-9/]*$/i.test(label) || label.includes('..')) throw Error('Invalid label')
const dest = resolve('out/replay/', label)
mkdirSync(dest, { recursive: true })
const root = resolve(values.source)
const [width, height] = values.size.split('x').map(Number)
const marks = values.marks.split(',').map(Number).sort((a, b) => a - b)
const yaws = values.yaw.split(',').map(Number)
const arm = Number(values.arm)
const pitch = Number(values.pitch)
const settle = Number(values.settle)

const query = new URLSearchParams({ proof: '' })
if (values.rehearse && values.rehearse !== 'none') query.set('rehearse', values.rehearse)
if (values.vary) query.set('vary', values.vary)
if (values.who) query.set('who', values.who)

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
    if (msg.type() === 'error' && !/Failed to load resource/.test(msg.text())) errors.push(msg.text())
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
  await page.goto((values.origin || 'http://localhost') + '/?' + query.toString())
  await page.waitForFunction(() => window.study || document.querySelector('#dawn.error'), {}, { timeout: 150000 })
  if (errors.length) throw Error(errors.join('\n'))
  console.log('Ready in', Math.round(performance.now() - start), 'ms  label=' + label, query.toString())

  // Jump the fixed input clock from mark to mark; steer the lens and let
  // its springs settle over blind steps before the painted shot. The lens
  // yaw is read back from the page (it eases itself), the arm target is
  // tracked here because look() takes a change.
  let last = 0, at = 5.24
  for (const mark of marks) {
    const step = Math.round(mark * 60)
    const jump = last === 0 ? step : step - last
    const first = last === 0
    last = step
    const change = arm - at
    at = arm
    const shots = await page.evaluate(({ jump, yaws, change, pitch, settle, width, height, first }) => {
      const s = window.study, game = s.game
      const out = []
      const record = s.draw(first ? { width, height, reset: true, steps: Math.max(jump, 1), blind: true }
        : { width, height, steps: Math.max(jump, 1), blind: true })
      for (let [i, target] of yaws.entries()) {
        const lens = game.lens
        let d = target - lens.yaw
        d = Math.atan2(Math.sin(d), Math.cos(d))
        lens.look({ dx: d, dy: pitch - lens.pitch, zoom: i === 0 ? change : 0 })
        for (let k = 0; k < settle; k++) game.step({ x: 0, y: 0, grip: false, jump: false, gripDown: false, gripUp: false, jumpDown: false }, { x: 0, y: 0 })
        game.render(0, true)
        out.push({ yaw: target, png: document.querySelector('#scene').toDataURL().split(',')[1] })
      }
      return { shots: out, info: { t: record.t, mode: record.mode, move: record.move,
        p: record.position.map(v => Math.round(v * 10) / 10),
        cam: record.camera.map(v => Math.round(v * 10) / 10), arm: record.arm } }
    }, { jump, yaws, change, pitch, settle, width, height, first })
    console.log('t=' + mark, JSON.stringify(shots.info))
    for (const { yaw, png } of shots.shots)
      writeFileSync(join(dest, `t${String(mark).replace('.', '_')}-y${yaw.toFixed(2)}.png`), Buffer.from(png, 'base64'))
  }
  console.log('wrote shots ->', dest)
} finally {
  await browser.close()
}
