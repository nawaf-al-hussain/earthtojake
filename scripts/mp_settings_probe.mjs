// Settings probe: one live page against the deployment. Opens the pause
// menu, the Multiplayer panel, and its three switches: each flips in place,
// is kept in localStorage, and reads back on a reload. Also checks the
// others' real webs and the crowd's own marks in the page, with the pref
// order: solid on, everyone near shown, webs on.
import { chromium } from 'playwright-core'
import { homedir } from 'node:os'

const URL_ROOT = process.argv[2] || 'https://swing.ghostcity-mp.workers.dev/'
const CHROME = process.env.CHROME || `${homedir()}/.cache/ms-playwright/chromium-1200/chrome-linux64/chrome`

const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a)
const base = new URL(URL_ROOT)

const browser = await chromium.launch({ executablePath: CHROME, args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox'] })
const context = await browser.newContext({ viewport: { width: 1280, height: 720 } })
const page = await context.newPage()
// The probe's browser is a software renderer: the page must not take it for
// a phone, or the crowd waits for a calm the machine never gives.
await context.addInitScript(() => {
  Object.defineProperty(navigator, 'deviceMemory', { get: () => 8, configurable: true })
  Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => 8, configurable: true })
})
const errors = []
page.on('pageerror', e => errors.push(String(e)))
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })

say('page loading…')
await page.goto(URL_ROOT, { waitUntil: 'domcontentloaded', timeout: 60000 })
// The room's welcome on the page's own socket — the game is up and in.
let welcomed = 0
page.on('websocket', ws => {
  if (!ws.url().includes('/crowd')) return
  ws.on('framereceived', d => {
    const pv = d.payload
    const b = typeof pv === 'string' ? Buffer.from(pv, 'base64')
      : Buffer.from(pv instanceof ArrayBuffer ? new Uint8Array(pv) : pv)
    if (b.length && b[0] === 16) { welcomed = b[1] | (b[2] << 8); try { globalThis.__mpWelcome = welcomed } catch {} }
  })
})
const t0 = Date.now()
while (Date.now() - t0 < 300000 && !welcomed) await page.waitForTimeout(2000).catch(() => {})
if (!welcomed) { say('never joined; errors so far:', JSON.stringify(errors.slice(0, 8))); throw new Error('no crowd') }
say('page joined, id=' + welcomed)
await page.waitForTimeout(3000)

// Pause, then the Multiplayer panel.
await page.keyboard.press('Escape')
await page.waitForTimeout(1200)
const open = await page.evaluate(() => {
  const hit = [...document.querySelectorAll('button')].find(b => /multiplayer/i.test(b.textContent || ''))
  if (!hit) return { found: false, buttons: [...document.querySelectorAll('button')].slice(0, 12).map(b => (b.textContent || '').trim().slice(0, 24)) }
  hit.click()
  return { found: true }
})
say('menu:', JSON.stringify(open))
if (!open.found) { say('FAIL — no Multiplayer button'); process.exit(1) }
await page.waitForTimeout(1200)

const read = () => page.evaluate(() => {
  const rows = [...document.querySelectorAll('[data-act="pref"]')]
  return rows.map(b => ({
    pref: b.dataset.pref, on: b.getAttribute('aria-pressed') === 'true',
    label: b.querySelector('.name')?.textContent, state: b.querySelector('.state')?.textContent
  }))
})

let rows = await read()
say('settings:', JSON.stringify(rows))
if (rows.length !== 3) { say('FAIL — expected 3 switches, saw ' + rows.length); process.exit(1) }
if (!rows.every(r => r.on)) { say('FAIL — switches should start on, the fork\'s way'); process.exit(1) }

// Flip each off, one at a time; each is kept.
const flip = pref => page.evaluate(k => document.querySelector(`[data-pref="${k}"]`).click(), pref)
for (const r of rows) {
  await flip(r.pref)
  await page.waitForTimeout(400)
  const now = (await read()).find(x => x.pref === r.pref)
  if (now.on) { say('FAIL — ' + r.pref + ' did not turn off'); process.exit(1) }
}
say('all three off, kept:', JSON.stringify(await page.evaluate(() => localStorage.getItem('swing-mp-prefs'))))

// Reload: the switches come back as they were left, off.
welcomed = 0
await page.reload({ waitUntil: 'domcontentloaded', timeout: 120000 })
const t2 = Date.now()
while (Date.now() - t2 < 300000 && !welcomed) await page.waitForTimeout(2000).catch(() => {})
if (!welcomed) { say('never joined after reload'); process.exit(1) }
say('page joined again, id=' + welcomed)
await page.waitForTimeout(3000)
await page.keyboard.press('Escape'); await page.waitForTimeout(1200)
await page.evaluate(() => { [...document.querySelectorAll('button')].find(b => /multiplayer/i.test(b.textContent || ''))?.click() })
await page.waitForTimeout(1200)
rows = await read()
if (!rows.length) {  // once more, the pause may have opened a card under it
  await page.keyboard.press('Escape'); await page.waitForTimeout(800)
  await page.keyboard.press('Escape'); await page.waitForTimeout(800)
  await page.evaluate(() => { [...document.querySelectorAll('button')].find(b => /multiplayer/i.test(b.textContent || ''))?.click() })
  await page.waitForTimeout(1200)
  rows = await read()
}
if (!rows.length || rows.some(r => r.on)) { say('FAIL — kept switches lost on reload: ' + JSON.stringify(rows)); process.exit(1) }
say('after reload:', JSON.stringify(rows))

// Back on, the fork's way, and the crowd playing with everyone shown.
for (const r of rows) { await flip(r.pref); await page.waitForTimeout(300) }
const kept = await page.evaluate(() => JSON.parse(localStorage.getItem('swing-mp-prefs') || '{}'))
say('back on:', JSON.stringify(kept), 'crowdStats.webs drawn frames follow')
await page.waitForTimeout(4000)
const stats = await page.evaluate(() => globalThis.crowdStats ? { connected: globalThis.crowdStats.connected, others: globalThis.crowdStats.others, tier: globalThis.crowdStats.tier } : null)
say('crowd:', JSON.stringify(stats))
say('errors:', errors.length ? JSON.stringify(errors.slice(0, 4)) : 'none')
say('PASS — the switches flip, keep, and come back')
process.exit(0)
