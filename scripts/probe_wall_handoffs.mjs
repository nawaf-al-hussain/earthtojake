// Measure every handoff on the vertical wall for pose pops: per bone, the
// per-frame world rotation across (A) crawl -> sprint, (B) sprint -> crawl,
// (C) the catch from the air into the crawl, (D) the catch into the run.
// A pop is one frame's turn far above its neighbours. Run after
// `npx vite build --mode capture`:  node scripts/probe_wall_handoffs.mjs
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
const names = ['shoulder_r','spine_03','spine_02','clavicle_l','upperarm_l','lowerarm_l','hand_l','middle_01_l','clavicle_r','upperarm_r','lowerarm_r','hand_r',
  'upperleg_l','lowerleg_l','foot_l','upperleg_r','lowerleg_r','hip','spine_02','spine_03','head']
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
  const out = await page.evaluate((names)=>{
    const game=window.study.game, motor=game.motor
    const s={x:-53.5,z:-97.5,w:23,d:25,h:61.07,y:11.265}
    const face=s.x+s.w/2
    const bones=globalThis.rook.bones
    const byName=Object.fromEntries(bones.filter(b=>names.includes(b.name)).map(b=>[b.name,b]))
    const Q=new (bones[0].quaternion.constructor)()
    const rest={x:0,y:0,run:false,jump:false,grip:false,dive:false,gripDown:false,gripUp:false,jumpDown:false}
    const view={yaw:Math.PI/2,pitch:0}
    // One scenario: a sequence of [frames, input]. Returns, per kept frame,
    // the per-bone turn from the previous frame (deg) and the motor's state.
    const scenario=steps=>{
      game.reset({position:[face+2.4,s.y+s.h*.5-15,s.z],heading:Math.PI/2,view:{yaw:Math.PI/2,pitch:0}})
      motor.velocity.set(-12,-.5,0)
      const prev={}, rows=[]
      let prevHandL=null, prevHandR=null, prevStage={}
      let i=0
      for(const [n,input] of steps){
        for(let k=0;k<n;k++,i++){
          game.step({...rest,...input},view)
          game.actor.root.updateMatrixWorld(true)
          const a=motor.action
          const turn={}
          for(const name of names){
            const b=byName[name]; if(!b) continue
            b.getWorldQuaternion(Q)
            const q=Q.clone()
            turn[name]=prev[name]?q.angleTo(prev[name])*180/Math.PI:0
            prev[name]=q
            const lq=b.quaternion.clone(), lk='local_'+name
            prevL=lk in prev
            turn[lk]=prevL?lq.angleTo(prev[lk])*180/Math.PI:0
            prev[lk]=lq
          }
          game.actor.root.updateMatrixWorld(true)
          const inv=game.actor.root.matrixWorld.clone().invert()
          const lp=n=>byName[n].getWorldPosition(new bones[0].position.constructor()).applyMatrix4(inv)
          const chest=lp('spine_03'), hl=lp('hand_l'), hr=lp('hand_r')
          const dl=hl.distanceTo(chest), dhr=hr.distanceTo(chest)
          const pc={}
          const st=game.actor.root.userData.probeStage||{}
          const dq=(k)=>{const q=st[k]; if(!q||!prevStage[k]) return 0; return +((q.angleTo(prevStage[k])*180/Math.PI).toFixed(0))}
          const d=[dq('crawl'),dq('blend')]
          prevStage={crawl:st.crawl?.clone(),blend:st.blend?.clone()}
          const run=game.actor.root.userData.probeRun||{}, pe=game.actor.root.userData.probeEase||{}
          pc.st=[...d,'run',run.sprintRun?1:0,'spr',run.sprint?1:0,'ease off',pe.off?1:0,'ageT',+pe.ageThigh?.toFixed(2),'lagT',+(pe.lagThigh||0).toFixed(0)]
          rows.push({i,pc,mode:a.mode,sprint:a.sprint?1:0,up:a.sprint?1:0,vy:+motor.velocity.y.toFixed(1),turn,
            handL:[+hl.x.toFixed(2),+hl.y.toFixed(2),+hl.z.toFixed(2)],handR:[+hr.x.toFixed(2),+hr.y.toFixed(2),+hr.z.toFixed(2)],
            chest:[+chest.y.toFixed(2),+chest.z.toFixed(2)],distL:+dl.toFixed(2),distR:+dhr.toFixed(2),
            handSpeedL:i>0?+hl.distanceTo(prevHandL||hl).toFixed(3):0,handSpeedR:i>0?+hr.distanceTo(prevHandR||hr).toFixed(3):0})
          prevHandL=hl.clone(); prevHandR=hr.clone()
        }
      }
      return rows
    }
    const scenarios={
      'A crawl->sprint':[[95,{y:1}],[60,{y:1,run:true}]],
      'B sprint->crawl':[[95,{y:1,run:true}],[60,{y:1}]],
      'C catch->crawl':[[12,{y:0}],[80,{y:1}]],
      'D catch->run':[[12,{y:0}],[80,{y:1,run:true}]],
      'E crawl->hang':[[95,{y:1}],[30,{y:0}]],
    }
    const report={}
    const raw={}
    for(const [label,steps] of Object.entries(scenarios)){
      if(label.startsWith('A')) raw[label]=scenario(steps).filter(r=>r.i>=92&&r.i<=97).map(r=>[r.i,r.sprint,'Δcrawl',r.pc.st[0],'Δblend',r.pc.st[1],...r.pc.st.slice(2),'final',+(r.turn['local_upperleg_r']||0).toFixed(0)])
      const rows=scenario(steps)
      const start=rows.findIndex(r=>r.mode==='wall')
      const seg=rows.slice(Math.max(1,start))
      const per={}
      for(const name of names){
        const t=seg.map(r=>r.turn[name]||0)
        let worst={spike:-1}
        for(let k=1;k<t.length-1;k++){
          const spike=t[k]-Math.max(t[k-1],t[k+1])
          if(spike>worst.spike) worst={spike:+spike.toFixed(1),at:seg[k].i,deg:+t[k].toFixed(1),neighbours:[+t[k-1].toFixed(1),+t[k+1].toFixed(1)]}
        }
        per[name]={max:+Math.max(...t).toFixed(1),...worst}
      }
      report[label]={wallFrom:rows[start]?.i,rows:seg.length,per}
    }
    return {report,raw}
  },names)
  const {report,raw}=out
  for(const [label,rows] of Object.entries(raw)){
    console.log(`\n-- ${label}: i mode sprint vy | handL xyz dist speed | handR xyz dist speed | chest y/z`)
    for(const r of rows) console.log(r.join('\t'))
  }
  for(const [label,r] of Object.entries(report)){
    console.log(`\n== ${label}  (wall from frame ${r.wallFrom}, ${r.rows} frames)`)
    console.log('bone'.padEnd(14),'max°'.padStart(6),'spike°'.padStart(8),'at'.padStart(5),'deg'.padStart(6),'neighbours')
    for(const [n,v] of Object.entries(r.per))
      if(v.spike>8||v.max>45) console.log(n.padEnd(14),String(v.max).padStart(6),String(v.spike).padStart(8),String(v.at).padStart(5),String(v.deg).padStart(6),v.neighbours.join(' / '))
  }
} finally { await browser.close() }
if(errors.length){ console.log('PAGE ERRORS:'); for(const e of errors) console.log(' -',e) }
