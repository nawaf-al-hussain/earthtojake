// The air-trick gate: who asks for a flourish. The module's own semantics
// (hold follows the finger, the toggles latch, maintain survives the
// spend), the setting's persistence, and the chooser itself driven in the
// headless solvers: auto keeps the release's own grading, a closed gate
// holds the whole vocabulary back, an open gate answers.
import test from 'node:test'
import assert from 'node:assert/strict'
import {Bone,Group,Vector2,Vector3,Vector4} from 'three'
import {movement} from '../src/player/movement.js'
import {hairSpring} from '../src/player/hair.js'
import {poseHold} from '../src/player/cadence.js'
import {director} from '../src/player/phases.js'
import {tree} from '../src/crowd/rig-layout.js'
import {key,release,cycle,get,open,spends,consume,auto} from '../src/player/trickGate.js'

test('the gate answers by its mode: hold by the finger, the toggles by the latch',()=>{
  while(get()!=='auto')cycle()
  assert.equal(get(),'auto')
  assert.equal(auto(),true,'auto is the default')
  // Auto never asks on its own, and a key does nothing to it.
  assert.equal(open(),false)
  key(true); assert.equal(open(),false,'a press means nothing in auto')
  key(false)

  cycle(); assert.equal(get(),'hold')
  assert.equal(open(),false,'the key starts up')
  key(true,true,'blocked press does not hold')
  key(true); assert.equal(open(),true,'held')
  key(false); assert.equal(open(),false,'released')
  key(true)
  cycle(); assert.equal(get(),'toggle-clear'); assert.equal(open(),false,'a latch is not kept into hold')

  key(true); assert.equal(open(),true,'a tap arms it')
  key(false); assert.equal(open(),true,'the latch outlives the finger')
  consume(); assert.equal(open(),false,'the latch spends itself')
  key(true,false,true); assert.equal(open(),false,'a repeat is not a fresh press')
  key(true); assert.equal(open(),true,'armed again')

  cycle(); assert.equal(get(),'toggle-maintain')
  assert.equal(open(),true,'the latch carries into maintain')
  key(true); assert.equal(open(),false,'a tap untoggles it')
  key(true); assert.equal(open(),true,'and back on')
  consume(); assert.equal(open(),true,'the maintain latch survives the spend')

  cycle(); assert.equal(get(),'auto')
  assert.equal(open(),false,'leaving for auto clears the latch')
})

test('the gate remembers its setting across a reload',async()=>{
  const store={}
  globalThis.localStorage={getItem:k=>store[k]??null,setItem:(k,v)=>{store[k]=String(v)},removeItem:k=>{delete store[k]}}
  try{
    const fresh=await import('../src/player/trickGate.js?fresh=1')
    assert.equal(fresh.get(),'auto','nothing saved yet')
    fresh.cycle()
    assert.equal(store['trick-mode'],'hold','the cycle saves')
    const again=await import('../src/player/trickGate.js?fresh=2')
    assert.equal(again.get(),'hold','a fresh page reads the saved mode')
  }finally{
    delete globalThis.localStorage
  }
})

