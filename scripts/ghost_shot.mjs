// A look at the ghost, the way a player meets it: a run finished, the card's
// own Race my ghost button taken, and the ghost on the run that follows — the
// chip by the clock, the figure in the city, a screenshot of both.
// node scripts/ghost_shot.mjs [steps]
import {existsSync,readdirSync,mkdirSync} from 'node:fs'
import {extname,join} from 'node:path'
import {createServer} from 'node:http'
import {fileURLToPath} from 'node:url'
import {chromium} from 'playwright-core'
import {version,rings,facing,start,fastest} from '../src/game/routes/course.js'
import {readReplay,zipReplay,packReplay,toBase64,createRecorder as recorder} from '../src/game/replay.js'

const STEPS=Number(process.argv[2])||300
const root=fileURLToPath(new URL('../out/capture',import.meta.url))
if(!existsSync(join(root,'index.html'))){
  console.error('Run npm run capture first')
  process.exit(1)
}
const shots=fileURLToPath(new URL('../out/shots/ghost',import.meta.url))
mkdirSync(shots,{recursive:true})
const cache=join(process.env.HOME||'','.cache/ms-playwright')
const executablePath=process.env.CHROME||(existsSync(cache)&&readdirSync(cache)
  .filter(n=>n.startsWith('chromium_headless_shell-')).sort().reverse()
  .map(n=>join(cache,n,'chrome-headless-shell-linux64/chrome-headless-shell')).find(existsSync))||undefined

// A ghost of a run on this course, as the recorder itself writes one: the
// body walks the rings in order, a web thrown now and then.
const time=60000, RATE=10
const splits=rings.map((_,i)=>Math.round(time*(i+1)/rings.length))
const stops=[start,...rings.map(([x,y,z])=>({x,y,z}))].map(p=>[p.x,p.y,p.z])
const total=stops.slice(1).reduce((a,p,i)=>a+Math.hypot(p[0]-stops[i][0],p[2]-stops[i][2]),0)
const rec=recorder()
const N=Math.round(time/100*RATE)
rec.begin(...stops[0],0,'air')
for(let i=1;i<N-1;i++){
  const t=i/(N-1), want=t*total
  let k=0, walked=0
  while(k<stops.length-1&&walked+Math.hypot(stops[k+1][0]-stops[k][0],stops[k+1][2]-stops[k][2])<want){
    walked+=Math.hypot(stops[k+1][0]-stops[k][0],stops[k+1][2]-stops[k][2]); k++
  }
  const [ax,ay,az]=stops[k], [bx,by,bz]=stops[k+1]??stops[k]
  const leg=Math.hypot(bx-ax,bz-az), f=leg?Math.min(1,(want-walked)/leg):0
  const x=ax+(bx-ax)*f, y=ay+(by-ay)*f+Math.sin(t*22)*3, z=az+(bz-az)*f
  const swing=Math.sin(t*40)>.4
  const yaw=Math.atan2(bx-ax,bz-az)
  const hand=swing?1:0
  rec.step(.1,x,y,z,yaw,swing?'swing':'air',hand,hand?[x+9,y+18,z-4]:[x,y,z])
}
const made=rec.end(...stops.at(-1),0,'air',0,[0,0,0],time,splits)
const text=await readReplay(await zipReplay(packReplay(made)).then(toBase64))
if(!text){ console.error('the seeded ghost did not pack'); process.exit(1) }

// The build's files as they are, the scene blocks with plain GETs, and
// nothing for the board — the game plays on without one, which is the point
// of a ghost kept on this device.
const home=fileURLToPath(new URL('../out/capture/',import.meta.url))
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css',
  '.woff2':'font/woff2','.woff':'font/woff','.mp3':'audio/mpeg','.ico':'image/x-icon','.png':'image/png',
  '.jpg':'image/jpeg','.webp':'image/webp','.webmanifest':'application/manifest+json'}
const files=await import('node:fs/promises')
const server=createServer(async(req,res)=>{
  try{
    const url=new URL(req.url,'http://127.0.0.1:4188')
    const name=url.pathname==='/'?'index.html':'.'+url.pathname
    const data=await files.readFile(join(home,name)).catch(()=>null)
    if(!data)return res.writeHead(404).end()
    res.writeHead(200,{'Content-Type':types[extname(name)]||'application/octet-stream'})
    res.end(data)
  }catch(error){ console.log('serve:',error.message); res.writeHead(400).end() }
})
server.listen(4188)
await new Promise(go=>server.on('listening',go))

