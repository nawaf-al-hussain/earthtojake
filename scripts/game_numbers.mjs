// Real-game probe, after pointer capture: idle numbers, then a real walk.
const {readdirSync}=await import('node:fs')
const cache2=process.env.HOME+'/.cache/ms-playwright'
const found=readdirSync(cache2).find(d=>d.startsWith('chromium-'))
const {chromium}=await import('playwright-core')
const browser=await chromium.launch({executablePath:cache2+'/'+found+'/chrome-linux64/chrome',
  args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox',
    '--disable-dev-shm-usage','--single-process']})
const page=await browser.newPage({viewport:{width:560,height:420}})
page.on('pageerror',e=>console.log('PAGEERROR:',e.message.slice(0,240)))
await page.goto('http://localhost:8124/?spiderprobe=1',{waitUntil:'load'})
await page.waitForFunction('window.__spider',null,{timeout:60000})
await page.waitForTimeout(3000)
await page.mouse.click(280,210) // capture the pointer: the game listens
await page.waitForTimeout(600)
const snap=async(tag)=>console.log(tag,JSON.stringify(await page.evaluate('window.__spider.info()')))
console.log('== idle ==')
for(let i=0;i<6;i++){await page.waitForTimeout(200);await snap('idle'+i)}
console.log('== walk ==')
await page.keyboard.down('KeyW')
for(let i=0;i<10;i++){await page.waitForTimeout(200);await snap('walk'+i)}
await page.keyboard.up('KeyW')
console.log('== stop ==')
for(let i=0;i<4;i++){await page.waitForTimeout(200);await snap('stop'+i)}
await browser.close()
