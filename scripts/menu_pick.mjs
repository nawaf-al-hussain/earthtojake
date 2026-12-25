// Pick a person from the live Character panel: boot, open the pause
// card, enter the Account tile's Character panel, click the given
// person's row, close the card again and measure the figure drawing
// (frame pixels changed over 3 s, page errors, screenshots).
// Usage: node scripts/menu_pick.mjs <url> <person-id> [shot-prefix]
const { readdirSync } = await import('node:fs')
const cache2 = process.env.HOME + '/.cache/ms-playwright'
const found = readdirSync(cache2).find(d => d.startsWith('chromium-'))
const { chromium } = await import('playwright-core')
const url = process.argv[2]
const person = process.argv[3]
const shot = process.argv[4] || 'out/shots/pick-' + person
if (!url || !person) { console.log('usage: node scripts/menu_pick.mjs <url> <person-id> [shot-prefix]'); process.exit(1) }
const browser = await chromium.launch({ executablePath: cache2 + '/' + found + '/chrome-linux64/chrome',
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox',
    '--disable-dev-shm-usage', '--single-process'] })
const page = await browser.newPage({ viewport: { width: 720, height: 480 } })
let errors = []
page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message.slice(0, 200)))
page.on('console', m => { if (m.type() === 'error') errors.push('CONSOLE: ' + m.text().slice(0, 160)) })
await page.goto(url, { waitUntil: 'load', timeout: 60000 })
await page.waitForSelector('canvas', { timeout: 30000 })
await page.waitForFunction(`document.body.innerText.toLowerCase().includes('city') &&
  !document.body.innerText.includes('Building skyline')`, null, { timeout: 180000 }).catch(() => {})
await page.waitForTimeout(2000)
// Open the pause card, then the Character panel (the Account tile).
await page.keyboard.press('Escape')
await page.waitForTimeout(1200)
const acc = page.locator('[data-panel="entry"]')
console.log('account tile visible:', await acc.count() ? !(await acc.first().isHidden()) : 'missing')
if (await acc.count()) await acc.first().click().catch(e => console.log('panel click failed', e.message.slice(0, 80)))
await page.waitForTimeout(1500)
// The person's row must be on the page before it can be picked.
const row = page.locator(`[data-person="${person}"]`)
console.log(`${person} row count:`, await row.count())
if (await row.count()) {
  await row.first().click().catch(e => console.log('row click failed', e.message.slice(0, 80)))
  await page.waitForTimeout(1500)
}
// Close the whole menu so the world shows: the pick leaves the
// character panel up and the game paused behind it — Escape backs to
// the pause card, the next Escape resumes.
for (let i = 0; i < 3; i++) {
  const open = await page.evaluate(() =>
    document.body.innerText.includes('PAUSED') || document.body.innerText.includes('OUTFIT'))
  if (!open) break
  await page.keyboard.press('Escape')
  await page.waitForTimeout(1200)
}
await page.waitForTimeout(3000)
await page.screenshot({ path: shot + '.png' })
await page.waitForTimeout(3000)
await page.screenshot({ path: shot + '-b.png' })
const { execSync } = await import('node:child_process')
console.log(execSync(`python3 -c "
from PIL import Image, ImageChops
a = Image.open('${shot}.png').convert('RGB')
b = Image.open('${shot}-b.png').convert('RGB')
d = ImageChops.difference(a, b).convert('L')
changed = sum(1 for v in d.getdata() if v > 8)
print('frame pixels changed in 3s:', changed)"`, { encoding: 'utf8' }))
console.log('errors:', errors.length ? errors.slice(0, 4) : 'zero')
await browser.close()
