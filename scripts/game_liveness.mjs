// Is the whole game loop dead, or only the spider's update?
const {readdirSync}=await import('node:fs')
const cache2=process.env.HOME+'/.cache/ms-playwright'
const found=readdirSync(cache2).find(d=>d.startsWith('chromium-'))
const {chromium}=await import('playwright-core')
const browser=await chromium.launch({executablePath:cache2+'/'+found+'/chrome-linux64/chrome',
  args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox',
    '--disable-dev-shm-usage','--single-process']})
const page=await browser.newPage({viewport:{width:560,height:420}})
page.on('pageerror',e=>console.log('PAGEERROR:',e.message.slice(0,300)))
page.on('console',m=>{if(m.type()==='error')console.log('CONSOLE:',m.text().slice(0,200))})
await page.goto('http://localhost:8124/?spiderprobe=1',{waitUntil:'load'})
await page.waitForFunction('window.__spider',null,{timeout:60000})
await page.waitForTimeout(2500)
const clock=()=>page.evaluate('document.querySelector(".ink-route time")?.textContent??null')
console.log('clock t0:',await clock())
await page.screenshot({path:'out/motion/game-a.png'})
await page.waitForTimeout(1200)
console.log('clock t1:',await clock())
await page.screenshot({path:'out/motion/game-b.png'})
console.log('info mid:',JSON.stringify(await page.evaluate('window.__spider.info()')))
// rAF alive? install a counter the page itself increments.
await page.evaluate(()=>{window.__raf=0
  const step=()=>{window.__raf++;requestAnimationFrame(step)};requestAnimationFrame(step)})
await page.waitForTimeout(1000)
console.log('raf count in 1s:',await page.evaluate('window.__raf'))
await browser.close()
const {execSync}=await import('node:child_process')
console.log(execSync(
  `python3 -c "from PIL import Image,ImageChops;a=Image.open('out/motion/game-a.png');b=Image.open('out/motion/game-b.png');d=ImageChops.difference(a,b);h=d.histogram();n=sum(h[256:512]);print('frame pixels changed:',n)"`,
  {encoding:'utf8'}))
