// Record flights for the crowd's stand-ins and poses: a simple pilot flies
// the capture build round the city's race checkpoints, as a player
// swinging about the city would, and every tick's movement state and rig
// joints are written to result/track.json (study.draw with `sample`).
//
//   node tools/crowd/record.mjs [--map manhattan|sunset] [--seconds 150] [--seed 1] [--gait]
//
// Run after npm run capture. The seed changes the pilot's habits: where on
// the loop it starts, how late it lets go, how often it dives, how it wavers.
import {existsSync,mkdirSync,readdirSync,writeFileSync} from 'node:fs'
import {homedir} from 'node:os'
import {extname,join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {parseArgs} from 'node:util'
import {chromium} from 'playwright-core'
import * as loop from '../../src/game/routes/course.js'
import * as island from '../../src/game/routes/manhattan.js'

// With --gait, each landing is walked from and then run from before the
// next jump, for the walk and run poses. With --race, the pilot takes the
// course's checkpoints in order from the first, as a racer does.
const {values:{map='manhattan',seconds='150',seed='1',out='result/track.json',gait=false,race=false}}=parseArgs({options:{map:{type:'string'},
  seconds:{type:'string'},seed:{type:'string'},out:{type:'string'},gait:{type:'boolean'},race:{type:'boolean'}}})
const onIsland=map==='manhattan'
const {rings}=onIsland?island:loop
const root=resolve(fileURLToPath(new URL('../..',import.meta.url)),'out/capture')
const cache=join(homedir(),'.cache/ms-playwright')
const executablePath=process.env.CHROME||(existsSync(cache)&&readdirSync(cache)
  .filter(n=>n.startsWith('chromium_headless_shell-')).sort().reverse()
  .map(n=>join(cache,n,'chrome-headless-shell-linux64/chrome-headless-shell')).find(existsSync))||undefined
const browser=await chromium.launch({executablePath,
  args:['--use-angle=swiftshader','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--enable-webgl']})
const types={'.html':'text/html','.js':'application/javascript','.css':'text/css','.woff':'font/woff','.woff2':'font/woff2','.mp3':'audio/mpeg'}
const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a))
let state=(+seed*2654435761)>>>0
const random=()=>{state=(state+0x6D2B79F5)>>>0;let t=state;t=Math.imul(t^t>>>15,t|1);t^=t+Math.imul(t^t>>>7,t|61);return((t^t>>>14)>>>0)/4294967296}
const every=6