// The player's own frame (player/index.js) on bones of its own: the same
// harness the glide-pose and catch tests use. `gate(action)` stands in for
// the fields makePlayer.update stamps on the local figure's view — a gate
// of null is a figure of the city, which sees no fields at all.
function own(gate=null){
  const root=new Group(),frame=new Group()
  root.add(frame)
  const bones=Object.keys(tree).map(name=>{const b=new Bone();b.name=name;return b})
  bones.forEach(b=>{
    const [parent,x,y,z]=tree[b.name]
    ;(parent?bones[namesOf(bones,parent)]:frame).add(b)
    b.position.set(x,y,z)
  })
  root.updateMatrixWorld(true)
  const u=v=>({value:v})
  const uniforms={time:u(0),look:u(new Vector4()),motion:u(new Vector4()),recognition:u(new Vector3()),
    curlLag:u(new Vector3()),damp:u(new Vector2(-1e4,0))}
  const feet=[new Vector3(),new Vector3()],eyes=new Vector3(),table={bones,bind:bones.map(b=>b.matrixWorld.clone())}
  const animate=movement({table,root,uniforms,feet,eyes})
  const follow=hairSpring(table,root),hold=poseHold(bones),direct=director()
  return {root,bones,frame(s,t,dt,reset){
    root.position.set(s.x,s.y,s.z);root.rotation.y=s.yaw
    const action=direct(s.action,dt,reset)
    if(gate&&action)gate(action)
    hold.restore()
    animate(t,dt,s.pace,reset,action)
    follow(dt,reset,uniforms.curlLag.value)
    if(hold.apply(t,dt,reset,action,feet.stunt))root.updateMatrixWorld(true)
    feet.stroke=0
  }}
}
const namesOf=(bones,name)=>bones.findIndex(b=>b.name===name)
const local=(eager,{spends=false,auto:isAuto=false}={})=>action=>{
  action.trickGate=true;action.trickEager=eager;action.trickSpends=spends;action.trickAuto=isAuto
}
const swing={mode:'swing',age:.5,hand:1,anchor:new Vector3(0,14,-6),tension:1,
  catchAge:Infinity,catchSpeed:0,velocity:new Vector3(0,-6,22),speed:22,touchdown:Infinity,
  clearance:150,impact:0,dive:false,wetTouch:false,move:null,moveAge:0,hoist:null,runWall:null,
  releaseQuality:0,releaseRise:0,sample:null,grade:null,support:null,beam:null,water:null,windup:false,holdDist:0}
// A release the chooser wants to answer: high, fast, clean air.
const air={mode:'air',age:0,hand:0,anchor:null,velocity:new Vector3(0,26,12),speed:30,
  releaseRise:30,releaseQuality:0,touchdown:Infinity,clearance:150,catchAge:Infinity,catchSpeed:0,
  impact:0,dive:false,wetTouch:false,move:null,moveAge:0,hoist:null,runWall:null,sample:null,
  grade:null,support:null,beam:null,water:null,windup:false,holdDist:0}
// The turn is laid over the finished pose by premultiplying the hip bone
// itself, so the flourish is read off the hip's own quaternion.
function releaseRun(gate){
  const mine=own(gate),s={x:0,y:40,z:0,yaw:0,pace:0,action:{...swing,anchor:swing.anchor.clone()}}
  const hip=mine.bones.find(b=>b.name==='hip').quaternion
  const hips=[]
  let t=0
  for(let f=0;f<24;f++){
    t+=1/60;s.action.age+=1/60
    mine.frame(s,t,1/60,f===0)
  }
  s.action={...air,velocity:air.velocity.clone()}
  for(let f=0;f<26;f++){
    t+=1/60;s.action.age+=1/60
    mine.frame(s,t,1/60,false)
    hips.push(hip.clone())
  }
  return hips
}

test('auto keeps the release its own grading; a shut gate holds the flourish back',()=>{
  // A figure of the city, and the same figure as the local player in
  // auto: both answer the release through the chooser's own grading.
  const crowd=releaseRun(null)
  const localAuto=releaseRun(local(false,{auto:true}))
  // Hold mode, the key up: the same release draws no flourish at all.
  const held=releaseRun(local(false))
  // Hold mode, the key down: it is answered, the same way.
  const eager=releaseRun(local(true))
  assert.equal(spends(),false,'the walkthrough left auto: nothing spends')
  const k=18 // about .3 s into the flight
  const off=hips=>hips[k].angleTo(crowd[k])*180/Math.PI
  assert(off(held)>60,'a shut gate draws no flourish: '+off(held).toFixed(0)+' degrees off the answered release')
  assert(off(localAuto)<.5,'auto stays the release\'s own: '+off(localAuto).toFixed(2))
  assert(off(eager)<.5,'an open gate answers the same release: '+off(eager).toFixed(2))
})