const browser=await chromium.launch({executablePath,
  args:['--use-angle=swiftshader','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--enable-webgl']})
const context=await browser.newContext({viewport:{width:960,height:540}})
const page=await context.newPage()
const errors=[]
page.on('pageerror',e=>errors.push(e.stack||e.message))
page.on('console',m=>{if(m.type()==='error'&&!/Failed to load resource/.test(m.text()))errors.push(m.text())})
await page.addInitScript(([key,value])=>{ localStorage.setItem(key,value) },
  ['rook-ghost-'+version,JSON.stringify({time,data:text})])
page.setDefaultTimeout(180000)
await page.goto('http://127.0.0.1:4188/?proof&live',{waitUntil:'domcontentloaded'})
try{
  await page.waitForFunction(()=>window.study)
  await page.locator('.ink-controls').waitFor()
  await page.waitForFunction(()=>study.draw({steps:0,blind:true}).race==='ready')
}catch(error){
  console.log('page errors so far:',errors)
  throw error
}
const shot=async name=>{ await page.screenshot({path:join(shots,name+'.png')}); console.log('shot',name) }
const rest=seconds=>page.evaluate(n=>{study.draw({steps:n,blind:true})},Math.round(seconds*60))
const frames=async n=>{for(let i=0;i<n;i++)await page.evaluate(()=>new Promise(go=>requestAnimationFrame(go)))}
// Each ring is flown through its middle along its facing; the finish lands.
const gates=rings.map(([x,y,z,r,kind],i)=>({x,y:kind==='ring'||kind==='sphere'?y-1:kind==='finish'?y+.5:y+60,
  z,o:r+10,n:facing(i),land:kind==='finish'}))
const leg=(i,pace)=>Math.round((fastest[i]/100+pace)*60)
const fly=(from,to,pace)=>page.evaluate(({gates,from,to,ticks})=>{
  for(let i=from;i<=to;i++){
    const {x,y,z,o,n:[nx,nz],land}=gates[i],velocity=[nx*3,0,nz*3]
    if(i>from){
      const {x,y,z,n:[nx,nz]}=gates[i-1]
      for(let k=0;k<ticks[i]-2;k++)study.draw({steps:1,blind:true,warp:[x+nx*2,y,z+nz*2],velocity:[0,0,0]})
    }
    if(land){study.draw({steps:40,blind:true,warp:[x,y,z],velocity:[0,0,0]});continue}
    study.draw({steps:1,blind:true,warp:[x-nx*o,y,z-nz*o],velocity})
    study.draw({steps:1,blind:true,warp:[x+nx*2,y,z+nz*2],velocity})
  }
},{gates,from,to,ticks:rings.map((_,i)=>leg(i,pace))})
const leave=()=>page.evaluate(roof=>study.draw({steps:1,blind:true,warp:[roof.x+8,roof.y-5,roof.z+24],
  velocity:[1,0,3]}),{x:start.x,y:start.y,z:start.z})
const pace=1.9
// A run, whole, to the card.
await leave()
await frames(2)
await rest(leg(0,pace)/60)
await fly((await page.evaluate(()=>({mark:study.draw({steps:0,blind:true}).mark}))).mark,rings.length-1,pace)
await rest(1.5)
await page.locator('article.race .results').waitFor()
await page.waitForFunction(()=>document.querySelector('dialog').open)
await page.waitForTimeout(500)
const offer=await page.evaluate(()=>({hidden:document.querySelector('article.race .raceghost')?.hidden,
  label:document.querySelector('article.race .raceghost')?.textContent.trim()}))
console.log('the card offers:',JSON.stringify(offer))
await shot('card')
// Race it: the run goes back to its start, the ghost with it.
await page.locator('article.race .raceghost').click()
await page.waitForFunction(()=>!document.querySelector('dialog').open)
await page.waitForFunction(()=>study.draw({steps:0,blind:true}).race==='ready')
await leave()
await frames(2)
await rest(1.2)
await shot('ghost-start')
const chip=await page.evaluate(()=>{const c=document.querySelector('.ink-route .ghost')
  return {hidden:c?.hidden,text:c?.textContent}})
console.log('the chip while racing:',JSON.stringify(chip))
await rest(2)
await shot('ghost-racing')
await rest(STEPS/60)
await shot('ghost-later')
console.log('page errors:',errors.length?errors:'none')
await browser.close()
server.close()
process.exit(errors.length||!chip.text?1:0)