const page=await browser.newPage({viewport:{width:320,height:180}})
page.setDefaultTimeout(300000)
const errors=[]
page.on('pageerror',e=>errors.push(e.message))
await page.route('**/*',route=>{
  const url=new URL(route.request().url())
  const path=resolve(root,url.pathname==='/'?'index.html':'.'+url.pathname)
  if(!path.startsWith(root+'/')||!existsSync(path))return route.abort()
  return route.fulfill({path,contentType:types[extname(path)]||'application/octet-stream'})
})
await page.goto('http://localhost/?proof'+(onIsland?'&map=manhattan':'&map=sunset'))
await page.waitForFunction(()=>window.study)
const samples=[]
let seg='idle'
function save(){
  mkdirSync(out.split('/').slice(0,-1).join('/')||'.',{recursive:true})
  writeFileSync(out,JSON.stringify({map:onIsland?'manhattan':'sunset',seed:+seed,race,errors,samples}))
}
const draw=async frame=>{
  const r=await page.evaluate(f=>{const r=study.draw({...f,sample:true});r.samples=study.take();return r},frame)
  for(const x of r.samples){x.seg=seg;samples.push(x)}
  delete r.samples
  return r
}
const summit=await page.evaluate(()=>study.ctx.summit)
const yaw0=summit?.yaw??0
const reset={reset:true,position:summit?.position??[94,460,294],heading:Math.PI+yaw0,view:{yaw:yaw0,pitch:.85,zoom:6.1},steps:1,width:320,height:180}
// Standing, then walking and running in tight circles on the roof, for
// the poses: a straight line would leave the roof in a second or two.
let rec=await draw(reset)
await draw({ticks:Array.from({length:90},()=>({})),blind:true})
seg='walk'
await draw(reset)
await draw({ticks:Array.from({length:240},()=>({y:1,walk:true,dx:.03})),blind:true})
seg='run'
await draw(reset)
await draw({ticks:Array.from({length:240},()=>({y:1,dx:.06})),blind:true})
seg='flight'
rec=await draw(reset)
const street=onIsland?-18:-19
const ways=rings.map(r=>[r[0],r[2]])
let aim=race?0:Math.floor(random()*ways.length)
// Habits, from the seed.
const letGo=.55+.35*random(),diver=random(),turnGain=.7+.6*random(),hover=40+80*random()
let streamed=0,tick=0,released=-99,jumped=-99,landed=-1,wob=0,dive=false,back=[]
while(rec.t<+seconds+5){
  const [px,py,pz]=rec.position,[vx,vy,vz]=rec.v
  const speed=Math.hypot(vx,vz)
  let [tx,tz]=ways[aim]
  if(Math.hypot(tx-px,tz-pz)<45){aim=(aim+1)%ways.length;[tx,tz]=ways[aim]}
  // Stuck for five seconds: on to the next checkpoint, with a jump.
  back.push([rec.t,px,py,pz])
  while(back.length&&back[0][0]<rec.t-5)back.shift()
  const moved=Math.hypot(px-back[0][1],py-back[0][2],pz-back[0][3])
  let unstick=false
  if(rec.t-back[0][0]>4.5&&moved<10){aim=(aim+1+Math.floor(random()*3))%ways.length;back.length=0;unstick=true}
  const want=Math.atan2(tx-px,tz-pz)
  const error=wrap(want-rec.yaw-Math.PI)
  const ground=rec.mode==='ground'||rec.mode==='land'||rec.mode==='vault'
  if(!ground)landed=-1
  const ticks=[]
  for(let k=0;k<every;k++,tick++){
    wob+=(random()-.5)*.012-wob*.05
    const t={y:1,dx:Math.max(-.06,Math.min(.06,error/every*.5*turnGain))+wob,grip:false}
    const time=tick/60
    if(ground&&gait){
      if(landed<0)landed=time
      const on=time-landed
      t.walk=on<2.5
      if(on>5||unstick&&k===0){t.jump=true;jumped=time;landed=-1}
      t.grip=time-jumped>.25&&time-jumped<2
    }else if(ground){
      if(time-jumped>1.4&&speed>1.5||unstick&&k===0){t.jump=true;jumped=time}
      t.grip=time-jumped>.25&&time-jumped<2
    }else if(rec.mode==='wall'){
      if(time-jumped>1.2&&k===0&&random()<.3){t.jump=true;jumped=time}
    }else if(rec.anchor){
      const [ax,ay,az]=rec.anchor,L=Math.hypot(ax-px,ay-py,az-pz)
      const past=(px-ax)*vx+(pz-az)*vz>0
      const low=py<street+10&&vy<0
      t.grip=!(past&&vy>0&&ay-py<letGo*L&&!low)&&!(py>street+260&&past)
      if(!t.grip)released=time
    }else{
      // In the air: catch the next line a moment after letting go, unless
      // diving from high up.
      if(py>street+hover&&vy<-5&&diver>.5&&!dive&&random()<.02)dive=true
      if(py<street+hover*.6)dive=false
      t.dive=dive
      t.grip=!dive&&time-released>.35
    }
    ticks.push(t)
  }
  rec=await draw({ticks,blind:true})
  // On the island the city near the body streams in as it moves: give it
  // a moment to arrive, as a player's own frames would.
  streamed++
  if(onIsland&&streamed%5===0)for(let k=0;k<40;k++){
    const pending=await page.evaluate(()=>{
      const {ctx,game}=study
      ctx.render(game.t,0,game.motor.position,game.actor)
      return ctx.island.pending
    })
    if(pending<3)break
    await new Promise(r=>setTimeout(r,50))
  }
  // What has been flown so far is kept every half minute of flight.
  if(streamed%60===0)save()
}
await browser.close()
save()
const count={}
for(const s of samples)count[s.mode]=(count[s.mode]||0)+1
console.log(map,'seed',seed,samples.length,'ticks',JSON.stringify(count),'errors',errors.length)
