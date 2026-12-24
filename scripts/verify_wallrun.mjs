// Verify the restored wall behaviour headlessly:
// 1. the glancing run still starts and draws, at a stride the film rate can
//    show, the near hand on the brick from the run's first tick;
// 2. a sprint tap while clinging changes nothing (the crawl stays);
// 3. the square-on flight's free run keeps the reach (no scamper pose).
import { chromium } from 'playwright-core'
import { readdirSync, existsSync } from 'node:fs'
import { resolve, join, extname } from 'node:path'
import { homedir } from 'node:os'

const root = resolve('out/capture')
const cache = join(homedir(), '.cache/ms-playwright')
const executablePath = readdirSync(cache).filter(n=>n.startsWith('chromium_headless_shell-'))
  .sort().reverse().map(n=>join(cache,n,'chrome-headless-shell-linux64/chrome-headless-shell'))
  .find(existsSync)
const browser = await chromium.launch({executablePath,
  args:['--use-angle=swiftshader','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--enable-webgl']})
const errors = []
const fail = m => { errors.push(m); console.log('FAIL:',m) }
try {
  const page = await browser.newPage({viewport:{width:320,height:180},deviceScaleFactor:1,serviceWorkers:'block'})
  page.on('pageerror',err=>errors.push(err.message))
  page.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text())})
  await page.route('**/*',route=>{
    const url=new URL(route.request().url())
    const path=resolve(root,url.pathname==='/'?'index.html':'.'+url.pathname)
    if(url.origin!=='http://localhost'||!path.startsWith(root+'/')||!existsSync(path))return route.abort()
    const type={'.html':'text/html','.js':'application/javascript','.css':'text/css',
      '.woff':'font/woff','.woff2':'font/woff2','.mp3':'audio/mpeg'}
    return route.fulfill({path,contentType:type[extname(path)]||'application/octet-stream'})
  })
  await page.goto('http://localhost/?proof&low')
  await page.waitForFunction(()=>window.study||document.querySelector('#dawn.error'),{},{timeout:150000})
  console.log('ready')
  const out = await page.evaluate(()=>{
    const game=window.study.game, motor=game.motor
    const s={x:-53.5,z:-97.5,w:23,d:25,h:61.07,y:11.265}
    const face=s.x+s.w/2
    const bones=globalThis.rook.bones
    const wp=new (bones[0].position.constructor)()
    const get=name=>{const b=bones.find(b=>b.name===name);b.getWorldPosition(wp);return [wp.x-face,wp.y,wp.z]}
    const step=(input,view={yaw:Math.PI/2,pitch:0})=>game.step(input,view)
    const rest={x:0,y:0,run:false,jump:false,grip:false,dive:false,gripDown:false,gripUp:false,jumpDown:false}
    const report={}

    // 1. The glancing run: beside the face, drifting in, faster along it.
    game.reset({position:[face+1.1,s.y+s.h*.5-15,s.z],heading:Math.PI,view:{yaw:Math.PI,pitch:0}})
    motor.velocity.set(-3,-1,-6)
    const run=[]
    for(let i=0;i<160;i++){
      step(rest)
      const a=motor.action
      if(!a.runWall)continue
      game.actor.root.updateMatrixWorld(true)
      const yaw=game.actor.root.rotation.y
      const hl=get('hand_l'),hr=get('hand_r'),bl=get('ball_l'),br=get('ball_r')
      run.push({i,move:a.move,side:a.runWall.x*Math.cos(yaw)+a.runWall.z*Math.sin(yaw),
        hL:+hl[0].toFixed(2),hR:+hr[0].toFixed(2),fL:+bl[0].toFixed(2),fR:+br[0].toFixed(2),
        spd:+Math.hypot(motor.velocity.x,motor.velocity.z).toFixed(1)})
      if(run.length>=60)break
    }
    report.run=run
    // 2. The sprint tap while clinging: catch square-on with a press, hold
    //    the crawl, tap sprint straight and steered — nothing new happens.
    game.reset({position:[face+2.4,s.y+s.h*.5-15,s.z],heading:Math.PI/2,view:{yaw:Math.PI/2,pitch:0}})
    motor.velocity.set(-12,-.5,0)
    const press={...rest,y:1}
    const rows=[]
    let caughtAt=-1
    for(let i=0;i<120;i++){
      step(i<10?press:{...press,run:i>=12&&i<14,x:i>=12?1:0})
      rows.push({i,mode:motor.action.mode,move:motor.action.move,rw:!!motor.action.runWall,
        run:!!motor.input?.run,vy:+motor.velocity.y.toFixed(1)})
      if(motor.action.mode==='wall'&&caughtAt<0)caughtAt=i
    }
    report.tap={caughtAt,
      ran:rows.some(r=>r.rw||r.move==='wallrun'),
      after:rows.filter(r=>caughtAt>=0&&r.i>caughtAt+30).slice(0,10)}
    // 3. The square-on free run draws the reach (hoist set, ascent set).
    game.reset({position:[face+2.4,s.y+s.h*.5-15,s.z],heading:Math.PI/2,view:{yaw:Math.PI/2,pitch:0}})
    motor.velocity.set(-16,-1,0)
    const free=[]
    for(let i=0;i<80;i++){
      step({...rest,y:1,jump:false})
      const a=motor.action
      if(a.ascent)free.push({i,hoist:a.hoist==null?null:+a.hoist.toFixed(2),vy:+a.velocity.y.toFixed(1),move:a.move})
      if(free.length>=12)break
    }
    report.free=free
    return report
  })
  // Checks.
  const run=out.run
  if(run.length<40)fail('the glancing run did not hold: '+run.length+' ticks')
  const first=run[0]
  const nearLeft=first.hL<first.hR
  if(!nearLeft)fail('the near hand is on the wrong side at the run start: '+JSON.stringify(first))
  const strideTicks=[]
  // The stride's swing-outs: clusters of ticks where the near foot is far
  // off the brick (the leg reaching forward). Each cluster is half a
  // stride; the gaps between them are the period.
  const highs=[]
  for(let i=0;i<run.length;i++) if(run[i].fL>.4) highs.push(run[i].i)
  let swings=[]
  for(const t of highs){
    if(swings.length&&t-swings.at(-1).end<=4) swings.at(-1).end=t
    else swings.push({start:t,end:t})
  }
  strideTicks.push(...swings.map(p=>p.start))
  if(strideTicks.length<2)fail('no stride swings seen: '+JSON.stringify(run.map(r=>r.fL)))
  else {
    const gaps=strideTicks.slice(1).map((v,i)=>v-strideTicks[i])
    const mean=gaps.reduce((a,b)=>a+b,0)/gaps.length
    const hz=60/mean
    console.log('stride minima at ticks',strideTicks.join(','),'period',mean.toFixed(1),'ticks =',hz.toFixed(2),'Hz')
    if(hz>4.6)fail('the stride is too fast to draw: '+hz.toFixed(2)+' Hz')
    if(hz<1.6)fail('the stride is too slow: '+hz.toFixed(2)+' Hz')
  }
  const deep=run.filter(r=>r.fL<-.02||r.fR<-.02||r.hL<-.02||r.hR<-.02)
  if(deep.length)fail('a limb crossed the brick: '+JSON.stringify(deep[0]))
  const moves=new Set(run.map(r=>r.move))
  if(!moves.has('wallrun'))fail('the run is not named: '+[...moves].join(','))
  if(out.tap.ran)fail('a sprint tap while clinging made a run: '+JSON.stringify(out.tap.after?.[0]))
  if(out.tap.caughtAt<0)fail('the crawl never took in the tap scene')
  const free=out.free
  if(free.length<6)fail('the square-on free run did not hold')
  if(free.some(f=>f.hoist==null))fail('the free run lost the reach')
  if(free.some(f=>f.move))fail('the free run named a move: '+free.filter(f=>f.move).map(f=>f.move).join(','))
  console.log('run rows:',run.length,'first:',JSON.stringify(run[0]))
  console.log('tap: caughtAt',out.tap.caughtAt,'ran',out.tap.ran)
  console.log('free rows:',free.length,'first:',JSON.stringify(free[0]))
  console.log(errors.length?'ERRORS: '+errors.slice(0,6).join(' | '):'ALL CHECKS PASS')
} finally { await browser.close() }
