import { chromium } from 'playwright-core'
import { homedir } from 'node:os'
import { WebSocket } from 'ws'
import { encodeUp, blank, GROUND, AGES } from '../src/crowd/wire.js'
const CHROME = process.env.CHROME || `${homedir()}/.cache/ms-playwright/chromium-1200/chrome-linux64/chrome`
const browser = await chromium.launch({ executablePath: CHROME, args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox'] })
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } })
await ctx.addInitScript(() => { Object.defineProperty(navigator,'deviceMemory',{get:()=>8}); Object.defineProperty(navigator,'hardwareConcurrency',{get:()=>8}) })
const page = await ctx.newPage()
page.on('console', m => console.log('[console]', m.text().slice(0, 200)))
page.on('pageerror', e => console.log('[pageerror]', String(e).slice(0, 200)))
await page.goto('http://127.0.0.1:4173/', { waitUntil: 'domcontentloaded', timeout: 60000 })
const ws = new WebSocket('ws://127.0.0.1:4173/crowd?city=manhattan', { headers: { Origin: 'http://127.0.0.1:4173' } })
ws.on('open', () => { let t=0; const st=blank(); st.mode=GROUND; st.hand=0
  setInterval(() => { if (ws.readyState!==1) return; t++
    st.time=(t*50)&65535; st.x=40*64; st.y=120*64; st.z=40*64; st.vx=3; st.vz=2
    st.yaw=(t/20)%1; st.age=(t%60)/AGES; st.touchdown=Infinity; st.impact=0; st.clearance=0; st.move=0
    ws.send(Buffer.from(encodeUp(st)))
  }, 50) })
for (let i = 0; i < 90; i++) {
  await page.waitForTimeout(2000)
  const w = await page.evaluate(() => !!performance.getEntriesByType('mark')).catch(()=>false)
  const ready = await page.evaluate(() => document.querySelector('#mp-overlays')).catch(()=>null)
  if (ready) break
}
await page.waitForTimeout(6000)
const diag = await page.evaluate(() => {
  const host = document.querySelector('#mp-overlays')
  if (!host) return { host: false }
  const kids = [...host.children].map(el => ({
    tag: el.tagName, display: el.style.display,
    text: (el.textContent || '').slice(0, 30),
    pos: el.style.left + ',' + el.style.top,
  }))
  return [{ tag: 'HOST', debug: host.dataset.debug }].concat(kids)
})
console.log(JSON.stringify(diag, null, 1))
await page.screenshot({ path: '/tmp/mp_chip_diag.png' })
await browser.close(); ws.close(); process.exit(0)
