// The compass — the thirteenth swing family — on the real rig: the legs
// split wide to both sides from the hips, the sideways spread no flight
// family holds (every family's hold keeps its feet within 0.61 m of each
// other — the helix's stagger is the widest — and the compass opens past
// 1.4). The two straight lines draw about the hips' hinge with the knees
// near straight and the toes pointed; the chest lays square to the course
// like the face-up arches — no roll (the anti-sail read: the sail's
// shoulders never close below 0.17 m of stack, the compass's never open
// past 0.13) and no wound twist (the anti-helix read: the helix's
// shoulders split fore-aft at ≥0.13 m, the compass's stay within 0.03);
// the legs stream together fore-aft and both arms press low along the
// body. The take is pinned the way the capture build pins it (?take=12,
// read once at import), because the plain seeded chooser draws whatever
// the stream gives. The bands were measured off the drawn rig
// (scripts/probe_new_takes.mjs --compass). The plunge holds the split
// wide into the steep fall (the dive is authored in acrobat.js's plunge,
// a compass flag beside the plumb's and the swan's); the long fall then
// hands the body to the descent pose, the same universal shape every
// family ends its deep dives in.
globalThis.__TEST__=true
globalThis.location={search:'?take=12&vary=.75'}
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
// The square reads: the shoulders neither stacked one over the other (the
// sail's world-frame roll) nor split along the course (the helix's wound
// twist) — the compass's body lies square, its split living in the legs.
const stackOf=bones=>Math.abs(at(bones,'upperarm_l').y-at(bones,'upperarm_r').y)
const staggerOf=bones=>Math.abs(at(bones,'foot_l').z-at(bones,'foot_r').z)
const shouldersOf=bones=>Math.abs(at(bones,'upperarm_l').z-at(bones,'upperarm_r').z)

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
    chest:chestFromUp(bones),stack:stackOf(bones),stagger:staggerOf(bones),
    shoulders:shouldersOf(bones),
    finite:bones.every(b=>b.quaternion.toArray().concat(b.position.toArray()).every(Number.isFinite))})
}

test('the take pin reaches the chooser: every draw is the thirteenth family',()=>{
  const beat=repertoire()
  let t=0
  for(let i=0;i<40;i++){
    t+=.3
    const b=beat(t,.016,8,false,{mode:'swing',age:.2,hand:i%2?1:-1,
      anchor:{x:0,y:40,z:10},tension:.8,velocity:{x:0,y:-4,z:16}})
    assert.equal(b.style,12,'the pin holds over redraws')
  }
})

test('every frame of the compass cycle stays finite',()=>{
  assert.ok(rows.every(r=>r.finite),'swing, release and dive all finite')
})

test('the compass opens the split: feet wide apart, legs together fore-aft, knees near straight',()=>{
  const hold=rows.filter(r=>r.phase==='swing'&&r.f>=36&&r.f<=70)
  assert.ok(hold.length>=20,'the hold was sampled')
  assert.ok(Math.min(...hold.map(r=>r.spread))>1.3,
    'the feet split wide apart: '+Math.min(...hold.map(r=>r.spread)).toFixed(2)+
    ' — no other family opens past 0.61')
  assert.ok(Math.max(...hold.map(r=>r.stagger))<.18,
    'the legs stream together fore-aft: '+Math.max(...hold.map(r=>r.stagger)).toFixed(2)+
    ' — the anti-helix read, the helix never closing below .21')
  assert.ok(Math.max(...hold.map(r=>Math.max(...r.knees)))<30,
    'the knees stay near straight: '+Math.max(...hold.map(r=>Math.max(...r.knees))).toFixed(1))
  assert.ok(Math.max(...hold.map(r=>Math.max(...r.elbows)))<26,
    'both arms press low and long: '+Math.max(...hold.map(r=>Math.max(...r.elbows))).toFixed(1))
  assert.ok(Math.min(...hold.map(r=>r.chest))>=15 && Math.max(...hold.map(r=>r.chest))<30,
    'the chest lays square like the arches: '+Math.min(...hold.map(r=>r.chest)).toFixed(1)+
    '..'+Math.max(...hold.map(r=>r.chest)).toFixed(1))
})

test('the compass body lies square: no roll, no wound twist',()=>{
  const hold=rows.filter(r=>r.phase==='swing'&&r.f>=36&&r.f<=70)
  assert.ok(Math.max(...hold.map(r=>r.stack))<=.13,
    'the shoulders never stack (the anti-sail read, the sail never closing below .17): '+
    Math.max(...hold.map(r=>r.stack)).toFixed(2))
  assert.ok(Math.max(...hold.map(r=>r.shoulders))<=.06,
    'the shoulders never wound fore-aft (the anti-helix read, the helix never closing below .13): '+
    Math.max(...hold.map(r=>r.shoulders)).toFixed(2))
})

test('the plunge holds the split wide into the steep fall',()=>{
  const plunge=rows.filter(r=>r.phase==='dive'&&r.f>=88&&r.f<=100)
  assert.ok(plunge.length>=8,'the plunge was sampled')
  assert.ok(Math.min(...plunge.map(r=>r.spread))>1.05,
    'the split holds through the plunge: '+Math.min(...plunge.map(r=>r.spread)).toFixed(2))
  assert.ok(Math.max(...plunge.map(r=>r.stagger))<.15,
    'the split stays symmetric fore-aft: '+Math.max(...plunge.map(r=>r.stagger)).toFixed(2))
})
