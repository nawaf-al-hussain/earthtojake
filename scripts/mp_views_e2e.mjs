// Views E2E: one browser client + one Node WS peer against the LOCAL crowd
// server (tools/crowd/server.mjs serving out/build). Verifies the fork's
// own way of seeing the others, restored and kept as settings:
//   - the page hears the peer and draws them (full character or light
//     figure — the headless renderer is slow, so waits are frame-gated);
//   - you are pushed out of them (stats.bumps) while solid is on, and not
//     while it is off — flipped LIVE from the Multiplayer panel;
//   - the flips are kept in the page's store;
//   - a full character's web is counted as the player's own (stats.webs)
//     once their person is ready — best effort here, the renderer below
//     draws a frame in seconds.
import { chromium } from 'playwright-core'
import { homedir } from 'node:os'
import { WebSocket } from 'ws'
import { encodeUp, blank, GROUND, SWING, AGES } from '../src/crowd/wire.js'
import { RADIUS } from '../src/crowd/solid.js'
const URL_ROOT = process.argv[2] || 'http://127.0.0.1:4189/'
const CHROME = process.env.CHROME || `${homedir()}/.cache/ms-playwright/chromium-1200/chrome-linux64/chrome`
const WELCOME = 16, FRAME = 18
const BOOT_MS = 300000, NEAR_MS = 90000, DRAW_MS = 420000
const sleep = ms => new Promise(done => setTimeout(done, ms))

const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a)
const base = new URL(URL_ROOT)
const wsUrl = `${base.protocol === 'https:' ? 'wss:' : 'ws:'}//${base.host}/crowd?city=manhattan`
// The peer's own view of where it stands, for the log.
const peerView = { target: null, yaw: 0, me: null, dist: -1 }

// --- Node peer: stands just inside the page's player's body, then swings ---
function peer() {
  return new Promise((done, fail) => {
    const ws = new WebSocket(wsUrl, { headers: { Origin: base.origin } })
    const state = { ws, id: 0, rate: 0, frames: 0, others: new Set(), target: null, yaw: 0, swings: false }
    let stale = 0, rejected = false
    ws.on('open', () => {
      let t = 0
      const st = blank()
      st.mode = GROUND; st.hand = 0
      const timer = setInterval(() => {
        if (ws.readyState !== 1) return
        t++
        const tg = state.target
        // A shade inside the body's radius (0.62), and in front of where
        // the player faces, so the camera that follows them sees us too.
        const yaw = state.yaw, fx = Math.sin(yaw), fz = Math.cos(yaw)
        const cx = tg ? tg.x + 0.4 * fx : 94, cy = tg ? tg.y : 460, cz = tg ? tg.z + 0.4 * fz : 294
        peerView.target = tg; peerView.yaw = yaw; peerView.me = { x: cx, y: cy, z: cz }
        peerView.dist = tg ? Math.hypot(cx - tg.x, cy - tg.y, cz - tg.z) : -1
        st.time = (t * 50) & 65535
        st.x = cx; st.y = cy; st.z = cz
        st.vx = 0; st.vy = 0; st.vz = 0
        st.yaw = yaw + Math.PI; st.outfit = 0; st.person = 0; st.dye = 2
        st.touchdown = Infinity; st.impact = 0; st.clearance = 0; st.move = 0
        if (state.swings) {
          st.mode = SWING; st.hand = 1
          st.ax = cx; st.ay = cy + 9; st.az = cz - 3
          st.tension = .4; st.age = ((t % 200) / AGES)
        } else {
          st.mode = GROUND; st.hand = 0; st.tension = 0
          st.age = (t % 60) / AGES
        }
        ws.send(Buffer.from(encodeUp(st)))
      }, 1000 / 20)
      state.timer = timer
    })
    ws.on('message', d => {
      const b = Buffer.from(d instanceof ArrayBuffer ? new Uint8Array(d) : d)
      if (!b.length) return
      if (b[0] === WELCOME) { state.id = b[1] | (b[2] << 8); state.rate = b[6]; done(state) }
      else if (b[0] === FRAME) {
        state.frames++
        const n = b[3]
        for (let i = 0, at = 5; i < n; i++) {
          const id = b[at] | (b[at + 1] << 8)
          state.others.add(id)
          const rd = o => { const v = b[o] | (b[o + 1] << 8) | (b[o + 2] << 16); return (v & 0x800000) ? v - 0x1000000 : v }
          const cand = { x: rd(at + 4) / 64, y: rd(at + 7) / 64, z: rd(at + 10) / 64 }
          state.yaw = b[at + 14] / 256 * 2 * Math.PI
          const tg0 = state.target
          const jump = tg0 ? Math.hypot(cand.x - tg0.x, cand.y - tg0.y, cand.z - tg0.z) : 0
          rejected = jump >= 60 || cand.y <= -60 || cand.y >= 1400
          // A page that spawns far from where we first guessed: five frames
          // of nothing but rejections say our guess is stale — take theirs.
          if (!tg0 || !rejected || (rejected && ++stale >= 5)) { state.target = cand; stale = 0 }
          at += 2 + 21
        }
      }
    })
    ws.on('error', fail)
  })
}

