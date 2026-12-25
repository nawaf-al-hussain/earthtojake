// The catch's third envelope: the pelvis. The hips fold under the line's
// check ahead of the spine's own spring, and are open again while the
// torso still carries the catch — the waist hands the tuck down to the
// trailing legs. Thresholds are grounded against an A/B of the envelope
// itself (scripts/probe_catch.mjs, with the pelvis term zeroed): the
// early waist separation only clears these bars with the pelvis folding.
import test from 'node:test'
import assert from 'node:assert/strict'
import {Bone,Euler,Group,Vector2,Vector3,Vector4} from 'three'
import {movement} from '../src/player/movement.js'
import {hairSpring} from '../src/player/hair.js'
import {poseHold} from '../src/player/cadence.js'
import {director} from '../src/player/phases.js'
import {tree} from '../src/crowd/rig-layout.js'

const names=Object.keys(tree)

// The player's own frame (player/index.js) on bones of its own: the same
// harness the glide-pose and catch-trail tests use.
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
const finite=bones=>bones.every(b=>b.quaternion.toArray().concat(b.position.toArray())
  .every(Number.isFinite))
const D=180/Math.PI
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
// One pass down the caught swing at a given arrest speed.
function pass(catchSpeed,see,frames=110){
  const mine=own(),s={x:0,y:40,z:0,yaw:0,pace:0,action:swing(catchSpeed)}
  let t=0
  for(let f=0;f<frames;f++){
    t+=1/60
    s.action.age+=1/60
    s.action.catchAge=.02+t
    s.z+=s.action.velocity.z/60
    mine.frame(s,t,1/60,f===0)
    see(Math.round(t*1000),mine.bones)
  }
}
// Keys are frame timestamps in ms; a mark finds its nearest frame.
const near=(map,ms)=>{
  let best=null,bd=1e9
  for(const k of map.keys()){const d=Math.abs(k-ms);if(d<bd){bd=d;best=k}}
  return map.get(best)
}

test('the pelvis folds under the check ahead of the spine',()=>{
  const caught=new Map(),plain=new Map()
  pass(95,(k,bones)=>caught.set(k,{waist:waist(bones),hip:hipPitch(bones),bones}))
  pass(20,(k,bones)=>plain.set(k,{waist:waist(bones),hip:hipPitch(bones)}))
  const diff=(map,t,field)=>near(map,t*1000)[field]-near(plain,t*1000)[field]
  // At the check the pelvis-spine separation carries the pelvis fold.
  const earlyWaist=diff(caught,.05,'waist'),earlyHip=diff(caught,.05,'hip')
  assert(earlyWaist>=58,'the waist speaks at the check: '+earlyWaist.toFixed(1))
  assert(earlyHip>=49,'the hip carries it: '+earlyHip.toFixed(1))
  assert(diff(caught,.25,'waist')>=41,'still folded at .25 s: '+diff(caught,.25,'waist').toFixed(1))
  assert.ok(finite(near(caught,700).bones),'finite through the pass')
})

test('the pelvis opens again before the torso stops carrying, and before the legs let go',()=>{
  const caught=new Map(),plain=new Map()
  pass(95,(k,bones)=>caught.set(k,{waist:waist(bones),hip:hipPitch(bones),knee:kneeDev(bones,-1)}))
  pass(20,(k,bones)=>plain.set(k,{waist:waist(bones),hip:hipPitch(bones),knee:kneeDev(bones,-1)}))
  const diff=(t,field)=>near(caught,t*1000)[field]-near(plain,t*1000)[field]
  // At .45 s the pelvis fold is gone while the torso still leans into
  // the catch.
  assert(diff(.45,'waist')<=6,'the pelvis has handed off by .45 s: '+diff(.45,'waist').toFixed(1))
  assert(diff(.45,'hip')>=15,'the torso still carries it: '+diff(.45,'hip').toFixed(1))
  // At .7 s the waist is the plain swing's again and the knee is not.
  assert(Math.abs(diff(.7,'waist'))<2,'the waist is done: '+diff(.7,'waist').toFixed(1))
  assert(diff(.7,'knee')>=8,'the legs are still checked: '+diff(.7,'knee').toFixed(1))
  assert(Math.abs(diff(1.5,'waist'))<.5,'nothing lingers: '+diff(1.5,'waist').toFixed(1))
})

test('a slow catch never folds the pelvis',()=>{
  const one=new Map(),two=new Map()
  pass(20,(k,bones)=>one.set(k,waist(bones)))
  pass(20,(k,bones)=>two.set(k,waist(bones)))
  for(const m of [.15,.35,.55,.7]){
    const d=near(one,m*1000)-near(two,m*1000)
    assert(Math.abs(d)<1.5,'no pelvis fold at '+m+' s: '+d.toFixed(2))
  }
})
