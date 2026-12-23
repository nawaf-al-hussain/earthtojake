// Pose verification driver for the test build: boots out/test over the
// Worker's own handler, drives real keys, and bursts screenshots so the
// poses can be looked at without the capture build. Scenes:
//   perch — ?rehearse=perch holds the perched crouch at the spawn
// Usage: node scripts/verify_poses.mjs perch [--size 760x520]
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

const page=await browser.newPage({viewport:{width:size[0],height:size[1]}})
page.on('pageerror',e=>errors.push('PAGEERROR: '+e.message.slice(0,200)))
page.on('console',m=>{if(m.type()==='error')errors.push('CONSOLE: '+m.text().slice(0,150))})
const port=server.address().port
await page.goto(`http://127.0.0.1:${port}/?rehearse=`+scene+'&radio=0',
  {waitUntil:'load',timeout:60000})
await page.waitForSelector('canvas',{timeout:40000})
await page.waitForFunction(()=>document.querySelector('.hud, .ink, #dawn.ready'),null,{timeout:90000}).catch(()=>{})
await page.waitForTimeout(2500)
// The test build hangs the bones off qa (player/index.js): measure the
// plant and the crouch from the rig instead of eyeballing the render.
await page.evaluate(()=>{
  qa.snapPose=()=>{
    const {rookRoot,rookBones}=qa
    if(!rookRoot)return null
    const V=rookRoot.position.constructor
    const wp=new V()
    const get=name=>{
      const b=rookBones.find(b=>b.name===name)
      if(!b)return null
      b.getWorldPosition(wp)
      return [wp.x,wp.y,wp.z]
    }
    const hip=get('hip'),head=get('head')
    const axis=hip&&head?[head[0]-hip[0],head[1]-hip[1],head[2]-hip[2]]:null
    const a=qa.rookAction||{}
    return {mode:a.mode,move:a.move??null,
      up:axis?+axis[1].toFixed(3):null,
      hipY:hip?+hip[1].toFixed(1):null}
  }
}).catch(()=>{})

async function snap(tag){
  const name=String(shot++).padStart(2,'0')+'-'+tag+'.png'
  await page.screenshot({path:join(dest,name),timeout:60000})
  console.log('shot',name)
}
async function measure(tag){
  const m=await page.evaluate(()=>qa.snapPose?.()).catch(()=>null)
  if(m)console.log('measure',tag,JSON.stringify(m))
  return m
}

try {
  await page.mouse.move(380,260)
  await page.mouse.wheel(0,-380)
  await page.waitForTimeout(400)
  await page.mouse.down({button:'right'})
  await page.mouse.move(340,270,{steps:5})
  await page.mouse.up({button:'right'})
  await page.waitForTimeout(400)
  await measure(scene)
  await snap('arrive')
  await page.waitForTimeout(1200)
  await page.mouse.down({button:'right'})
  await page.mouse.move(280,280,{steps:5})
  await page.mouse.up({button:'right'})
  await page.waitForTimeout(500)
  await snap('side1')
  await page.mouse.down({button:'right'})
  await page.mouse.move(460,250,{steps:6})
  await page.mouse.up({button:'right'})
  await page.waitForTimeout(500)
  await snap('side2')
  await page.mouse.down({button:'right'})
  await page.mouse.move(380,300,{steps:5})
  await page.mouse.up({button:'right'})
  await page.waitForTimeout(500)
  await snap('front')
  await measure('perch')
} catch(e) {
  errors.push('DRIVER: '+String(e).slice(0,300))
}
console.log('errors:',errors.length?errors.join('\n'):'zero')
await browser.close().catch(()=>{})
server.close()
