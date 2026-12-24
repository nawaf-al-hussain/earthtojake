// One-off: the trick gate's pause-card row — present, cycles Toggle to
// Hold, and the choice is kept across a reload.
import { chromium } from 'playwright-core'
import { readdirSync, existsSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { homedir } from 'node:os'
import { serve } from './serve.mjs'

const server = await serve('test', 0)
const cache = process.env.HOME + '/.cache/ms-playwright'
const executablePath = readdirSync(cache).filter(n => n.startsWith('chromium_headless_shell-'))
  .sort().reverse().map(n => join(cache, n, 'chrome-headless-shell-linux64/chrome-headless-shell'))
  .find(existsSync)
const browser = await chromium.launch({ executablePath,
  args: ['--use-angle=swiftshader', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader', '--enable-webgl'] })
try {
  const page = await browser.newPage({ viewport: { width: 760, height: 520 }, serviceWorkers: 'block' })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.goto(`http://127.0.0.1:${server.address().port}/?radio=0`, { waitUntil: 'load', timeout: 60000 })
  await page.waitForSelector('canvas', { timeout: 40000 })
  await page.waitForFunction(() => document.querySelector('.hud, .ink, #dawn.ready'), null, { timeout: 90000 }).catch(() => {})
  await page.keyboard.press('Escape')
  await page.waitForTimeout(800)
  const row = page.locator('.settings [data-do="toggleTricks"]')
  await row.waitFor({ timeout: 15000 })
  const first = await row.textContent()
  await row.click()
  await page.waitForTimeout(400)
  const second = await row.textContent()
  const kept = await page.evaluate(() => localStorage.getItem('swing-tricks'))
  await page.reload({ waitUntil: 'load', timeout: 60000 })
  await page.waitForSelector('canvas', { timeout: 40000 })
  await page.waitForFunction(() => document.querySelector('.hud, .ink, #dawn.ready'), null, { timeout: 90000 }).catch(() => {})
  await page.keyboard.press('Escape')
  await page.waitForTimeout(800)
  const again = await page.locator('.settings [data-do="toggleTricks"]').textContent()
  console.log(JSON.stringify({ first: first.trim(), afterClick: second.trim(), kept, afterReload: again.trim(),
    errors: errors.length }))
  await page.screenshot({ path: 'out/shots/trick-gate-card.png' })
} finally { await browser.close(); await new Promise(r => server.close(r)) }
