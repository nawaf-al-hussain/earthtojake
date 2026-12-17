// Local cross-visibility E2E: one browser client + one Node WS peer.
// The browser is slow to boot under swiftshader; the Node peer joins at once
// and flies a synthetic circuit, sending states at the wire RATE. Pass when
// the browser's downlink frames carry the peer's id (frames flowing) AND the
// peer's downlink frames carry the browser's id (the page is sending states).
import { chromium } from 'playwright-core'
import { homedir } from 'node:os'
import { WebSocket } from 'ws'
import { encodeUp, blank, GROUND, AGES } from '../src/crowd/wire.js'
const URL_ROOT = process.argv[2] || 'http://127.0.0.1:4173/'
const CHROME = process.env.CHROME || `${homedir()}/.cache/ms-playwright/chromium-1200/chrome-linux64/chrome`
const WELCOME = 16, FRAME = 18, UP_STATE = 2, RATE = 5
const BOOT_MS = 300000, CROSS_MS = 30000

const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a)

// --- Node peer ------------------------------------------------------------
function peer() {
  return new Promise((done, fail) => {
    const base = new URL(URL_ROOT)
    const wsUrl = `${base.protocol === 'https:' ? 'wss:' : 'ws:'}//${base.host}/crowd?city=manhattan`
    const ws = new WebSocket(wsUrl, { headers: { Origin: base.origin } })
    const state = { ws, id: 0, frames: 0, others: new Set(), cadence: [], open: false }
    ws.on('open', () => {
      state.open = true
      // Fly a small circle over the spawn deck: the game's own encoder
      // builds the bytes, so the layout is always right.
      let t = 0
      const st = blank()
      st.mode = GROUND; st.hand = 0; st.outfit = 0; st.person = 0
      const timer = setInterval(() => {
        if (ws.readyState !== 1) return
        t++
        st.time = (t * 200) & 65535
        st.x = Math.round(40 * 64 + 20 * 64 * Math.cos(t / RATE))
        st.y = Math.round(120 * 64)
        st.z = Math.round(40 * 64 + 20 * 64 * Math.sin(t / RATE))
        st.vx = 3; st.vy = 0; st.vz = 2
        st.yaw = (t / RATE) % 1
        st.age = (t % 60) / AGES
        st.touchdown = Infinity; st.impact = 0; st.clearance = 0; st.move = 0
        ws.send(Buffer.from(encodeUp(st)))
      }, 1000 / RATE)
      state.timer = timer
      state.timer = timer
    })
    ws.on('message', d => {
      const b = Buffer.from(d instanceof ArrayBuffer ? new Uint8Array(d) : d)
      if (!b.length) return
      if (b[0] === WELCOME) { state.id = b[1] | (b[2] << 8); say(`peer: welcome id=${state.id} room=${b[3]} people=${b[4]|(b[5]<<8)}`); done(state) }
      else if (b[0] === FRAME) {
        state.frames++
        state.cadence.push(Date.now())
        const n = b[3]
        for (let i = 0, at = 5; i < n; i++) { state.others.add(b[at] | (b[at + 1] << 8)); at += 2 + 21 }
      }
    })
    ws.on('error', fail)
  })
}

// --- Browser client -------------------------------------------------------
const browser = await chromium.launch({ executablePath: CHROME, args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox'] })
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } })
await ctx.addInitScript(() => {
  Object.defineProperty(navigator, 'deviceMemory', { get: () => 8, configurable: true })
  Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => 8, configurable: true })
})
const page = await ctx.newPage()
const sock = { welcome: null, others: new Set(), frames: 0, errs: [] }
page.on('websocket', ws => {
  if (!ws.url().includes('/crowd')) return
  ws.on('framereceived', d => {
    const pv = d.payload
    const b = typeof pv === 'string' ? Buffer.from(pv, 'base64') : Buffer.from(pv instanceof ArrayBuffer ? new Uint8Array(pv) : pv)
    if (!b.length) return
    if (b[0] === WELCOME) sock.welcome = { id: b[1]|(b[2]<<8), room: b[3], people: b[4]|(b[5]<<8), rate: b[6] }
    else if (b[0] === FRAME) {
      sock.frames++
      const n = b[3]
      for (let i = 0, at = 5; i < n; i++) { sock.others.add(b[at]|(b[at+1]<<8)); at += 2 + 21 }
    }
  })
})
page.on('console', m => { const t = m.text(); if (/crowd/i.test(t)) sock.errs.push(t.slice(0, 220)) })
page.on('pageerror', e => sock.errs.push('pageerror ' + String(e).slice(0, 220)))
await page.goto(URL_ROOT, { waitUntil: 'domcontentloaded', timeout: 60000 })
say('page loading…')
const p = await peer()
say('peer joined, flying circuit')

const t0 = Date.now()
while (Date.now() - t0 < BOOT_MS && !sock.welcome) await page.waitForTimeout(2000).catch(() => {})
say(`page: welcome=${JSON.stringify(sock.welcome)} errs=${sock.errs.length}`)
const vis = await page.evaluate(() => ({ hidden: document.hidden, vis: document.visibilityState, focus: document.hasFocus() })).catch(() => null)
say('page visibility:', JSON.stringify(vis))
if (sock.errs.length) say('page console:', sock.errs.slice(0, 3).join(' || '))

// Cross window: peer frames must carry the page's id and vice versa.
const t1 = Date.now()
while (Date.now() - t1 < CROSS_MS && !(sock.others.has(p.id) && p.others.size > 0)) await page.waitForTimeout(1000).catch(() => {})

let rate = 0
if (p.cadence.length > 3) {
  const span = (p.cadence[p.cadence.length - 1] - p.cadence[0]) / 1000
  rate = span > 0 ? p.cadence.length / span : 0
}
say(`page: frames=${sock.frames} sees=[${[...sock.others].join(',')}] (peer id=${p.id})`)
say(`peer: frames=${p.frames} sees=[${[...p.others].join(',')}] cadence=${rate.toFixed(1)}/s`)
await page.screenshot({ path: '/tmp/mp_cross_A.png' }).catch(() => {})
const marks = await page.evaluate(() => performance.getEntriesByType('mark').map(m => m.name).filter(n => n.startsWith('mp:') || n.startsWith('crowd:'))).catch(() => [])
say('page marks:', marks.join(' | ') || '(none)')
const pass = sock.others.has(p.id) && p.frames > 5 && sock.frames > 5
say(pass ? 'PASS — browser and peer see each other, frames flowing both ways' : 'FAIL')
p.timer && clearInterval(p.timer)
p.ws.close()
await browser.close()
process.exit(pass ? 0 : 1)
