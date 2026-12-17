// Grafts E2E: one browser client + one Node WS peer against a crowd server.
// Verifies: cross-visibility both ways, wire RATE=20, frame cadence, room
// chat relay both directions, and the page's overlays (locator chips, link
// chip, emote bar, chat bubble).
import { chromium } from 'playwright-core'
import { homedir } from 'node:os'
import { WebSocket } from 'ws'
import { encodeUp, encodeChatUp, blank, GROUND, AGES } from '../src/crowd/wire.js'
const URL_ROOT = process.argv[2] || 'http://127.0.0.1:4173/'
const CHROME = process.env.CHROME || `${homedir()}/.cache/ms-playwright/chromium-1200/chrome-linux64/chrome`
const WELCOME = 16, FRAME = 18, CHATS = 21
const BOOT_MS = 300000, CROSS_MS = 45000, UI_MS = 90000

const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a)
const base = new URL(URL_ROOT)
const wsUrl = `${base.protocol === 'https:' ? 'wss:' : 'ws:'}//${base.host}/crowd?city=manhattan`

// --- Node peer: orbits the page's player, sending states at the wire RATE --
function peer() {
  return new Promise((done, fail) => {
    const ws = new WebSocket(wsUrl, { headers: { Origin: base.origin } })
    const state = { ws, id: 0, rate: 0, frames: 0, others: new Set(), chatsIn: [], cadence: [], target: null }
    ws.on('open', () => {
      let t = 0
      const st = blank()
      st.mode = GROUND; st.hand = 0
      const timer = setInterval(() => {
        if (ws.readyState !== 1) return
        t++
        // Orbit the page's player at ~15 m once their state is heard.
        const tg = state.target
        const cx = tg ? tg.x : 40, cy = tg ? tg.y + 12 : 120, cz = tg ? tg.z : 40
        st.time = (t * 50) & 65535
        // The state object holds metres; encodeUp scales to the wire's 1/64 m.
        st.x = cx + 15 * Math.cos(t / 20)
        st.y = cy
        st.z = cz + 15 * Math.sin(t / 20)
        st.vx = 3; st.vz = 2
        st.yaw = (t / 20) % 1
        st.age = (t % 60) / AGES
        st.touchdown = Infinity; st.impact = 0; st.clearance = 0; st.move = 0
        ws.send(Buffer.from(encodeUp(st)))
      }, 1000 / 20)
      state.timer = timer
    })
    const rd = o => { let v = 0; v = b[o] | (b[o + 1] << 8) | (b[o + 2] << 16); return v }
    let b = null
    ws.on('message', d => {
      b = Buffer.from(d instanceof ArrayBuffer ? new Uint8Array(d) : d)
      if (!b.length) return
      if (b[0] === WELCOME) { state.id = b[1] | (b[2] << 8); state.rate = b[6]; done(state) }
      else if (b[0] === FRAME) {
        if (state.frames < 3) say('peer frame hex:', b.subarray(0, 40).toString('hex'), 'count=' + b[3])
        state.frames++
        state.cadence.push(Date.now())
        const n = b[3]
        for (let i = 0, at = 5; i < n; i++) {
          const id = b[at] | (b[at + 1] << 8)
          state.others.add(id)
          // The page's state rides every frame: entry [u16 id][21-byte state],
          // state = u16 time, i24 x,y,z (1/64 m) at +2/+5/+8 of the state.
          const rd = o => { const v = b[o] | (b[o + 1] << 8) | (b[o + 2] << 16); return (v & 0x800000) ? v - 0x1000000 : v }
          const cand = { x: rd(at + 4) / 64, y: rd(at + 7) / 64, z: rd(at + 10) / 64 }
          // Keep the last sane target: the room's frames may carry states the
          // box clamped, and a teleporting orbit never stays near anyone.
          const tg0 = state.target
          const jump = tg0 ? Math.hypot(cand.x - tg0.x, cand.y - tg0.y, cand.z - tg0.z) : 0
          if (!tg0 || (jump < 200 && cand.y > -60 && cand.y < 1400)) state.target = cand
          at += 2 + 21
        }
      } else if (b[0] === CHATS) {
        const n = b[1]
        for (let i = 0, at = 2; i < n; i++) {
          const id = b[at] | (b[at + 1] << 8), len = b[at + 2]
          state.chatsIn.push([id, b.subarray(at + 3, at + 3 + len).toString('ascii')])
          at += 3 + len
        }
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
const sock = { welcome: 0, others: new Set(), frames: 0, rate: 0, chatsIn: [], errs: [], cadence: [] }
page.on('websocket', ws => {
  if (!ws.url().includes('/crowd')) return
  ws.on('framereceived', d => {
    const pv = d.payload
    const b = typeof pv === 'string' ? Buffer.from(pv, 'base64') : Buffer.from(pv instanceof ArrayBuffer ? new Uint8Array(pv) : pv)
    if (!b.length) return
    if (b[0] === WELCOME) { sock.welcome = b[1] | (b[2] << 8); sock.rate = b[6] }
    else if (b[0] === FRAME) {
      sock.frames++
      sock.cadence.push(Date.now())
      const n = b[3]
      for (let i = 0, at = 5; i < n; i++) { sock.others.add(b[at] | (b[at + 1] << 8)); at += 2 + 21 }
    } else if (b[0] === CHATS) {
      const n = b[1]
      for (let i = 0, at = 2; i < n; i++) {
        const id = b[at] | (b[at + 1] << 8), len = b[at + 2]
        sock.chatsIn.push([id, b.subarray(at + 3, at + 3 + len).toString('ascii')])
        at += 3 + len
      }
    }
  })
})
page.on('console', m => { const t = m.text(); if (/crowd|error|overlay/i.test(t)) sock.errs.push(t.slice(0, 200)) })
page.on('pageerror', e => sock.errs.push('pageerror ' + String(e).slice(0, 200)))
await page.goto(URL_ROOT, { waitUntil: 'domcontentloaded', timeout: 60000 })
say('page loading…')
const p = await peer()
say(`peer joined (id=${p.id}, rate=${p.rate}), orbiting the player`)

const t0 = Date.now()
while (Date.now() - t0 < BOOT_MS && !sock.welcome) await page.waitForTimeout(2000).catch(() => {})
say(`page: welcome id=${sock.welcome} rate=${sock.rate} errs=${sock.errs.length}`)
if (sock.errs.length) say('page console:', sock.errs.slice(0, 3).join(' || '))

// Cross window: each side must see the other's id in downlink frames.
const t1 = Date.now()
while (Date.now() - t1 < CROSS_MS && !(sock.others.has(p.id) && p.others.size > 0)) await page.waitForTimeout(1000).catch(() => {})

// The peer says something; the page pops a bubble. Then the page emotes;
// the peer hears it through the room.
p.ws.send(Buffer.from(encodeChatUp('hello from the peer!')))
await page.waitForTimeout(1500).catch(() => {})
await page.keyboard.press('Digit1').catch(() => {})   // HI!
await page.waitForTimeout(1500).catch(() => {})

// UI: poll the whole window, keep the best seen (the overlays begin when
// the crowd's draw starts, and the peer must first be heard nearby).
let ui = null
const t2 = Date.now()
while (Date.now() - t2 < UI_MS) {
  const now = await page.evaluate(() => {
    const host = document.querySelector('#mp-overlays')
    if (!host) return null
    const text = host.textContent
    return {
      dbg: host.dataset.debug || '',
      chips: [...host.children].filter(el => el.style.display !== 'none' && /m\s*$/.test(el.textContent || '')).length,
      hasPing: /\d+\s*ms/.test(text),
      hasBubble: /hello from the peer/.test(text),
      hasEmoteBar: [...host.children].some(el => /1 HI!/.test(el.textContent || '')),
    }
  }).catch(() => null)
  if (now) {
    ui = ui || { chips: 0, hasPing: false, hasBubble: false, hasEmoteBar: false, dbg: '' }
    if (now.dbg) ui.dbg = now.dbg
    ui.chips = Math.max(ui.chips, now.chips)
    ui.hasPing = ui.hasPing || now.hasPing
    ui.hasBubble = ui.hasBubble || now.hasBubble
    ui.hasEmoteBar = ui.hasEmoteBar || now.hasEmoteBar
    if (ui.hasPing && ui.hasBubble && ui.chips > 0) break
  }
  await page.waitForTimeout(1000).catch(() => {})
}
say('page ui:', JSON.stringify(ui))

let peerRate = 0
const recent = sock.cadence.slice(-240)
if (recent.length > 3) {
  const span = (recent[recent.length - 1] - recent[0]) / 1000
  peerRate = span > 0 ? recent.length / span : 0
}
say(`page: frames=${sock.frames} sees=[${[...sock.others].join(',')}] peerChats=${JSON.stringify(sock.chatsIn)}`)
say(`peer: frames=${p.frames} sees=[${[...p.others].join(',')}] pageCadence=${peerRate.toFixed(1)}/s peerChats=${JSON.stringify(p.chatsIn)}`)
await page.screenshot({ path: '/tmp/mp_grafts_A.png', timeout: 20000 }).catch(e => say('screenshot skipped'))
await browser.close()

const checks = {
  cross: sock.others.has(p.id) && p.frames > 5 && sock.frames > 5,
  rate20: sock.rate === 20 && p.rate === 20,
  cadence: peerRate > 12,
  chatDown: sock.chatsIn.some(([, t]) => /hello from the peer/.test(t)),
  chatUp: p.chatsIn.some(([, t]) => t === 'HI!'),
  uiOverlays: !!ui && ui.hasPing && ui.hasEmoteBar && ui.hasBubble,
  locatorChip: !!ui && ui.chips > 0,
}
say('checks:', JSON.stringify(checks))
const pass = Object.values(checks).every(Boolean)
say(pass ? 'PASS — all grafts verified live' : 'FAIL — see checks above')
p.timer && clearInterval(p.timer)
p.ws.close()
process.exit(pass ? 0 : 1)
