// Drive the pause menu to the character panel and read the roster the
// user sees: Escape opens the card, then every row that opens the
// wardrobe is clicked until the people list is on the page.
const {readdirSync} = await import('node:fs')
const cache2 = process.env.HOME + '/.cache/ms-playwright'
const found = readdirSync(cache2).find(d => d.startsWith('chromium-'))
const {chromium} = await import('playwright-core')
const url = process.argv[2] || 'http://localhost:4179/?who=spider'
const browser = await chromium.launch({executablePath: cache2 + '/' + found + '/chrome-linux64/chrome',
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox',
    '--disable-dev-shm-usage', '--single-process']})
const page = await browser.newPage({viewport: {width: 720, height: 480}})
let errors = []
page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message.slice(0, 200)))
page.on('console', m => { if (m.type() === 'error') errors.push('CONSOLE: ' + m.text().slice(0, 160)) })
await page.goto(url, {waitUntil: 'load', timeout: 60000})
await page.waitForSelector('canvas', {timeout: 30000})
await page.waitForFunction(`document.body.innerText.toLowerCase().includes('city') &&
  !document.body.innerText.includes('Building skyline')`, null, {timeout: 240000}).catch(() => {})
await page.waitForTimeout(2000)
// Open the pause card.
await page.keyboard.press('Escape')
await page.waitForTimeout(1200)
let text = await page.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 700))
console.log('CARD 1:', text)
await page.screenshot({path: 'out/shots/menu-1.png'})
// The Account tile is the offered Character panel (overlay.js 'entry').
const acc = page.locator('[data-panel="entry"]')
console.log('account tile visible:', await acc.count() ? !(await acc.first().isHidden()) : 'missing')
if (await acc.count()) { await acc.first().click().catch(e=>console.log('click failed', e.message.slice(0,80))); await page.waitForTimeout(1500) }
text = await page.evaluate(() => document.body.innerText.replace(/\s+/g, ' '))
const people = await page.evaluate(() => [...document.querySelectorAll('[data-person]')].map(b => b.dataset.person))
console.log('people grid entries:', people.length)
console.log('Spider-Man row present:', people.includes('spider'))
console.log('first 6:', people.slice(0, 6), ' last 4:', people.slice(-4))
const label = await page.evaluate(() => { const b=[...document.querySelectorAll('[data-person="spider"]')][0]; return b ? b.textContent.trim().replace(/\s+/g,' ') : '(none)' })
console.log('spider row label:', label)
await page.screenshot({path: 'out/shots/menu-2.png'})
console.log('errors:', errors.length ? errors.slice(0, 3) : 'zero')
await browser.close()
