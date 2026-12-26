// Free-running capture: no pump override — the game runs on the real rAF
// (anti-throttle flags keep it at vsync pace); screenshots + sampler samples
// correlate by wall clock. Used to isolate pump-induced artifacts.
import {readdirSync, mkdirSync, writeFileSync} from 'node:fs'
import {chromium} from 'playwright-core'

const scene = process.argv[2] || 'walk'
const who = process.argv[3] || ''
const width = 480, height = 270
const outDir = `out/shots/animreview/freerun-${who || 'rook'}-${scene}`
mkdirSync(outDir, {recursive: true})

const cache = process.env.HOME + '/.cache/ms-playwright'
const exe = readdirSync(cache).filter(d => d.startsWith('chromium-')).sort().reverse()
  .map(d => { try { return readdirSync(`${cache}/${d}/chrome-linux64`).includes('chrome') ? `${cache}/${d}/chrome-linux64/chrome` : null } catch { return null } }).find(Boolean)

const browser = await chromium.launch({executablePath: exe, args: [
  '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
  '--no-sandbox', '--disable-dev-shm-usage', '--mute-audio',
  '--disable-frame-rate-limit', '--disable-gpu-vsync',
  '--disable-backgrounding-occluded-windows', '--disable-features=CalculateNativeWinOcclusion']})
const page = await browser.newPage({viewport: {width, height}, deviceScaleFactor: 1})
const errors = []
page.on('pageerror', e => errors.push(e.message.slice(0, 160)))
await page.goto(`http://127.0.0.1:4173/?proof&live&low=1&crowd=off&radio=0${who ? '&who=' + who : ''}`, {waitUntil: 'load', timeout: 90000})
await page.waitForFunction(() => !!globalThis.rook, null, {timeout: 240000})
await page.waitForTimeout(4000)
console.log('booted, running free')

// in-page mirror grabber riding the real rAF
await page.evaluate(() => {
  const rook = globalThis.rook
  const gl = document.querySelector('canvas')
  const mirror = document.createElement('canvas')
  mirror.width = gl.width; mirror.height = gl.height
  const mc = mirror.getContext('2d')
  const buf = globalThis.__cap = {frames: []}
  const tmp = rook.root.position.clone()
  const byName = {}
  for (const b of rook.bones) byName[b.name] = b
  const pick = ['hip', 'head', 'foot_l', 'foot_r'].map(n => byName[n]).filter(Boolean)
  const loop = () => {
    rook.root.updateMatrixWorld(true)
    const a = rook.action ?? {}
    const vel = a.velocity ?? {x: 0, z: 0}
    mc.drawImage(gl, 0, 0, mirror.width, mirror.height)
    buf.frames.push({w: Date.now(), mode: a.mode, speed: +Math.hypot(vel.x ?? 0, vel.z ?? 0).toFixed(2)})
    requestAnimationFrame(loop)
  }
  requestAnimationFrame(loop)
  window.__shot = () => ({png: mirror.toDataURL('image/png'), at: Date.now()})
})

const shots = []
const t0 = Date.now()
if (scene === 'walk') await page.keyboard.down('w')
for (let i = 0; i < 40; i++) {
  const s = await page.evaluate(() => window.__shot())
  writeFileSync(`${outDir}/s${String(i).padStart(3, '0')}.png`, Buffer.from(s.png.slice('data:image/png;base64,'.length), 'base64'))
  shots.push({i, at: s.at - t0})
  await page.waitForTimeout(i % 4 === 3 ? 250 : 450)
}
if (scene === 'walk') await page.keyboard.up('w')
writeFileSync(`${outDir}/shots.json`, JSON.stringify({shots, errors}, null, 1))
console.log('done', shots.length, 'shots; errors:', errors.length ? errors.slice(0, 3) : 'zero')
await browser.close()
process.exit(0)
