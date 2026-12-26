// The swallow — the tenth swing family — on the real rig: laid out
// face-down under the line, chest pressed forward into a hollow, the wing
// thrown ahead of the shoulder, the legs streaming long together behind
// with the toes pointed. The take is pinned the way the capture build pins
// it (?take=9, read once at import), because the plain seeded chooser
// draws whatever the stream gives. The bands were measured off the drawn
// rig (scripts/probe_new_takes.mjs --swallow): the knees stay near
// straight through the hold, the feet stay together, the wing hand travels
// AHEAD of its shoulder (the swan's hands trail behind — this is the read
// that separates the two arches), the elbows stay soft, the hip→head axis
// lies clearly off vertical (the plumb hangs at 4°, the swallow lies at
// 18-31°), and every frame of the swing, the release and the dive finite.
globalThis.__TEST__=true
globalThis.location={search:'?take=9&vary=.75'}
const {Bone,Group,Vector2,Vector3,Vector4}=await import('three')
const {movement}=await import('../src/player/movement.js')
const {tree}=await import('../src/crowd/rig-layout.js')
const {repertoire}=await import('../src/player/performance.js')

import test from 'node:test'
import assert from 'node:assert/strict'

const names=Object.keys(tree)
const D=180/Math.PI

function rig(){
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
  const feet=[new Vector3(),new Vector3()],eyes=new Vector3(),
    table={bones,bind:bones.map(b=>b.matrixWorld.clone())}
  const animate=movement({table,root,uniforms,feet,eyes})
  return {animate,root,bones}
}

const at=(bones,name)=>new Vector3().setFromMatrixPosition(bones.find(b=>b.name===name).matrixWorld)
function knee(bones,side){
  const thigh=at(bones,'upperleg'+side),k=at(bones,'lowerleg'+side),shin=at(bones,'foot'+side)
  const a=k.clone().sub(thigh).normalize(),b=shin.clone().sub(k).normalize()
  return Math.acos(Math.max(-1,Math.min(1,a.dot(b))))*D
}
function elbow(bones,side){
  const up=at(bones,'upperarm'+side),f=at(bones,'lowerarm'+side),h=at(bones,'hand'+side)
  const a=f.clone().sub(up).normalize(),b=h.clone().sub(f).normalize()
  return Math.acos(Math.max(-1,Math.min(1,a.dot(b))))*D
}
// The body's lay: the hip→head axis against straight up, in degrees.
function chestFromUp(bones){
  const hip=at(bones,'hip'),head=at(bones,'head')
  const a=head.clone().sub(hip).normalize()
  return Math.acos(Math.max(-1,Math.min(1,a.dot(new Vector3(0,1,0)))))*D
}
const spreadOf=bones=>at(bones,'foot_l').distanceTo(at(bones,'foot_r'))
// The wing: how far the leading hand travels ahead of its own shoulder,
// along the course (+z here). The swallow's wings lead; the swan's arms
// trail back, so this read separates the two arches.
const wingOf=bones=>Math.max(...['_l','_r'].map(s=>
  at(bones,'hand'+s).z-at(bones,'upperarm'+s).z))

// Hold a swing, let go, press the dive — every phase under the same pin.
const anchor=new Vector3(0,16,-6)
const {animate,root,bones}=rig()
const rows=[]
const base={dive:false,touchdown:Infinity,clearance:150,impact:0,windup:false,
  hand:1,anchor,tension:1.6,catchAge:Infinity,catchSpeed:70,hoist:null,holdDist:0,
  releaseQuality:0,releaseRise:0,runWall:null,wall:null,sample:null,grade:null,
  support:null,beam:null,water:null,gliding:false,trickGate:false,wetTouch:false,move:null,moveAge:0}
for(let f=0;f<150;f++){
  const t=f/60
  const phase=f<72?'swing':f<86?'air':'dive'
  const action={...base,mode:phase==='swing'?'swing':'air',age:t,
    velocity:phase==='swing'?new Vector3(0,-2,14):phase==='air'?new Vector3(0,-6,16):new Vector3(0,-16,3),
    dive:phase==='dive',anchor:phase==='swing'?anchor:null,
    clearance:phase==='swing'?40:80,touchdown:Infinity}
  root.position.set(0,0,0);root.rotation.y=0
  animate(t,1/60,14,f===0,action)
  root.updateMatrixWorld(true)
  rows.push({f,phase,knees:[knee(bones,'_l'),knee(bones,'_r')],
    elbows:[elbow(bones,'_l'),elbow(bones,'_r')],spread:spreadOf(bones),
    chest:chestFromUp(bones),wing:wingOf(bones),
    finite:bones.every(b=>b.quaternion.toArray().concat(b.position.toArray()).every(Number.isFinite))})
}

test('the take pin reaches the chooser: every draw is the tenth family',()=>{
  const beat=repertoire()
  let t=0
  for(let i=0;i<40;i++){
    t+=.3
    const b=beat(t,.016,8,false,{mode:'swing',age:.2,hand:i%2?1:-1,
      anchor:{x:0,y:40,z:10},tension:.8,velocity:{x:0,y:-4,z:16}})
    assert.equal(b.style,9,'the pin holds over redraws')
  }
})

test('every frame of the swallow cycle stays finite',()=>{
  assert.ok(rows.every(r=>r.finite),'swing, release and dive all finite')
})

test('the swallow lays out face-down: legs long together, the wing ahead, elbows soft, the axis off vertical',()=>{
  const hold=rows.filter(r=>r.phase==='swing'&&r.f>=36&&r.f<=70)
  assert.ok(hold.length>=20,'the hold was sampled')
  assert.ok(Math.max(...hold.map(r=>Math.max(...r.knees)))<30,
    'the legs stream long: '+Math.max(...hold.map(r=>Math.max(...r.knees))).toFixed(1))
  assert.ok(Math.max(...hold.map(r=>r.spread))<.5,
    'the legs stream together: '+Math.max(...hold.map(r=>r.spread)).toFixed(2))
  assert.ok(Math.min(...hold.map(r=>r.wing))>.05,
    'the wing hand leads the shoulder: '+Math.min(...hold.map(r=>r.wing)).toFixed(2))
  assert.ok(Math.min(...hold.map(r=>r.chest))>=12 && Math.max(...hold.map(r=>r.chest))<40,
    'the body lies off vertical: '+Math.min(...hold.map(r=>r.chest)).toFixed(1)+
    '..'+Math.max(...hold.map(r=>r.chest)).toFixed(1))
  assert.ok(Math.max(...hold.map(r=>Math.max(...r.elbows)))<30,
    'the wings hold soft: '+Math.max(...hold.map(r=>Math.max(...r.elbows))).toFixed(1))
})

test('the swallow dive keeps the lead leg long while the fall pitches',()=>{
  const dive=rows.filter(r=>r.phase==='dive'&&r.f>=92)
  assert.ok(dive.length>=10,'the dive was sampled')
  assert.ok(Math.max(...dive.map(r=>Math.min(...r.knees)))<45,
    'the lead leg stays long: '+Math.max(...dive.map(r=>Math.min(...r.knees))).toFixed(1))
})
