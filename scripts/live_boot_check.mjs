// Live boot check for the deployed Worker: canvas up, the city drawn,
// zero page errors, the HUD naming the city. Screenshot for the record.
const {readdirSync}=await import('node:fs')
const cache2=process.env.HOME+'/.cache/ms-playwright'
const found=readdirSync(cache2).find(d=>d.startsWith('chromium-'))
const {chromium}=await import('playwright-core')
const url=process.argv[2]||'https://swing.ghostcity-mp.workers.dev/'
const browser=await chromium.launch({executablePath:cache2+'/'+found+'/chrome-linux64/chrome',
  args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox',
    '--disable-dev-shm-usage','--single-process']})
const page=await browser.newPage({viewport:{width:720,height:480}})
let errors=[]
page.on('pageerror',e=>errors.push('PAGEERROR: '+e.message.slice(0,300)))
page.on('console',m=>{if(m.type()==='error')errors.push('CONSOLE: '+m.text().slice(0,200))})
await page.goto(url,{waitUntil:'load',timeout:60000})
await page.waitForSelector('canvas',{timeout:30000})
// Wait out the build: the loading line leaves, or 40 s at most.
await page.waitForFunction(`document.body.innerText.toLowerCase().includes('city') &&
  !document.body.innerText.includes('Building skyline')`,null,{timeout:40000}).catch(()=>{})
await page.waitForTimeout(6000)
const hud=await page.evaluate(()=>{
  const text=document.body.innerText.replace(/\s+/g,' ').slice(0,400)
  const c=document.querySelector('canvas')
  return {text, canvas: c?{w:c.width,h:c.height}:null}
})
console.log('HUD text:',hud.text.slice(0,200))
console.log('canvas:',JSON.stringify(hud.canvas))
await page.screenshot({path:'out/shots/live-boot.png'})
await page.waitForTimeout(3000)
await page.screenshot({path:'out/shots/live-boot-b.png'})
const {execSync:exec1}=await import('node:child_process')
console.log(exec1(
  `python3 -c "
from PIL import Image,ImageChops
a=Image.open('out/shots/live-boot.png').convert('RGB')
b=Image.open('out/shots/live-boot-b.png').convert('RGB')
d=ImageChops.difference(a,b).convert('L')
changed=sum(1 for v in d.getdata() if v>8)
print('frame pixels changed in 3s:',changed)"`,
  {encoding:'utf8'}))
await browser.close()
console.log('errors:',errors.length?errors.join('\n'):'zero')
const {execSync}=await import('node:child_process')
console.log(execSync(
  `python3 -c "
from PIL import Image
im=Image.open('out/shots/live-boot.png').convert('RGB')
px=list(im.getdata())
n=len(px)
light=sum(1 for r,g,b in px if r+g+b>90)
dark=sum(1 for r,g,b in px if r+g+b<450)
print('screenshot',im.size,'lit pixels:',round(100*light/n,1),'% non-black:',round(100*dark/n,1),'%')"`,
  {encoding:'utf8'}))
if(errors.length)process.exit(1)
