// Measure the vertical sprint wall run's leg geometry in-engine:
// sole slide (the planted sole should be world-still), knee bend and the
// direction the knee bows (up the face vs sideways vs out of the wall),
// the hip-foot reach (the leg should extend to push), and face contact.
// Run: node scripts/probe_sprint_legs.mjs   (after `npx vite build --mode capture`)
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
  const out = await page.evaluate(()=>{
    const game=window.study.game, motor=game.motor
    const s={x:-53.5,z:-97.5,w:23,d:25,h:61.07,y:11.265}
    const face=s.x+s.w/2
    const bones=globalThis.rook.bones
    const wp=new (bones[0].position.constructor)()
    const get=name=>{const b=bones.find(b=>b.name===name);b.getWorldPosition(wp);return wp.clone()}
    const rest={x:0,y:0,run:false,jump:false,grip:false,dive:false,gripDown:false,gripUp:false,jumpDown:false}
    game.actor.root.updateMatrixWorld(true)
    const bone=n=>bones.find(b=>b.name===n)
    const upper=bone('lowerleg_l').position.length(), lower=bone('foot_l').position.length()
    const inv=new (game.actor.root.matrix.constructor)()

    // Square-on catch at pace, sprint held: the vertical run.
    game.reset({position:[face+2.4,s.y+s.h*.5-15,s.z],heading:Math.PI/2,view:{yaw:Math.PI/2,pitch:0}})
    motor.velocity.set(-12,-.5,0)
    const rows=[]
    for(let i=0;i<480;i++){
      game.step(i<10?{...rest,y:1}:{...rest,y:1,run:true},{yaw:Math.PI/2,pitch:0})
      const a=motor.action
      if(a.mode!=='wall'||a.lip||i<40) continue
      game.actor.root.updateMatrixWorld(true)
      inv.copy(game.actor.root.matrixWorld).invert()
      const local=p=>p.clone().applyMatrix4(inv)
      const leg=(side)=>{
        const key=side>0?'_l':'_r'
        const hip=get('upperleg'+key), knee=get('lowerleg'+key), foot=get('foot'+key), ball=get('ball'+key)
        const axis=foot.clone().sub(hip), d=axis.length()
        const t=knee.clone().sub(hip).dot(axis)/Math.max(1e-6,d*d)
        const bow=knee.clone().sub(hip).addScaledVector(axis,-t)
        const a1=hip.clone().sub(knee).normalize(), b1=foot.clone().sub(knee).normalize()
        return {d, bowY:bow.y, bowZ:bow.z, bowX:bow.x,
          knee:Math.acos(Math.max(-1,Math.min(1,a1.dot(b1))))*180/Math.PI,
          kneeFace:knee.x-face, ballFace:ball.x-face, ball:ball.clone(), foot:foot.clone()}
      }
      const sk={}
      for(const n of ['hip','head','upperleg_l','lowerleg_l','foot_l','ball_l','upperleg_r','lowerleg_r','foot_r','ball_r','hand_l','hand_r','upperarm_l','upperarm_r'])
        {const q=local(get(n)); sk[n]=[+q.x.toFixed(3),+q.y.toFixed(3),+q.z.toFixed(3)]}
      rows.push({i,sk,vy:motor.velocity.y,up:a.sprint?1:0,y:motor.position.y,
        headFace:get('head').x-face, L:leg(1), R:leg(-1)})
    }
    // Per leg-frame: the sole's world speed, on the game's own step (the
    // body's climb per step over its stated pace gives the step's length).
    const legFrames=[]
    for(let i=1;i<rows.length;i++){
      const a=rows[i-1], b=rows[i]
      const dt=(b.y-a.y)/Math.max(1e-6,(a.vy+b.vy)/2)
      for(const k of ['L','R']){
        const v=b[k].ball.clone().sub(a[k].ball).divideScalar(dt)
        const av=b[k].foot.clone().sub(a[k].foot).divideScalar(dt)
        legFrames.push({i:b.i,vy:b.vy,leg:k,speed:v.length(),ankleV:av.length(),...b[k]})
      }
    }
    const still=legFrames.filter(f=>f.ankleV<1.5), moving=legFrames.filter(f=>f.ankleV>=1.5)
    const up=rows.filter(r=>r.up>.5)
    const stat=(arr,f)=>arr.length?Math.min(...arr.map(f)).toFixed(3)+' .. '+Math.max(...arr.map(f)).toFixed(3):'n/a'
    return {upper:+upper.toFixed(3), lower:+lower.toFixed(3), reach:+(upper+lower).toFixed(3),
      rows:rows.length, upRows:up.length, legFrames:legFrames.length,
      ankleStillShare:+(still.length/legFrames.length).toFixed(2),
      stillSpeed:stat(still,f=>f.speed),
      stillBallFace:stat(still,f=>f.ballFace),
      stillKnee:stat(still,f=>f.knee),
      stillBowZ:stat(still,f=>Math.abs(f.bowZ)),
      stillBowY:stat(still,f=>f.bowY),
      stillBowX:stat(still,f=>f.bowX),
      stillD:stat(still,f=>f.d),
      dMax:stat(legFrames,f=>f.d),
      kneeAll:stat(legFrames,f=>f.knee),
      bowZabs:stat(legFrames,f=>Math.abs(f.bowZ)),
      bowY:stat(legFrames,f=>f.bowY),
      bowX:stat(legFrames,f=>f.bowX),
      kneeFace:stat(legFrames,f=>f.kneeFace),
      swingBallFace:stat(moving,f=>f.ballFace),
      headFace:stat(up,r=>r.headFace),
      vyBand:stat(up,r=>r.vy),
      skeleton:rows.map(r=>({i:r.i,...r.sk})),
      trace:legFrames.filter(f=>f.leg==='L').map(f=>({i:f.i,
        sp:+f.speed.toFixed(1),av:+f.ankleV.toFixed(1),d:+f.d.toFixed(2),kne:+f.knee.toFixed(0),
        bowY:+f.bowY.toFixed(2),bowZ:+f.bowZ.toFixed(2),bowX:+f.bowX.toFixed(2),bf:+f.ballFace.toFixed(2)}))}
  },undefined,{timeout:120000})
  console.log(JSON.stringify(out,null,1))
} finally { await browser.close() }
if(errors.length){ console.log('PAGE ERRORS:'); for(const e of errors) console.log(' -',e) }
