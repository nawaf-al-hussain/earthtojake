// Posebook: the real rig, the game's solvers and a small software renderer, for
// seeing a pose without a browser. Run: node scripts/posebook/gallery.mjs
import {mkdirSync} from 'node:fs'
mkdirSync('out/posebook',{recursive:true})
import {own,air,V,W} from './rig.mjs'
import {snapshot,sheet} from './render.mjs'
import {dance,DANCES} from '../../src/player/dance.js'
const dt=1/60
const G=(v=0,extra={})=>({mode:'ground',velocity:V(0,0,v),clearance:0,...extra})
const A=(vy,vz,extra={})=>({mode:'air',velocity:V(0,vy,vz),...extra})
const sw={mode:'swing',hand:1,tension:1}
const gr={ground:true,shots:[.99]}
export const scenes={
 idle:[[{n:200,a:G()}],gr], walk:[[{n:200,a:G(2.55)}],{ground:true,shots:[.9,.945]}], run:[[{n:200,a:G(7.6)}],{ground:true,shots:[.9,.93]}], sprint:[[{n:200,a:G(17.4)}],{ground:true,shots:[.9,.93]}],
 skid:[[{n:90,a:G(14)},{n:20,a:G(10,{move:'skid'})}],gr], windup:[[{n:60,a:G()},{n:60,a:G(0,{windup:true})}],gr],
 jump:[[{n:60,a:G()},{n:24,a:{mode:'jump',velocity:V(0,10,6),clearance:3}}],{shots:[.8,.99]}],
 ...Object.fromEntries([['land_step',6,0],['land_crouch',20,0],['land_three',36,0],['land_roll',36,10]].map(([k,i,vz])=>[k,[[{n:40,a:A(-i,vz,{clearance:8,touchdown:.2})},{n:26,a:{mode:'land',velocity:V(0,0,vz),impact:i,clearance:0}}],{ground:true,shots:[.72,.85]}]])),
 rise:[[{n:90,a:A(12,14)}],{}], coast:[[{n:90,a:A(-6,18)}],{}], fall:[[{n:120,a:A(-30,6)}],{}], dive:[[{n:120,a:A(-40,10,{dive:true})}],{shots:[.6,.99]}],
 swing:[[{n:30,a:A(-12,18)},{n:110,a:sw,anchor:[2,22,18],f:x=>({velocity:V(0,-14+x*16,24),catchAge:x,catchSpeed:30})}],{shots:[.3,.55,.75,.99]}],
 zip:[[{n:30,a:A(0,10)},{n:24,a:{mode:'swing',move:'zip',hand:1,velocity:V(0,3,32)},anchor:[0,6,25]}],{shots:[.7,.99]}],
 point:[[{n:30,a:A(0,10)},{n:30,a:{mode:'swing',move:'point',hand:1,velocity:V(0,0,20)},anchor:[0,1,12]}],{shots:[.7,.99]}],
 wallrun:[[{n:100,a:{mode:'air',move:'wallrun',velocity:V(0,0,12),runWall:V(1,0,0)}}],{shots:[.9,.95]}],
 climb:[[{n:100,a:{mode:'wall',velocity:V(0,3,0)}}],{shots:[.85,.99]}], cling:[[{n:150,a:{mode:'wall',velocity:V(0,0,0)}}],{}],
 vault:[[{n:60,a:{mode:'wall',velocity:V(0,3,0)}},{n:24,a:{mode:'vault',velocity:V(0,3,2),lip:1}}],{shots:[.8,.99]}],
 hoist:[[{n:30,a:A(-5,8)},{n:60,a:{mode:'swing',hand:1,tension:1,velocity:V(0,9,2)},anchor:[0,20,3],f:x=>({hoist:x})}],{shots:[.7,.99]}],
 glide:[[{n:120,a:A(-9,18,{gliding:true,glide:1})}],{}],
 swim:[[{n:150,a:{mode:'swim',velocity:V(0,0,3)}}],{shots:[.85,.99]}], tread:[[{n:150,a:{mode:'swim',velocity:V(0,0,0)}}],{}],
 ...Object.fromEntries(DANCES.map(d=>['dance_'+d.id,[[{n:220,a:G()}],{ground:true,shots:[.5,.75,.99],dance:d.id}]]))
}
export async function run(names){
  const cells=[], report=[]
  for(const name of names){
    const [steps,{ground=false,shots=[1],dance:id}]=scenes[name]
    const m=await own(), one={}, s={x:0,y:ground?0:200,z:0,yaw:0,pace:0,action:one}
    let t=0,n=0,first=true,g,low={knee:9,hand:9,head:9}
    if(id){g=dance(m.table.rig??m.rig);g.play(id);s.after=(t,h)=>{g(h,true,0,false);m.root.updateMatrixWorld(true)}}
    const total=steps.reduce((a,p)=>a+p.n,0), wanted=shots.map(f=>Math.min(total-1,Math.floor(f*total)))
    for(const p of steps)for(let i=0;i<p.n;i++,n++){
      t+=dt
      const a=air({...p.a,age:i*dt,moveAge:i*dt,...(p.f?.(i*dt)||{})})
      s.x+=a.velocity.x*dt;s.z+=a.velocity.z*dt;if(!ground)s.y+=a.velocity.y*dt; s.pace=Math.hypot(a.velocity.x,a.velocity.z)
      if(p.anchor)a.anchor=p.fixed??=V(s.x+p.anchor[0],s.y+p.anchor[1],s.z+p.anchor[2])
      s.action=Object.assign(one,a); m.frame(s,t,dt,first); first=false
      if(ground&&n>20)for(const k of ['knee','hand','head'])low[k]=Math.min(low[k],...(k==='head'?['head']:k==='knee'?['lowerleg_l','lowerleg_r']:['hand_l','hand_r']).map(b=>W(m.bones,b).y))
      if(wanted.includes(n))cells.push({label:name+' '+(wanted.indexOf(n)+1),snap:snapshot(m,V(s.x,s.y,s.z)),ground})
    }
    if(ground)report.push(name+' knee '+low.knee.toFixed(2)+' hand '+low.hand.toFixed(2)+' head '+low.head.toFixed(2))
  }
  return {cells,report}
}
if(process.argv[1].endsWith('gallery.mjs')){
  const names=Object.keys(scenes), report=[]; let page=[],p=0
  for(const name of names){const r=await run([name]);report.push(...r.report);if(page.length+r.cells.length>15){await sheet(page,`out/posebook/sheet${p++}.png`);page=[]}page.push(...r.cells)}
  await sheet(page,`out/posebook/sheet${p++}.png`); console.log(p,'pages\n'+report.join('\n'))
}
