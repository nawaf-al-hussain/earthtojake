// Wall-family pose probes: the crawl's strafe, the sprint climb's soles
// run, and the along-wall run — rendered on the real rig without a browser.
// Run: node scripts/posebook/wall_probe.mjs [before|after]
import {mkdirSync} from 'node:fs'
mkdirSync('out/posebook',{recursive:true})
import {own,air,V} from './rig.mjs'
import {snapshot,sheet} from './render.mjs'
const dt=1/60
const tag=process.argv[2]||'probe'
const scenes={
  climb:[[{n:120,a:{mode:'wall',velocity:V(0,3,0)}}],{shots:[.7,.85,.95,.99]}],
  cling:[[{n:150,a:{mode:'wall',velocity:V(0,0,0)}}],{shots:[.5,.9]}],
  climb_strafe_l:[[{n:120,a:{mode:'wall',velocity:V(6,7.8,0)}}],{shots:[.6,.8,.95,.99]}],
  climb_strafe_r:[[{n:120,a:{mode:'wall',velocity:V(-6,7.8,0)}}],{shots:[.6,.8,.95,.99]}],
  climb_sprint:[[{n:120,a:{mode:'wall',velocity:V(0,11.5,0),sprint:true}}],{shots:[.55,.7,.85,.95,.99]}],
  climb_sprint_strafe:[[{n:120,a:{mode:'wall',velocity:V(6,11.5,0),sprint:true}}],{shots:[.55,.7,.85,.95,.99]}],
  climb_sprint_strafe_r:[[{n:120,a:{mode:'wall',velocity:V(-6,11.5,0),sprint:true}}],{shots:[.7,.9]}],
  wallrun:[[{n:100,a:{mode:'air',move:'wallrun',velocity:V(0,0,8),runWall:V(1,0,0)}}],{shots:[.85,.95]}],
  wallrun_sprint:[[{n:100,a:{mode:'air',move:'wallrun',velocity:V(0,0,12.5),runWall:V(1,0,0),sprint:true}}],{shots:[.85,.95]}],
  wallrun_steered:[[{n:100,a:{mode:'air',move:'wallrun',velocity:V(2.6,0,11.5),runWall:V(1,0,0),sprint:true}}],{shots:[.85,.95]}],
  wallrun_steered_soft:[[{n:100,a:{mode:'air',move:'wallrun',velocity:V(1.4,0,12),runWall:V(1,0,0),sprint:true}}],{shots:[.9]}],
}
const cells=[]
for(const name of Object.keys(scenes)){
  const [steps,{shots=[1]}]=scenes[name]
  const m=await own(), s={x:0,y:200,z:0,yaw:0,pace:0,action:{}}
  let t=0,n=0,first=true
  const total=steps.reduce((a,p)=>a+p.n,0), wanted=shots.map(f=>Math.min(total-1,Math.floor(f*total)))
  for(const p of steps)for(let i=0;i<p.n;i++,n++){
    t+=dt
    const a=air({...p.a,age:i*dt,moveAge:i*dt})
    s.x+=a.velocity.x*dt;s.y+=a.velocity.y*dt;s.z+=a.velocity.z*dt
    s.pace=Math.hypot(a.velocity.x,a.velocity.z)
    s.action=a; m.frame(s,t,dt,first); first=false
    if(wanted.includes(n))cells.push({label:name+' '+(wanted.indexOf(n)+1),snap:snapshot(m,V(s.x,s.y,s.z)),ground:false})
  }
}
await sheet(cells,`out/posebook/wall_${tag}.png`)
console.log(`out/posebook/wall_${tag}.png`, cells.length,'cells')
