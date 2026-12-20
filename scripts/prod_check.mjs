// Production check: the machine must walk, run and swing on the clips.
const {readdirSync}=await import('node:fs')
const cache2=process.env.HOME+'/.cache/ms-playwright'
const found=readdirSync(cache2).find(d=>d.startsWith('chromium-'))
const {chromium}=await import('playwright-core')
const browser=await chromium.launch({executablePath:cache2+'/'+found+'/chrome-linux64/chrome',
  args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox',
    '--disable-dev-shm-usage','--single-process']})
const page=await browser.newPage({viewport:{width:560,height:420}})
await page.goto('https://swing.ghostcity-mp.workers.dev/?spiderprobe=1',{waitUntil:'load',timeout:90000})
await page.waitForFunction('window.__spider',null,{timeout:90000})
await page.waitForTimeout(5000)
await page.mouse.click(280,210)
await page.waitForTimeout(800)
const snap=async(t)=>console.log(t,JSON.stringify(await page.evaluate('window.__spider.info()')))
for(let i=0;i<3;i++){await page.waitForTimeout(400);await snap('idle'+i)}
await page.keyboard.down('KeyW')
for(let i=0;i<4;i++){await page.waitForTimeout(500);await snap('walk'+i)}
await page.keyboard.up('KeyW')
await browser.close()
