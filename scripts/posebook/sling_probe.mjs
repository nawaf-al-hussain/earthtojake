// The slingshot's poses on the real rig: the four pulls at full draw, the
// four releases a beat into the yank, the three gains through the haul.
// Run: node scripts/posebook/sling_probe.mjs
import {mkdirSync} from 'node:fs'
mkdirSync('out/posebook',{recursive:true})
import {own,air,V} from './rig.mjs'
import {snapshot,sheet} from './render.mjs'
import {slingDraw} from '../../src/player/slingstyle.js'

const dt=1/60
// The take is the anchors' own, so each family is found a pair of lines
// that draws it: the probe walks midpoints until the draw lands on the
// family it wants to see.
const atFor=(moment,family)=>{
  for(let x=-40;x<=40;x+=2)for(let z=8;z<=48;z+=2){
    const at=[V(x-6.5,3.5,z),V(x+6.5,3.5,z)]
    if(slingDraw(at)[moment]===family)return at
  }
  throw new Error('no anchors draw '+moment+' '+family)
}
const G=(extra={})=>({mode:'ground',velocity:V(0,0,0),clearance:0,...extra})
const scenes=[]
for(let i=0;i<4;i++)scenes.push({name:'pull'+i,steps:[{n:90,a:G({windup:true,sling:{pull:1,at:atFor('pull',i)}})}],ground:true,shots:[.99]})
for(let i=0;i<4;i++)scenes.push({name:'release'+i,steps:[
  {n:30,a:air({velocity:V(0,10,20)})},
  {n:16,a:air({mode:'jump',move:'launch',velocity:V(0,26,36),sling:{pull:0,at:atFor('release',i)},releaseQuality:1,releaseRise:26})}],shots:[.99]})
for(let i=0;i<3;i++)scenes.push({name:'gain'+i,steps:[
  {n:30,a:air({velocity:V(0,10,20)})},
  {n:30,a:air({mode:'jump',move:'launch',velocity:V(0,26,36),sling:{pull:0,at:atFor('gain',i)},releaseQuality:1,releaseRise:26})}],shots:[.99]})

const cells=[]
for(const {name,steps,ground,shots} of scenes){
  const m=await own(), one={}, s={x:0,y:ground?0:200,z:0,yaw:0,pace:0,action:one}
  let t=0,n=0,first=true
  const total=steps.reduce((a,p)=>a+p.n,0), wanted=shots.map(f=>Math.min(total-1,Math.floor(f*total)))
  for(const p of steps)for(let i=0;i<p.n;i++,n++){
    t+=dt
    const a=air({...p.a,age:i*dt,moveAge:i*dt})
    s.x+=a.velocity.x*dt;s.z+=a.velocity.z*dt;if(!ground)s.y+=a.velocity.y*dt
    s.pace=Math.hypot(a.velocity.x,a.velocity.z)
    s.action=Object.assign(one,a); m.frame(s,t,dt,first); first=false
    if(wanted.includes(n))cells.push({label:name,snap:snapshot(m,V(s.x,s.y,s.z)),ground})
  }
}
await sheet(cells,'out/posebook/sling_styles.png')
console.log('cells',cells.length)
