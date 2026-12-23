// Pose verification driver for the test build: boots out/test over the
// Worker's own handler, drives real keys, and bursts screenshots so the
// poses can be looked at without the capture build. Scenes:
//   perch — ?rehearse=perch holds the perched crouch at the spawn
//   wall  — walk off the summit into the shaft, then the crawl, the
//           scamper, the along-wall run and the held-button climb
// Usage: node scripts/verify_poses.mjs perch|wall [--size 760x520]
import { mkdirSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { readdirSync } from 'node:fs'
import { homedir } from 'node:os'

const scene=process.argv[2]||'perch'
const size=(process.argv.includes('--size')?process.argv[process.argv.indexOf('--size')+1]:'760x520').split('x').map(Number)
// The scene blocks answer only through the Worker's own handshake, so the
// build is served by the same handler the deployment uses.
const {serve}=await import('./serve.mjs')
const server=await serve('test',0)

const cache=process.env.HOME+'/.cache/ms-playwright'
const executablePath=readdirSync(cache).filter(n=>n.startsWith('chromium_headless_shell-'))
  .sort().reverse().map(n=>join(cache,n,'chrome-headless-shell-linux64/chrome-headless-shell'))
  .find(existsSync)
const {chromium}=await import('playwright-core')
const browser=await chromium.launch({executablePath,
  args:['--use-angle=swiftshader','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--enable-webgl']})

const dest='out/shots/verify-'+scene
mkdirSync(dest,{recursive:true})
const errors=[]
let shot=0

async function boot(){
  const page=await browser.newPage({viewport:{width:size[0],height:size[1]}})
  page.on('pageerror',e=>errors.push('PAGEERROR: '+e.message.slice(0,200)))
  page.on('console',m=>{if(m.type()==='error')errors.push('CONSOLE: '+m.text().slice(0,150))})
  const port=server.address().port
  await page.goto(`http://127.0.0.1:${port}/`+(scene==='perch'
      ?'?rehearse=perch&radio=0':'?radio=0&quality=low'),
    {waitUntil:'load',timeout:60000})
  await page.waitForSelector('canvas',{timeout:40000})
  await page.waitForFunction(()=>document.querySelector('.hud, .ink, #dawn.ready'),null,{timeout:90000}).catch(()=>{})
  await page.waitForTimeout(2500)
  return page
}

async function snap(page,tag){
  const name=String(shot++).padStart(2,'0')+'-'+tag+'.png'
  await page.screenshot({path:join(dest,name),timeout:60000})
  console.log('shot',name)
}

let page=await boot()
try {
  if(scene==='perch') {
    await page.mouse.move(380,260)
    await page.mouse.wheel(0,-380)
    await page.waitForTimeout(400)
    await page.mouse.down({button:'right'})
    await page.mouse.move(340,270,{steps:5})
    await page.mouse.up({button:'right'})
    await page.waitForTimeout(400)
    await snap(page,'arrive')
    await page.waitForTimeout(1200)
    await page.mouse.down({button:'right'})
    await page.mouse.move(280,280,{steps:5})
    await page.mouse.up({button:'right'})
    await page.waitForTimeout(500)
    await snap(page,'side1')
    await page.mouse.down({button:'right'})
    await page.mouse.move(460,250,{steps:6})
    await page.mouse.up({button:'right'})
    await page.waitForTimeout(500)
    await snap(page,'side2')
    await page.mouse.down({button:'right'})
    await page.mouse.move(380,300,{steps:5})
    await page.mouse.up({button:'right'})
    await page.waitForTimeout(500)
    await snap(page,'front')
  } else {
    // Walk off the summit edge with the stick forward: the body falls
    // against the shaft, the hands take it, and the crawl holds while W
    // keeps pressing. Frames through the whole descent tell the story.
    await page.keyboard.down('w')
    await page.waitForTimeout(2400)
    for(let i=0;i<10;i++){
      await snap(page,'crawl'+i)
      await page.waitForTimeout(150)
    }
    // A fresh sprint tap straight in: the scamper up the shaft.
    await page.keyboard.down('Shift')
    await page.waitForTimeout(90)
    await page.keyboard.up('Shift')
    for(let i=0;i<14;i++){
      await snap(page,'scamper'+i)
      await page.waitForTimeout(130)
    }
    await page.keyboard.up('w')
    // Along the face: reset and take the shaft again, sprint + lateral.
    await page.keyboard.press('r')
    await page.waitForTimeout(900)
    await page.keyboard.down('w')
    await page.waitForTimeout(2300)
    await page.keyboard.down('a')
    await page.keyboard.down('Shift')
    await page.waitForTimeout(90)
    await page.keyboard.up('Shift')
    for(let i=0;i<16;i++){
      await snap(page,'along'+i)
      await page.waitForTimeout(130)
    }
    await page.keyboard.up('w')
    await page.keyboard.up('a')
  }
} catch(e) {
  errors.push('DRIVER: '+String(e).slice(0,300))
}
console.log('errors:',errors.length?errors.join('\n'):'zero')
await browser.close().catch(()=>{})
server.close()