// --- Browser client: a small window, so the software renderer keeps pace --
const browser = await chromium.launch({ executablePath: CHROME, args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox'] })
const ctx = await browser.newContext({ viewport: { width: 400, height: 250 } })
await ctx.addInitScript(() => {
  Object.defineProperty(navigator, 'deviceMemory', { get: () => 8, configurable: true })
  Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => 8, configurable: true })
})
const page = await ctx.newPage()
const sock = { welcome: 0, others: new Set(), frames: 0, rate: 0, errs: [] }
page.on('websocket', ws => {
  if (!ws.url().includes('/crowd')) return
  ws.on('framereceived', d => {
    const pv = d.payload
    const b = typeof pv === 'string' ? Buffer.from(pv, 'base64') : Buffer.from(pv instanceof ArrayBuffer ? new Uint8Array(pv) : pv)
    if (!b.length) return
    if (b[0] === WELCOME) { sock.welcome = b[1] | (b[2] << 8); sock.rate = b[6] }
    else if (b[0] === FRAME) {
      sock.frames++
      const n = b[3]
      for (let i = 0, at = 5; i < n; i++) { sock.others.add(b[at] | (b[at + 1] << 8)); at += 2 + 21 }
    }
  })
})
page.on('console', m => { const t = m.text(); if (/crowd|error|overlay/i.test(t)) sock.errs.push(t.slice(0, 200)) })
page.on('pageerror', e => sock.errs.push('pageerror ' + String(e).slice(0, 200)))
await page.goto(URL_ROOT + '?crowdstats&crowdtier=3&crowdfull=1', { waitUntil: 'domcontentloaded', timeout: 60000 })
say('page loading… (crowdstats on, tier pinned 3, one full character, window 400x250)')
const p = await peer()
say(`peer joined (id=${p.id}, rate=${p.rate}), closing in on the player`)

const t0 = Date.now()
while (Date.now() - t0 < BOOT_MS && !sock.welcome) await sleep(2000)
say(`page: welcome id=${sock.welcome} rate=${sock.rate} errs=${sock.errs.length}`)
if (sock.errs.length) say('page console:', sock.errs.slice(0, 3).join(' || '))

// The crowd's own stats, sampled from the page: what the crowd itself
// sees (views), how close the closest body stands, and where the pushes go.
const sample = () => page.evaluate(() => {
  const s = globalThis.crowdStats
  return s ? { f: s.frames, others: s.others, full: s.full, figures: s.figures, webs: s.webs, bumps: s.bumps, near: s.near,
    solid: s.solidNow, ghost: s.ghostNow, lines: s.lines, tier: s.tier } : null
}).catch(() => null)

// Cross window: each side hears the other.
const t1 = Date.now()
while (Date.now() - t1 < NEAR_MS && !(sock.others.has(p.id) && p.others.size > 0)) await sleep(1000)
say(`cross: page sees [${[...sock.others].join(',')}] peer sees ${p.others.size}`)

// Wait for the crowd to draw at all (frames move), with the peer parked
// inside the player's body.
p.swings = false
let s = null, drawn = false
const t2 = Date.now()
while (Date.now() - t2 < DRAW_MS) {
  const now = await sample()
  if (now) {
    s = now
    if (now.f > 3 && now.others >= 1) { drawn = true; break }
  }
  await sleep(2000)
}
say('drawn sample:', JSON.stringify(s))

// Solid: watch the frames that follow, peer holding 0.4 m. Only frames
// the crowd itself drew with solid on count as evidence of pushing.
let bumpsMax = 0, watched = 0, nearMin = Infinity
const t3 = Date.now()
while (Date.now() - t3 < DRAW_MS && watched < 14) {
  const now = await sample()
  if (now && now.f > (s?.f ?? 0)) {
    watched++; s = now
    if (now.solid === true) bumpsMax = Math.max(bumpsMax, now.bumps)
    if (now.near >= 0) nearMin = Math.min(nearMin, now.near)
  }
  await sleep(1500)
}
say(`solid: frames watched=${watched} bumps max=${bumpsMax} nearest=${nearMin.toFixed(2)}m last=${JSON.stringify(s)}`)

