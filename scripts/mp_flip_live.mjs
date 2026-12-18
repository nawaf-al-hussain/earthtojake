// Live flip-back check: with the peer standing inside the player's body,
// open the Multiplayer panel, flip solid off and on again, and watch the
// pushes stop and return. The clicks go through the page itself, and every
// open waits for the dialog to be up before it flips.
import { chromium } from 'playwright-core'
import { homedir } from 'node:os'
import { WebSocket } from 'ws'
import { encodeUp, blank, GROUND, AGES } from '../src/crowd/wire.js'
import { RADIUS } from '../src/crowd/solid.js'
const URL_ROOT = process.argv[2] || 'https://swing.ghostcity-mp.workers.dev/'
const CHROME = process.env.CHROME || `${homedir()}/.cache/ms-playwright/chromium-1200/chrome-linux64/chrome`
const WELCOME = 16, FRAME = 18
const sleep = ms => new Promise(done => setTimeout(done, ms))
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a)
const base = new URL(URL_ROOT)
const wsUrl = `${base.protocol === 'https:' ? 'wss:' : 'ws:'}//${base.host}/crowd?city=manhattan`

function peer() {
  return new Promise((done, fail) => {
    const ws = new WebSocket(wsUrl, { headers: { Origin: base.origin } })
    const state = { ws, id: 0, target: null, yaw: 0 }
    ws.on('open', () => {
      let t = 0
      const st = blank(); st.mode = GROUND; st.hand = 0
      const timer = setInterval(() => {
        if (ws.readyState !== 1) return
        t++
        const tg = state.target, yaw = state.yaw, fx = Math.sin(yaw), fz = Math.cos(yaw)
        st.time = (t * 50) & 65535
        st.x = tg ? tg.x + 0.4 * fx : st.x; st.y = tg ? tg.y : st.y; st.z = tg ? tg.z + 0.4 * fz : st.z
        st.vx = st.vy = st.vz = 0; st.yaw = yaw + Math.PI; st.outfit = 0; st.person = 0; st.dye = 2
        st.touchdown = Infinity; st.impact = 0; st.clearance = 0; st.move = 0; st.age = (t % 60) / AGES
        ws.send(Buffer.from(encodeUp(st)))
      }, 1000 / 20)
      state.timer = timer
    })
    ws.on('message', d => {
      const b = Buffer.from(d instanceof ArrayBuffer ? new Uint8Array(d) : d)
      if (!b.length) return
      if (b[0] === WELCOME) { state.id = b[1] | (b[2] << 8); done(state) }
      else if (b[0] === FRAME) {
        const n = b[3]
        for (let i = 0, at = 5; i < n; i++) {
          const id = b[at] | (b[at + 1] << 8)
          if (id === state.id) { at += 2 + 21; continue }
          const rd = o => { const v = b[o] | (b[o + 1] << 8) | (b[o + 2] << 16); return (v & 0x800000) ? v - 0x1000000 : v }
          const cand = { x: rd(at + 4) / 64, y: rd(at + 7) / 64, z: rd(at + 10) / 64 }
          state.yaw = b[at + 14] / 256 * 2 * Math.PI
          const jump = state.target ? Math.hypot(cand.x - state.target.x, cand.y - state.target.y, cand.z - state.target.z) : 0
          if (!state.target || jump < 60 || (cand.y > -60 && cand.y < 1400)) state.target = cand
          at += 2 + 21
        }
      }
    })
    ws.on('error', fail)
  })
}

const browser = await chromium.launch({ executablePath: CHROME, args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox'] })
const ctx = await browser.newContext({ viewport: { width: 400, height: 250 } })
await ctx.addInitScript(() => {
  Object.defineProperty(navigator, 'deviceMemory', { get: () => 8, configurable: true })
  Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => 8, configurable: true })
})
const page = await ctx.newPage()
page.on('pageerror', e => say('pageerror', String(e).slice(0, 160)))
// A fresh store: the defaults, the fork's way.
await ctx.addInitScript(() => localStorage.removeItem('swing-mp-others'))
await page.goto(URL_ROOT + '?crowdstats', { waitUntil: 'domcontentloaded', timeout: 60000 })
const p = await peer()
say('peer joined', p.id)
const t0 = Date.now()
while (Date.now() - t0 < 480000) {
  const up = await page.evaluate(() => globalThis.crowdStats ? globalThis.crowdStats.frames : 0).catch(() => 0)
  if (up >= 4) break
  await sleep(3000)
}
say('crowd drawing, frames up')
const sample = () => page.evaluate(() => {
  const s = globalThis.crowdStats
  return s ? { f: s.frames, bumps: s.bumps, near: s.near, solid: s.solidNow, store: localStorage.getItem('swing-mp-others') } : null
}).catch(() => null)

