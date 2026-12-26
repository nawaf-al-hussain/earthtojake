// Animation review capture driver (supervisor edition).
//
// The capture build is served statically and driven frame by frame through an
// in-page pump: requestAnimationFrame and performance.now are redirected
// before the page's own scripts run, and one __pump(1) = one 16.67 ms frame =
// one 60 Hz tick, rendered and sampled. Frames are grabbed IN-PAGE by
// mirroring the WebGL canvas into a 2D canvas inside the same pumped task as
// the render (the compositor never presents in this headless setup, so
// page.screenshot is unusable; the drawing buffer is intact only within the
// render's task).
//
// Swiftshader + the full city is heavy on this sandbox's 4 GB, and the
// browser can die mid-run: the supervisor relaunches and replays the scene
// (the pump makes runs deterministic — same ticks, same inputs, same poses).
import {readdirSync, mkdirSync, writeFileSync} from 'node:fs'
import {execSync} from 'node:child_process'
import {chromium} from 'playwright-core'

const scene = process.argv[2] || 'idle'
const opt = s => process.argv.find(a => a.startsWith(s))?.split('=')[1]
const who = opt('--who') || ''
const width = Number(opt('--width') || 400)
const height = Number(opt('--height') || 225)
const outDir = `out/shots/animreview/${who || 'rook'}-${scene}`
mkdirSync(outDir, {recursive: true})

const cache = process.env.HOME + '/.cache/ms-playwright'
const exe = readdirSync(cache).filter(d => d.startsWith('chromium-')).sort().reverse()
  .map(d => {
    try { return readdirSync(`${cache}/${d}/chrome-linux64`).includes('chrome') ? `${cache}/${d}/chrome-linux64/chrome` : null }
    catch { return null }
  }).find(Boolean)

const FLAGS = [
  '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
  '--no-sandbox', '--disable-dev-shm-usage', '--single-process', '--mute-audio',
  '--disable-frame-rate-limit', '--disable-gpu-vsync',
  '--disable-backgrounding-occluded-windows', '--disable-features=CalculateNativeWinOcclusion']

const errors = []
let browser = null, page = null

async function launch() {
  browser = await chromium.launch({executablePath: exe, args: FLAGS})
  page = await browser.newPage({viewport: {width, height}, deviceScaleFactor: 1})
  page.on('pageerror', e => errors.push('PAGEERROR ' + e.message.slice(0, 240)))
  page.on('console', m => { if (m.type() === 'error') errors.push('CONSOLE ' + m.text().slice(0, 240)) })
  await page.addInitScript(() => {
    const realRaf = window.requestAnimationFrame.bind(window)
    const realNow = performance.now.bind(performance)
    let vnow = 0, queue = []
    window.requestAnimationFrame = cb => (queue.push(cb), queue.length)
    performance.now = () => vnow || realNow()
    const beat = () => realRaf(beat)
    realRaf(beat)
    window.__pump = n => {
      for (let i = 0; i < n; i++) {
        vnow += 1000 / 60
        const fire = queue
        queue = []
        for (const cb of fire) cb(vnow)
      }
      return queue.length
    }
  })
}

const dead = () => {
  try { return !page || page.isClosed() || !browser.isConnected() } catch { return true }
}

const query = `?proof&live&low=1&level=0&effort=0&crowd=off&radio=0${who ? '&who=' + who : ''}`
const url = `http://127.0.0.1:4173/${query}`

