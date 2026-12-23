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
let browser=await chromium.launch({executablePath,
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
  await page.goto(`http://127.0.0.1:${port}/`+(scene==='wall'||scene==='along'
      ?'?radio=0&quality=low'
      :'?rehearse='+scene+'&radio=0'),
    {waitUntil:'load',timeout:60000})
  await page.waitForSelector('canvas',{timeout:40000})
  await page.waitForFunction(()=>document.querySelector('.hud, .ink, #dawn.ready'),null,{timeout:90000}).catch(()=>{})
  await page.waitForTimeout(2500)
  // One pose snapshotter shared by the driver's measures and the page-side
  // run watcher.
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
      const face=Math.sin(rookRoot.rotation.y), cos=Math.cos(rookRoot.rotation.y)
      const a=qa.rookAction||{}
      return {mode:a.mode,move:a.move??null,runUp:!!a.runUp,ascent:!!a.ascent,
        lie:axis?+(axis[0]*face+axis[2]*cos).toFixed(3):null,
        up:axis?+axis[1].toFixed(3):null,
        hipY:hip?+hip[1].toFixed(1):null}
    }
  }).catch(()=>{})
  return page
}

async function snap(page,tag){
  const name=String(shot++).padStart(2,'0')+'-'+tag+'.png'
  await page.screenshot({path:join(dest,name),timeout:60000})
  console.log('shot',name)
}

// The test build hangs the bones off qa (player/index.js): measure the
// plant and the lie from the rig instead of eyeballing the render.
async function measure(page,tag){
  const m=await page.evaluate(()=>qa.snapPose?.()).catch(()=>null)
  if(m)console.log('measure',tag,JSON.stringify(m))
  return m
}

