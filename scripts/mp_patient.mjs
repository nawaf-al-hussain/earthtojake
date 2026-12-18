// Patient probe: does the other player's person ever become ready here?
// Watches the actors' own stats (characters.people, light) and the crowd's
// full/figures counters, frame by frame, with the peer parked nearby.
import { chromium } from 'playwright-core'
import { homedir } from 'node:os'
import { WebSocket } from 'ws'
import { encodeUp, blank, GROUND, AGES } from '../src/crowd/wire.js'
const URL_ROOT = process.argv[2] || 'http://127.0.0.1:4189/'
const CHROME = process.env.CHROME || `${homedir()}/.cache/ms-playwright/chromium-1200/chrome-linux64/chrome`
const WELCOME = 16, FRAME = 18
const sleep = ms => new Promise(done => setTimeout(done, ms))
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a)
const base = new URL(URL_ROOT)
const wsUrl = `${base.protocol === 'https:' ? 'wss:' : 'ws:'}//${base.host}/crowd?city=manhattan`

function peer() {
  return new Promise((done, fail) => {
    const ws = new WebSocket(wsUrl, { headers: { Origin: base.origin } })
    const state = { ws, id: 0, target: null }
    ws.on('open', () => {
      let t = 0
      const st = blank()
      st.mode = GROUND; st.hand = 0
      const timer = setInterval(() => {
        if (ws.readyState !== 1) return
        t++
        const tg = state.target
        st.time = (t * 50) & 65535
        st.x = tg ? tg.x + 3 : 94; st.y = tg ? tg.y : 460; st.z = tg ? tg.z : 294
        st.vx = st.vy = st.vz = 0; st.yaw = 0; st.outfit = 1; st.person = 1; st.dye = 2
        st.touchdown = Infinity; st.impact = 0; st.clearance = 0; st.move = 0
        st.age = (t % 60) / AGES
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
          const rd = o => { const v = b[o] | (b[o + 1] << 8) | (b[o + 2] << 16); return (v & 0x800000) ? v - 0x1000000 : v }
          const cand = { x: rd(at + 4) / 64, y: rd(at + 7) / 64, z: rd(at + 10) / 64 }
          const tg0 = state.target
          const jump = tg0 ? Math.hypot(cand.x - tg0.x, cand.y - tg0.y, cand.z - tg0.z) : 0
          if (!tg0 || (jump < 60 && cand.y > -60 && cand.y < 1400)) state.target = cand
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
page.on('console', m => { const t = m.text(); if (/crowd|error|person|cast/i.test(t)) say('console:', t.slice(0, 180)) })
page.on('pageerror', e => say('pageerror:', String(e).slice(0, 200)))
await page.goto(URL_ROOT + '?crowdstats&crowdtier=3&crowdfull=1', { waitUntil: 'domcontentloaded', timeout: 60000 })
const p = await peer()
say('peer joined', p.id)
const t0 = Date.now()
let last = 0
while (Date.now() - t0 < 540000) {
  const s = await page.evaluate(() => {
    const s = globalThis.crowdStats
    const c = s?.characters
    return s ? { f: s.frames, others: s.others, full: s.full, figures: s.figures, webs: s.webs, bumps: s.bumps,
      people: c?.people, held: c?.held, light: c?.light?.length, solid: s.solidNow } : null
  }).catch(() => null)
  if (s && s.f !== last) {
    last = s.f
    say(JSON.stringify(s))
    if (s.full >= 1 && s.webs >= 1) { say('FULL + WEB drawn — done'); break }
  }
  await sleep(2500)
}
await page.screenshot({ path: '/tmp/mp_patient.png', timeout: 20000 }).catch(() => {})
await browser.close()
p.timer && clearInterval(p.timer)
p.ws.close()