// One attempt: boot, settle, run the scene. Throws on crash; the supervisor
// retries the whole attempt (deterministic ticks make replays identical).
async function attempt() {
  await launch()
  console.log('boot', url)
  await page.goto(url, {waitUntil: 'load', timeout: 90000})
  let rook = false
  for (let i = 0; i < 400 && !rook; i++) {
    await page.evaluate(() => window.__pump(4))
    if (i % 3 === 0) rook = await page.evaluate(() => !!globalThis.rook)
    if (!rook) await page.waitForTimeout(50)
  }
  if (!rook) throw Error('boot never produced rook')
  for (let i = 0; i < 8; i++) await page.evaluate(() => window.__pump(6))

  // Sampler + in-page frame grabber (see header).
  await page.evaluate(() => {
    const rook = globalThis.rook
    const buf = globalThis.__cap = {frames: []}
    const gl = document.querySelector('canvas')
    const mirror = document.createElement('canvas')
    mirror.width = gl.width
    mirror.height = gl.height
    const mc = mirror.getContext('2d')
    const byName = {}
    for (const b of rook.bones) byName[b.name] = b
    const pick = ['hip', 'head', 'upperarm_l', 'upperarm_r', 'foot_l', 'foot_r', 'hand_l', 'hand_r']
      .map(n => byName[n]).filter(Boolean)
    const tmp = rook.root.position.clone()
    function sample(tag) {
      rook.root.updateMatrixWorld(true)
      const a = rook.action ?? {}
      const vel = a.velocity ?? {x: 0, z: 0}
      const land = []
      for (const b of pick) {
        const p = b.getWorldPosition(tmp)
        land.push([+p.x.toFixed(3), +p.y.toFixed(3), +p.z.toFixed(3)])
      }
      buf.frames.push({tag: tag ?? null,
        mode: a.mode ?? null, move: a.move ?? null, age: +(a.moveAge ?? 0).toFixed(3),
        speed: +Math.hypot(vel.x ?? 0, vel.z ?? 0).toFixed(2), vy: +(vel.y ?? 0).toFixed(2),
        yaw: +rook.root.rotation.y.toFixed(3),
        pos: [+rook.root.position.x.toFixed(2), +rook.root.position.y.toFixed(2), +rook.root.position.z.toFixed(2)],
        feet: [+rook.feet[0].y.toFixed(3), +rook.feet[1].y.toFixed(3)], land})
      if (window.__wantMirror) {
        try { mc.drawImage(gl, 0, 0, mirror.width, mirror.height); window.__wantMirror = false } catch {}
      }
    }
    window.__shot = () => { window.__wantMirror = true; return mirror.toDataURL('image/png') }
    const raf = window.requestAnimationFrame
    const loop = () => { sample(null); raf(loop) }
    raf(loop)
  })
  await page.evaluate(() => { globalThis.__cap.frames.length = 0 })

  const hold = {}
  const press = async (k, on) => {
    if (hold[k] === on) return
    hold[k] = on
    if (on) await page.keyboard.down(k)
    else await page.keyboard.up(k)
  }
  const releaseAll = async () => { for (const k of Object.keys(hold)) await press(k, false) }

  const meta = {scene, who, url, query, frames: [], steps: [], pageErrors: []}
  const shotEvery = Number(opt('--every') || 5)
  let idx = 0
  const run = async steps => {
    for (const st of steps) {
      if (st.release) for (const k of [].concat(st.release)) await press(k, false)
      if (st.press) for (const k of [].concat(st.press)) await press(k, true)
      if (st.wheel) for (let w = 0; w < 10; w++) { await page.mouse.wheel(0, st.wheel / 10); await page.waitForTimeout(40) }
      if (st.cam) {
        const {pitch = 0, lock = true} = st.cam
        if (lock) {
          // The lens captures on MIDDLE-button down (pointers.js), then reads
          // movementX/Y from the locked pointer.
          await page.mouse.move(width / 2, height / 2)
          await page.mouse.down({button: 'middle'})
          await page.waitForTimeout(200)
        }
        const steps = 12
        for (let s = 1; s <= steps; s++) {
          await page.mouse.move(width / 2, height / 2 + (pitch / steps) * s, {steps: 3})
          await page.waitForTimeout(35)
        }
        if (lock) {
          await page.mouse.up({button: 'middle'})
          await page.evaluate(() => document.exitPointerLock?.())
          await page.waitForTimeout(150)
        }
      }
      const n = st.frames ?? 30
      for (let i = 0; i < n; i++) {
        if (dead()) throw Error('browser died at tick ' + idx)
        await page.evaluate(() => window.__pump(1))
        if (idx % shotEvery === 0) {
          await page.evaluate(t => {
            const f = globalThis.__cap.frames
            f[f.length - 1].tag = t
          }, st.label ?? null)
          const data = await page.evaluate(() => window.__shot())
          const name = `f${String(idx).padStart(4, '0')}`
          writeFileSync(`${outDir}/${name}.png`, Buffer.from(data.slice('data:image/png;base64,'.length), 'base64'))
          meta.frames.push({name, sampleIndex: idx, step: st.label ?? null, tick: idx})
        }
        idx++
      }
      meta.steps.push({step: st.label ?? st.press ?? st.release ?? 'frames', frames: n})
      const last = await page.evaluate(() => {
        const f = globalThis.__cap.frames
        const l = f[f.length - 1]
        return l ? `${l.mode}/${l.move ?? '-'} v=${l.speed} yaw=${l.yaw}` : 'no samples'
      })
      console.log('step', JSON.stringify(st.label ?? st.press ?? st.release ?? 'frames'), 'ticks', idx, '|', last)
    }
  }

  const scenes = {
    idle: [
      {label: 'settle', frames: 60},
      {press: ['r'], label: 'summit', frames: 30},
      {label: 'zoom', wheel: -1400, frames: 1},
      {label: 'pitch', cam: {pitch: -420}, frames: 2},
      {label: 'watch', frames: 140},
    ],
    walk: [
      {label: 'settle', frames: 50},
      {press: ['r'], label: 'summit', frames: 30},
      {label: 'zoom', wheel: -1400, frames: 1},
      {label: 'pitch', cam: {pitch: -420}, frames: 2},
      {press: ['w'], label: 'push-to-walk', frames: 120},
    ],
    run: [
      {label: 'settle', frames: 50},
      {press: ['r'], label: 'summit', frames: 30},
      {label: 'zoom', wheel: -1400, frames: 1},
      {label: 'pitch', cam: {pitch: -420}, frames: 2},
      {press: ['w'], label: 'accelerate', frames: 180},
    ],
    sprint: [
      {label: 'settle', frames: 50},
      {press: ['r'], label: 'summit', frames: 30},
      {label: 'zoom', wheel: -1400, frames: 1},
      {label: 'pitch', cam: {pitch: -420}, frames: 2},
      {press: ['w', 'Shift'], label: 'sprint', frames: 180},
    ],
    turnrun: [
      {label: 'settle', frames: 50},
      {press: ['r'], label: 'summit', frames: 30},
      {label: 'zoom', wheel: -1400, frames: 1},
      {label: 'pitch', cam: {pitch: -420}, frames: 2},
      {press: ['w'], label: 'accelerate', frames: 120},
      {press: ['a'], label: 'turn-left-while-running', frames: 130},
      {release: ['a'], press: ['d'], label: 'turn-right-while-running', frames: 130},
    ],
    turnplace: [
      {label: 'settle', frames: 50},
      {press: ['r'], label: 'summit', frames: 30},
      {label: 'zoom', wheel: -1400, frames: 1},
      {label: 'pitch', cam: {pitch: -420}, frames: 2},
      {press: ['a'], label: 'turn-in-place-left', frames: 60},
      {release: ['a'], press: ['d'], label: 'turn-in-place-right', frames: 60},
    ],
    jump: [
      {label: 'settle', frames: 50},
      {press: ['r'], label: 'summit', frames: 30},
      {label: 'zoom', wheel: -1400, frames: 1},
      {label: 'pitch', cam: {pitch: -420}, frames: 2},
      {press: ['w'], label: 'run-up', frames: 70},
      {press: ['Space'], label: 'jump', frames: 70},
      {release: ['Space', 'w'], label: 'fall', frames: 60},
    ],
    swing: [
      {label: 'settle', frames: 30},
      {press: ['w'], label: 'run-up', frames: 60},
      {press: ['e'], label: 'swing-hold', frames: 170},
    ],
    glide: [
      {label: 'settle', frames: 30},
      {press: ['w', 'Space'], label: 'launch', frames: 30},
      {release: ['Space'], press: ['x'], label: 'glide', frames: 140},
    ],
    dive: [
      {label: 'settle', frames: 30},
      {press: ['Space'], label: 'hop', frames: 30},
      {press: ['q'], label: 'dive-hold', frames: 110},
    ],
    drop: [
      {label: 'settle', frames: 30},
      {label: 'walk-off-edge', frames: 120},
    ],
    perch: [
      {label: 'settle', frames: 80},
    ],
    skid: [
      {label: 'settle', frames: 50},
      {press: ['r'], label: 'summit', frames: 30},
      {label: 'zoom', wheel: -1400, frames: 1},
      {label: 'pitch', cam: {pitch: -420}, frames: 2},
      {press: ['w', 'Shift'], label: 'sprint', frames: 150},
      {release: ['w', 'Shift'], label: 'brake', frames: 70},
    ],
  }
  const script = scenes[scene]
  if (!script) throw Error('unknown scene ' + scene)

  try {
    await run(script)
  } finally {
    await releaseAll().catch(() => {})
  }
  meta.totalTicks = idx
  meta.pageErrors = errors
  const samples = await page.evaluate(() => globalThis.__cap.frames)
  writeFileSync(`${outDir}/frames.jsonl`, samples.map(s => JSON.stringify(s)).join('\n'))
  writeFileSync(`${outDir}/meta.json`, JSON.stringify(meta, null, 1))
  console.log('done:', outDir, 'ticks', idx, 'shots', meta.frames.length, 'errors', errors.length ? errors.slice(0, 4) : 'zero')
}

// Supervisor: three attempts per scene. A crash replays the whole scene —
// identical ticks and inputs, identical poses.
const reap = () => { try { execSync('pkill -f chrome-linux64/chrome || true') } catch {} }
let ok = false
for (let i = 1; i <= 3 && !ok; i++) {
  reap()
  await new Promise(r => setTimeout(r, 1500))
  try {
    console.log(`attempt ${i} for ${who || 'rook'}/${scene}`)
    await attempt()
    ok = true
  } catch (e) {
    console.log('attempt failed:', String(e.message).slice(0, 160))
  }
  try { if (browser) await browser.close() } catch {}
}
if (!ok) { console.log('scene failed after 3 attempts'); process.exit(1) }
process.exit(0)