// The panel: the two flips. The card repaints about once a second, so a
// flip is pressed until it says so.
const readCard = () => page.evaluate(() => {
  const card = document.querySelector('.crowd-card')
  if (!card) return null
  const pick = act => card.querySelector('[data-act="' + act + '"]')?.getAttribute('aria-pressed') ?? null
  return { open: !!card.closest('dialog[open]'), solid: pick('solid'), ghost: pick('ghost'),
    names: [...card.querySelectorAll('.others .name')].map(n => n.textContent) }
}).catch(() => null)
async function flip(act, want) {
  for (let i = 0; i < 10; i++) {
    const card = await readCard()
    if (!card?.open) return false
    if (card[act] === want) return true
    // The card repaints about once a second; press the button itself, in
    // the page, so no repaint between mouse and click can swallow it.
    await page.evaluate(a => document.querySelector('.crowd-card [data-act="' + a + '"]')?.click(), act).catch(() => {})
    await sleep(400)
  }
  return false
}
await page.click('button.ink-live').catch(e => say('pill click failed', String(e).slice(0, 80)))
await sleep(1200)
const panel = await readCard()
say('panel:', JSON.stringify(panel))
const solidOff = await flip('solid', 'false')
say(`solid flipped off: ${solidOff}`)
let kept = null
if (solidOff) {
  kept = await page.evaluate(() => localStorage.getItem('swing-mp-others')).catch(() => null)
  await page.evaluate(() => document.querySelector('.crowd-card [data-act="close"]')?.click()).catch(() => {})
  await sleep(1200)
}
// No more pushes, over the frames the crowd draws with solid off.
let quiet = 0, quietWatched = 0, quietBumps = 0
const t5 = Date.now()
while (Date.now() - t5 < DRAW_MS && quietWatched < 8) {
  const now = await sample()
  if (now && now.f > (s?.f ?? 0)) {
    quietWatched++
    if (now.solid === false) { if (now.bumps > 0) quietBumps += now.bumps; else quiet++ }
    s = now
  }
  await sleep(1500)
}
say(`solid off: frames watched=${quietWatched} clean=${quiet} bumps while off=${quietBumps} store=${kept}`)

// Solid back on, ghost on too (the room's way), and the store says both.
await page.click('button.ink-live').catch(() => {})
await sleep(1200)
const solidOn = await flip('solid', 'true')
const ghostOn = await flip('ghost', 'true')
const pressed = await page.evaluate(() => {
  const card = document.querySelector('.crowd-card')
  return card ? { solid: card.querySelector('[data-act="solid"]')?.getAttribute('aria-pressed'),
    ghost: card.querySelector('[data-act="ghost"]')?.getAttribute('aria-pressed'),
    store: localStorage.getItem('swing-mp-others') } : null
}).catch(() => null)
say(`flips back: solid on=${solidOn} ghost on=${ghostOn} ${JSON.stringify(pressed)}`)
await page.evaluate(() => document.querySelector('.crowd-card [data-act="close"]')?.click()).catch(() => {})
await sleep(1200)
// Pushes come back, and a full character (if the person is ready here)
// stays shown with ghost on.
let again = 0, backWatched = 0, fullSeen = 0, webSeen = 0, onFrames = 0
p.swings = true
const t6 = Date.now()
while (Date.now() - t6 < DRAW_MS && backWatched < 12) {
  const now = await sample()
  if (now && now.f > (s?.f ?? 0)) {
    backWatched++
    if (now.solid === true && now.ghost === true) { onFrames++; if (now.bumps > 0) again++ }
    if (now.full >= 1) { fullSeen++; if (now.webs >= 1) webSeen++ }
    s = now
  }
  await sleep(1500)
}
p.swings = false
say(`back on: frames=${backWatched} solid+ghost frames=${onFrames} bumps=${again} full=${fullSeen} webs=${webSeen} last=${JSON.stringify(s)}`)

await page.screenshot({ path: '/tmp/mp_views.png', timeout: 20000 }).catch(() => {})
await browser.close()
p.timer && clearInterval(p.timer)
p.ws.close()

const keptOk = kept !== null && (() => { try { return JSON.parse(kept).solid === false } catch { return false } })()
const checks = {
  cross: sock.others.has(p.id) && p.frames > 5 && sock.frames > 5,
  heard: !!s && s.others >= 1,
  drawnSomething: drawn,
  solidPushes: bumpsMax > 0 && nearMin <= RADIUS,
  panelFlips: !!panel && panel.open && panel.solid === 'true' && panel.ghost === 'false' && panel.names.length === 2,
  solidOffLive: solidOff && quietBumps === 0 && quiet > 0,
  keptOff: keptOk,
  backOn: solidOn && ghostOn && pressed?.solid === 'true' && pressed?.ghost === 'true' && again > 0 && onFrames > 0,
  keptBoth: pressed ? (() => { try { const v = JSON.parse(pressed.store); return v.solid === true && v.ghost === true } catch { return false } })() : false,
  noPageErrors: !sock.errs.some(e => /pageerror|uncaught/i.test(e)),
}
// Best effort under this renderer: the person's build takes many frames,
// and a headless software renderer draws one in seconds. On a real machine
// it is done in a blink; here it may not land inside the run at all.
const bestEffort = { fullCharacterSeen: fullSeen > 0, webAsThePlayers: webSeen > 0 }
say('checks:', JSON.stringify(checks))
say('best effort (renderer-bound):', JSON.stringify(bestEffort))
const pass = Object.values(checks).every(Boolean)
say(pass ? 'PASS — the others are solid, seen, and flipped live'
  : 'FAIL — see checks above')
if (pass && !bestEffort.fullCharacterSeen) say('NOTE — the full character never became ready in this renderer; verify its web on a real machine.')
process.exit(pass ? 0 : 1)