let page=await boot()
// Context loss makes the page reload itself (main.js does that for
// players), which destroys the driver's execution context. A burst of
// rapid screenshots can tip swiftshader over, so the wall walk takes
// fewer, longer-spaced frames, and a phase that dies reboots once.
async function alive(){
  return page.evaluate(()=>1).catch(()=>false)
}
async function phase(steps,tag){
  for(let attempt=0;attempt<2;attempt++){
    try {
      if(!await alive()) throw new Error('context gone before '+tag)
      for(const step of steps) await step()
      return
    } catch(e) {
      errors.push('RETRY['+tag+']: '+String(e).slice(0,160))
      await browser.close().catch(()=>{})
      browser=await chromium.launch({executablePath,
        args:['--use-angle=swiftshader','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--enable-webgl']})
      page=await boot()
    }
  }
}
try {
  if(scene==='perch'||scene==='scamper') {
    await page.mouse.move(380,260)
    await page.mouse.wheel(0,-380)
    await page.waitForTimeout(400)
    await page.mouse.down({button:'right'})
    await page.mouse.move(340,270,{steps:5})
    await page.mouse.up({button:'right'})
    await page.waitForTimeout(400)
    await measure(page,scene)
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
    await measure(page,'perch')
  } else {
    // Walk off the spawn edge and fall against the face below; the hands
    // take it and the crawl holds while W keeps pressing. The state is
    // polled from the motor (qa.rookAction), so the drive adapts instead
    // of counting seconds blind.
    const state=()=>page.evaluate(()=>({mode:qa.rookAction?.mode,
      runUp:!!qa.rookAction?.runUp,ascent:!!qa.rookAction?.ascent,
      anchor:!!qa.rookAction?.anchor,y:qa.rookRoot?.position.y})).catch(()=>null)
    const waitFor=async(test,label,ms)=>{
      const end=Date.now()+ms
      let last=null
      while(Date.now()<end){
        last=await state()
        if(last&&test(last))return last
        await page.waitForTimeout(120)
      }
      errors.push('WAIT['+label+']: '+JSON.stringify(last))
      return null
    }
    // Walk until the ground lets go, re-asking for the stride in case a
    // key slipped the page's input while it was still settling.
    const walkOff=async(key='w')=>{
      for(let i=0;i<9;i++){
        await page.keyboard.down(key)
        await page.waitForTimeout(750)
        const s=await state()
        if(s&&s.mode!=='ground')return true
        await page.keyboard.up(key)
        await page.waitForTimeout(120)
      }
      return false
    }
    // Turn the view onto the nearest tall face: the right-drag rate is
    // calibrated against the view yaw the page reports, then the walk
    // and the burst run at the face that aim picked.
    const aim=async()=>{
      const target=await page.evaluate(()=>qa.aimAtNearest?.(75)).catch(()=>null)
      if(!target)return null
      const read=()=>page.evaluate(()=>qa.viewYaw?.()).catch(()=>null)
      let cur=await read()
      let err=target.yaw-(((cur+Math.PI)%(2*Math.PI))-Math.PI)
      err=((err+Math.PI)%(2*Math.PI)+2*Math.PI)%(2*Math.PI)-Math.PI
      const drag=(px)=>{const q=Math.max(-500,Math.min(500,px))
        return page.mouse.move(380,300)
          .then(()=>page.mouse.down({button:'right'}))
          .then(()=>page.mouse.move(380+q,300,{steps:8}))
          .then(()=>page.mouse.up({button:'right'}))
          .then(()=>page.waitForTimeout(350))}
      for(let i=0;i<3&&Math.abs(err)>.12;i++){
        await drag(140)
        const now=await read()
        let moved=(((now-cur+Math.PI)%(2*Math.PI)+2*Math.PI)%(2*Math.PI)-Math.PI)
        cur=now
        err=((target.yaw-cur+Math.PI)%(2*Math.PI)+2*Math.PI)%(2*Math.PI)-Math.PI
        // The drag's yaw rate carries its own sign: scale the next drag
        // by what the last one actually moved.
        if(i<2&&Math.abs(err)>.12&&Math.abs(moved)>1e-4)
          await drag(clampPx(140*err/moved))
        else if(i<2&&Math.abs(err)>.12) await drag(140*Math.sign(err))
      }
      return target
    }
    await phase([
      // Back off the platform edge: the fall hugs the tier face under the
      // overhang, the drift and the heading both pointing into it. The
      // zip burst then meets that face square on at speed — the scramble
      // runs it up the face — and when the run runs out the hands take
      // the same face and the crawl holds.
      ()=>walkOff('s'),
      // Drop clear of the platform's own lip first, or the burst presses
      // into the face under it and the mantle takes the ledge back.
      ()=>page.waitForTimeout(2200),
      ()=>page.evaluate(()=>{qa.__armed=true;qa.__runSeen=0;qa.__cap=null}),
      ()=>page.keyboard.down('Space'),
      ()=>page.waitForTimeout(400),
      ()=>page.keyboard.up('Space'),
      async()=>{for(let i=0;i<90;i++){
          const c=await page.evaluate(()=>qa.__cap).catch(()=>null)
          if(c){console.log('measure scamper-run',JSON.stringify(c));return}
          await page.waitForTimeout(300)}
        console.log('measure scamper-run: none')},
      ...[0,1,2,3,4].map(i=>async()=>{await snap(page,'scamper'+i);await page.waitForTimeout(150)}),
      ()=>measure(page,'scamper-end'),
      ()=>waitFor(s=>(s.ascent&&!s.runUp)||s.mode==='wall','crawl-hold',12000),
      ...[0,1,2].map(i=>async()=>{await snap(page,'crawl'+i);await page.waitForTimeout(320)}),
      ()=>measure(page,'crawl'),
      ()=>page.keyboard.up('s'),
    ],'scamper')
    // Along the face: take the parapet as before, then the sprint tap
    // with a lateral ask runs along it instead of up it.
    if(scene==='along') await phase([
      ()=>page.keyboard.down('w'),
      ()=>waitFor(s=>s.mode==='wall','braced-catch',9000),
      ()=>page.keyboard.down('a'),
      ()=>page.keyboard.down('Shift'),
      ()=>page.waitForTimeout(90),
      ()=>page.keyboard.up('Shift'),
      ...[0,1,2,3,4,5].map(i=>async()=>{await snap(page,'along'+i);await page.waitForTimeout(170)}),
      ()=>measure(page,'along'),
      ()=>page.keyboard.up('w'),
      ()=>page.keyboard.up('a'),
    ],'along')
  }
} catch(e) {
  errors.push('DRIVER: '+String(e).slice(0,300))
}
console.log('errors:',errors.length?errors.join('\n'):'zero')
await browser.close().catch(()=>{})
server.close()