// Open the panel, pressing the pill until the dialog is truly up.
async function openPanel() {
  for (let i = 0; i < 8; i++) {
    const open = await page.evaluate(() => !!document.querySelector('dialog[open] .crowd-card')).catch(() => false)
    if (open) return true
    await page.click('button.ink-live', { timeout: 20000 }).catch(() => {})
    await sleep(6000)
  }
  return false
}
async function flip(act, want) {
  for (let i = 0; i < 6; i++) {
    const now = await page.evaluate(({ a, want }) => {
      const card = document.querySelector('dialog[open] .crowd-card')
      const b = card?.querySelector('[data-act="' + a + '"]')
      const why = { cards: document.querySelectorAll('.crowd-card').length,
        dialogs: document.querySelectorAll('dialog[open]').length,
        b: !!b, aria: b?.getAttribute('aria-pressed') ?? null }
      if (!b) return { miss: why }
      if (b.getAttribute('aria-pressed') === want) return want
      b.click()
      return { clicked: why }
    }, { a: act, want }).catch(e => 'evaluate threw: ' + String(e).slice(0, 120))
    say('flip try ' + i + ': ' + JSON.stringify(now))
    if (now === want) return true
    await sleep(3000)
  }
  return false
}
async function closePanel() {
  await page.evaluate(() => document.querySelector('dialog[open] .crowd-card [data-act="close"]')?.click()).catch(() => {})
  await sleep(2500)
}
// Watch frames with a condition, up to a while.
async function watch(what, ms = 240000, need = 3) {
  const t = Date.now()
  let good = 0, seen = 0
  const marks = []
  while (Date.now() - t < ms && good < need) {
    const now = await sample()
    if (now && marks.at(-1)?.f !== now.f) {
      marks.push(now); seen++
      if (what(now)) good++
    }
    await sleep(2500)
  }
  return { good, seen, marks }
}

// The panel opens with the solid flip ON (the fork's way by default).
const opened = await openPanel()
const flippedOff = opened && await flip('solid', 'false')
const keptOff = flippedOff && await page.evaluate(() => { try { return JSON.parse(localStorage.getItem('swing-mp-others')).solid === false } catch { return false } }).catch(() => false)
say(`panel open=${opened} solid off=${flippedOff} kept=${keptOff}`)
await closePanel()
const off = await watch(now => now.solid === false && now.bumps === 0)
say(`solid off: ${off.good}/${off.seen} frames clean, last ${JSON.stringify(off.marks.at(-1))}`)

// Back on, the same way.
const reopened = await openPanel()
const flippedOn = reopened && await flip('solid', 'true')
const keptOn = flippedOn && await page.evaluate(() => { try { return JSON.parse(localStorage.getItem('swing-mp-others')).solid === true } catch { return false } }).catch(() => false)
say(`panel reopen=${reopened} solid on=${flippedOn} kept=${keptOn}`)
await closePanel()
const on = await watch(now => now.solid === true && now.bumps > 0)
const last = on.marks.at(-1)
say(`solid on: ${on.good}/${on.seen} frames pushing, last ${JSON.stringify(last)}`)

await browser.close()
p.timer && clearInterval(p.timer)
p.ws.close()
const checks = {
  opened, flippedOff, keptOff, offClean: off.good >= 2 && off.marks.every(m => m.solid === false ? m.bumps === 0 : true),
  reopened, flippedOn, keptOn, pushingAgain: on.good >= 2 && last && last.near >= 0 && last.near <= RADIUS + .01,
}
say('checks:', JSON.stringify(checks))
const pass = Object.values(checks).every(Boolean)
say(pass ? 'PASS — the flip stops and restores the pushes live' : 'FAIL — see checks above')
process.exit(pass ? 0 : 1)
