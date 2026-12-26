// Real-time still captures: boot ?who=<id>, settle, walk, swing — screenshots
// at each moment. Used for the bind-fix before/after on the imported packs.
import {readdirSync} from 'node:fs'
import {chromium} from 'playwright-core'
const [, , url, who, outPrefix] = process.argv
const cache = process.env.HOME + '/.cache/ms-playwright'
const exe = readdirSync(cache).filter(d => d.startsWith('chromium-')).sort().reverse()
  .map(d => { try { return readdirSync(`${cache}/${d}/chrome-linux64`).includes('chrome') ? `${cache}/${d}/chrome-linux64/chrome` : null } catch { return null } }).find(Boolean)
const browser = await chromium.launch({executablePath: exe, args: [
  '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
  '--no-sandbox', '--disable-dev-shm-usage', '--single-process', '--mute-audio']})
const page = await browser.newPage({viewport: {width: 640, height: 360}})
page.on('pageerror', e => console.log('[pageerror]', e.message.slice(0, 150)))
await page.goto(`${url}${url.includes('?')?'&':'?'}who=${who}&crowd=off&radio=0`, {waitUntil: 'load', timeout: 90000})
// wait out the city build
// The city banner is the boot-complete marker (the loading text flickers
// between phases and can vanish mid-build).
await page.waitForFunction(
  `document.body.innerText.includes('MANHATTAN') || document.body.innerText.includes('SUNSET')`,
  null, {timeout: 600000}).catch(() => {})
await page.waitForTimeout(10000)
await page.screenshot({path: `${outPrefix}-idle.png`})
await page.keyboard.down('w')
await page.waitForTimeout(3500)
await page.screenshot({path: `${outPrefix}-walk.png`})
// catch a web and swing
await page.keyboard.down('e')
await page.waitForTimeout(4500)
await page.screenshot({path: `${outPrefix}-swing.png`})
await page.keyboard.up('e'); await page.keyboard.up('w')
console.log('stills done:', outPrefix)
await browser.close()
