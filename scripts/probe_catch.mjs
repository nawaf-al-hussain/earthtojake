// Probe the catch envelopes in the headless solvers: drive one long swing
// whose catch arrests (catchSpeed 95) against one that does not (20), and
// print the knee-bend deviation and hip pitch at matched catch ages. The
// differences between the two passes are what the envelopes draw.
import {Bone,Euler,Group,Vector2,Vector3,Vector4} from 'three'
import {movement} from '../src/player/movement.js'
import {hairSpring} from '../src/player/hair.js'
import {poseHold} from '../src/player/cadence.js'
import {director} from '../src/player/phases.js'
import {tree} from '../src/crowd/rig-layout.js'

const names=Object.keys(tree)
function own(){
  const root=new Group(),frame=new Group()
  root.add(frame)
  const bones=names.map(name=>{const b=new Bone();b.name=name;return b})
  bones.forEach(b=>{
    const [parent,x,y,z]=tree[b.name]
    ;(parent?bones[names.indexOf(parent)]:frame).add(b)
    b.position.set(x,y,z)
  })
  root.updateMatrixWorld(true)
  const u=v=>({value:v})
  const uniforms={time:u(0),look:u(new Vector4()),motion:u(new Vector4()),recognition:u(new Vector3()),
    curlLag:u(new Vector3()),damp:u(new Vector2(-1e4,0))}
  const feet=[new Vector3(),new Vector3()],eyes=new Vector3(),table={bones,bind:bones.map(b=>b.matrixWorld.clone())}
  const animate=movement({table,root,uniforms,feet,eyes})
  const follow=hairSpring(table,root),hold=poseHold(bones),direct=director()
  return {root,bones,feet,frame(s,t,dt,reset){
    root.position.set(s.x,s.y,s.z);root.rotation.y=s.yaw
    const action=direct(s.action,dt,reset)
    hold.restore()
    animate(t,dt,s.pace,reset,action)
    follow(dt,reset,uniforms.curlLag.value)
    if(hold.apply(t,dt,reset,action,feet.stunt))root.updateMatrixWorld(true)
    feet.stroke=0
  }}
}
const world=(bones,name)=>{
  const b=bones.find(x=>x.name===name)
  return new Vector3().setFromMatrixPosition(b.matrixWorld)
}
const D=180/Math.PI
// Bend at the knee: 180 minus the interior angle, so straight is 0.
const kneeDev=(bones,side)=>{
  const k=side>0?'_l':'_r'
  const hip=world(bones,'upperleg'+k),knee=world(bones,'lowerleg'+k),ankle=world(bones,'foot'+k)
  const a=hip.clone().sub(knee),b=ankle.clone().sub(knee)
  const interior=Math.acos(Math.max(-1,Math.min(1,a.dot(b)/(a.length()*b.length()))))
  return (Math.PI-interior)*D
}
const hipPitch=bones=>{
  const b=bones.find(x=>x.name==='hip')
  const e=new Euler().setFromQuaternion(b.quaternion,'YXZ')
  return e.x*D
}
// The waist: how far the pelvis is bent off the chest, in degrees.
const waist=bones=>{
  const hip=bones.find(x=>x.name==='hip'),chest=bones.find(x=>x.name==='spine_03')
  return hip.quaternion.angleTo(chest.quaternion)*D
}
const swing=catchSpeed=>({mode:'swing',age:0,hand:1,anchor:new Vector3(0,14,-6),tension:1.6,
  catchSpeed,catchAge:.02,velocity:new Vector3(0,-9,26),speed:27,touchdown:Infinity,clearance:150,
  impact:0,dive:false,wetTouch:false,move:null,moveAge:0,hoist:null,runWall:null,releaseQuality:0,
  releaseRise:0,sample:null,grade:null,support:null,beam:null,water:null,windup:false,holdDist:0})
function pass(catchSpeed,see){
  const mine=own(),s={x:0,y:40,z:0,yaw:0,pace:0,action:swing(catchSpeed)}
  let t=0
  for(let f=0;f<110;f++){
    t+=1/60
    s.action.age+=1/60
    s.action.catchAge=.02+t
    s.z+=s.action.velocity.z/60
    mine.frame(s,t,1/60,f===0)
    see(t,mine.bones)
  }
}
const marks=[.05,.15,.25,.35,.45,.55,.63,.7,.8,.9,.95,1.1,1.3,1.5]
const round=t=>Math.round(t*1000)
const seen=new Map()
pass(95,(t,bones)=>{seen.set(round(t),{on:kneeDev(bones,1),off:kneeDev(bones,-1),hip:hipPitch(bones),waist:waist(bones)})})
const base=new Map()
pass(20,(t,bones)=>{base.set(round(t),{on:kneeDev(bones,1),off:kneeDev(bones,-1),hip:hipPitch(bones),waist:waist(bones)})})
console.log('  t   kneeR catch/base/diff   hipP catch/base/diff   waist catch/base/diff')
for(const m of marks){
  const a=seen.get(round(m)),b=base.get(round(m))
  if(!a||!b)continue
  const f=(x,y)=>x.toFixed(1).padStart(7)+'/'+y.toFixed(1).padStart(6)
  console.log(m.toFixed(2).padStart(5),
    f(a.off,b.off),(a.off-b.off).toFixed(1).padStart(6),
    f(a.hip,b.hip),(a.hip-b.hip).toFixed(1).padStart(6),
    f(a.waist,b.waist),(a.waist-b.waist).toFixed(1).padStart(6))
}
