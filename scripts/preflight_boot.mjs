// Patient local preflight boot: waits up to 150 s for the city to finish
// building (swiftshader is slow on a cold cache), then screenshots and
// counts the frame pixels changed over 3 s. Zero page errors required.
const {readdirSync} = await import('node:fs')
const cache2 = process.env.HOME + '/.cache/ms-playwright'
const found = readdirSync(cache2).find(d => d.startsWith('chromium-'))
const {chromium} = await import('playwright-core')
const url = process.argv[2]
const browser = await chromium.launch({executablePath: cache2 + '/' + found + '/chrome-linux64/chrome',
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox',
    '--disable-dev-shm-usage', '--single-process']})
const page = await browser.newPage({viewport: {width: 720, height: 480}})
let errors = []
page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message.slice(0, 300)))
page.on('console', m => { if (m.type() === 'error') errors.push('CONSOLE: ' + m.text().slice(0, 200)) })
await page.goto(url, {waitUntil: 'load', timeout: 60000})
await page.waitForSelector('canvas', {timeout: 30000})
await page.waitForFunction(`document.body.innerText.toLowerCase().includes('city') &&
  !document.body.innerText.includes('Building skyline')`, null, {timeout: 180000}).catch(() => {})
await page.waitForTimeout(5000)
const hud = await page.evaluate(() => {
  const text = document.body.innerText.replace(/\s+/g, ' ').slice(0, 400)
  const c = document.querySelector('canvas')
  return {text, canvas: c ? {w: c.width, h: c.height} : null}
})
console.log('HUD text:', hud.text.slice(0, 160))
await page.screenshot({path: process.argv[3] || 'out/shots/preflight.png'})
await page.waitForTimeout(3000)
await page.screenshot({path: (process.argv[3] || 'out/shots/preflight.png').replace('.png', '-b.png')})
const {execSync} = await import('node:child_process')
const a = (process.argv[3] || 'out/shots/preflight.png')
console.log(execSync(`python3 -c "
from PIL import Image, ImageChops
a = Image.open('${a}').convert('RGB')
b = Image.open('${a.replace('.png', '-b.png')}').convert('RGB')
d = ImageChops.difference(a, b).convert('L')
changed = sum(1 for v in d.getdata() if v > 8)
print('frame pixels changed in 3s:', changed)"`, {encoding: 'utf8'}))
console.log('errors:', errors.length ? errors.slice(0, 4) : 'zero')
await browser.close()
