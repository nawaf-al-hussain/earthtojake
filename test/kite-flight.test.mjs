// The kite — the fourteenth swing family — on the real rig: the free arm
// raised wide out of the shoulder line, the one hold that lifts the wrist
// well past it. Every family's hold keeps its free wrist at or below the
// shoulder line (measured across all thirteen: the turning's reach is the
// highest at 24.1°, every arch hangs −15° to −24°, the swallow's level
// wing rides 0°) — the kite opens past 29° and stays there through the
// sway. The legs stream long together behind with the toes pointed and
// the knees near straight; the chest lays square to the course face-down
// — no roll (the anti-sail read) and no wound twist (the anti-helix
// read); the elbow near straight. The dive holds the wide line into the
// steep fall (a kite flag beside the plumb's, the swan's and the
// compass's in acrobat.js's plunge) before the universal descent takes
// the long fall. The take is pinned the way the capture build pins it
// (?take=13, read once at import). The bands were measured off the drawn
// rig (scripts/probe_new_takes.mjs --kite). The air between lines belongs
// to the coast arc's own follow-through, so no family band is pinned
// there — the same choice the compass made.
globalThis.__TEST__=true
globalThis.location={search:'?take=13&vary=.75'}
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
// twist).
const stackOf=bones=>Math.abs(at(bones,'upperarm_l').y-at(bones,'upperarm_r').y)
const staggerOf=bones=>Math.abs(at(bones,'foot_l').z-at(bones,'foot_r').z)
const shouldersOf=bones=>Math.abs(at(bones,'upperarm_l').z-at(bones,'upperarm_r').z)
// The kite's own read: the free wrist's elevation off the body's own
// shoulder line, in degrees. The free wrist is the one farther from the
// anchor — the grip wrist rides the line for every family, and its
// offset is the body's own tilt, not the pose. The frame comes from the
// rig: chest at the shoulders' midpoint, up along hip→head, sideways
// along the shoulder line itself, so the body's lay never skews it.
const anchorPoint=new Vector3(0,16,-6)
function wristReads(bones){
  const chest=at(bones,'upperarm_l').clone().add(at(bones,'upperarm_r')).multiplyScalar(.5)
  const wl=at(bones,'hand_l'),wr=at(bones,'hand_r')
  const free=wl.distanceTo(anchorPoint)>wr.distanceTo(anchorPoint)?wl:wr
  const up=new Vector3().subVectors(at(bones,'head'),at(bones,'hip')).normalize()
  const lat=new Vector3().subVectors(at(bones,'upperarm_r'),at(bones,'upperarm_l')).normalize()
  const rel=free.clone().sub(chest)
  const alongUp=rel.dot(up)
  return {elevation:Math.asin(Math.max(-1,Math.min(1,alongUp/rel.length())))*D,
    rise:alongUp,breadth:Math.abs(rel.dot(lat))}
}

// Hold a swing, let go, ride the release, press the dive — every phase
// under the same pin. The air runs long (the release flourish owns its
// first .46s; no family band is pinned there), the dive follows.
const anchor=new Vector3(0,16,-6)
const {animate,root,bones}=rig()
const rows=[]
const base={dive:false,touchdown:Infinity,clearance:150,impact:0,windup:false,
  hand:1,anchor,tension:1.6,catchAge:Infinity,catchSpeed:70,hoist:null,holdDist:0,
  releaseQuality:0,releaseRise:0,runWall:null,wall:null,sample:null,grade:null,
  support:null,beam:null,water:null,gliding:false,trickGate:false,wetTouch:false,move:null,moveAge:0}
for(let f=0;f<150;f++){
  const t=f/60
  const phase=f<72?'swing':f<108?'air':'dive'
  const action={...base,mode:phase==='swing'?'swing':'air',age:t,
    velocity:phase==='swing'?new Vector3(0,-2,14):phase==='air'?new Vector3(0,-6,16):new Vector3(0,-16,3),
    dive:phase==='dive',anchor:phase==='swing'?anchor:null,
    clearance:phase==='swing'?40:80,touchdown:Infinity}
  root.position.set(0,0,0);root.rotation.y=0
  animate(t,1/60,14,f===0,action)
  root.updateMatrixWorld(true)
  const reads=wristReads(bones)
  rows.push({f,phase,knees:[knee(bones,'_l'),knee(bones,'_r')],
    elbows:[elbow(bones,'_l'),elbow(bones,'_r')],spread:spreadOf(bones),
    chest:chestFromUp(bones),stack:stackOf(bones),stagger:staggerOf(bones),
    shoulders:shouldersOf(bones),hands:at(bones,'hand_l').distanceTo(at(bones,'hand_r')),
    elevation:reads.elevation,rise:reads.rise,breadth:reads.breadth,
    finite:bones.every(b=>b.quaternion.toArray().concat(b.position.toArray()).every(Number.isFinite))})
}

test('the take pin reaches the chooser: every draw is the fourteenth family',()=>{
  const beat=repertoire()
  let t=0
  for(let i=0;i<40;i++){
    t+=.3
    const b=beat(t,.016,8,false,{mode:'swing',age:.2,hand:i%2?1:-1,
      anchor:{x:0,y:40,z:10},tension:.8,velocity:{x:0,y:-4,z:16}})
    assert.equal(b.style,13,'the pin holds over redraws')
  }
})

test('every frame of the kite cycle stays finite',()=>{
  assert.ok(rows.every(r=>r.finite),'swing, release and dive all finite')
})

test('the kite raises its wing: the free wrist clears the shoulder line as no family does',()=>{
  const hold=rows.filter(r=>r.phase==='swing'&&r.f>=36&&r.f<=70)
  assert.ok(hold.length>=20,'the hold was sampled')
  assert.ok(Math.min(...hold.map(r=>r.elevation))>27,
    'the free arm rides past 27° above the shoulder line: '+
    Math.min(...hold.map(r=>r.elevation)).toFixed(1)+
    ' — no other family holds past 24.1 (the turning\'s reach), the arches hang −15° to −24°')
  assert.ok(Math.min(...hold.map(r=>r.rise))>.28,
    'the wrist sits clear of the shoulders: '+Math.min(...hold.map(r=>r.rise)).toFixed(2)+' m above the body\'s up')
  assert.ok(Math.max(...hold.map(r=>Math.max(...r.elbows)))<16,
    'the wing holds near straight: '+Math.max(...hold.map(r=>Math.max(...r.elbows))).toFixed(1))
})

test('the kite body stays square and long: legs together, knees near straight, chest face-down',()=>{
  const hold=rows.filter(r=>r.phase==='swing'&&r.f>=36&&r.f<=70)
  assert.ok(Math.max(...hold.map(r=>r.spread))<.42,
    'the legs stream together: '+Math.max(...hold.map(r=>r.spread)).toFixed(2)+
    ' — the compass owns the split, this family keeps its feet')
  assert.ok(Math.max(...hold.map(r=>r.stagger))<.15,
    'the legs stream together fore-aft: '+Math.max(...hold.map(r=>r.stagger)).toFixed(2))
  assert.ok(Math.max(...hold.map(r=>Math.max(...r.knees)))<22,
    'the knees stay near straight: '+Math.max(...hold.map(r=>Math.max(...r.knees))).toFixed(1))
  assert.ok(Math.min(...hold.map(r=>r.chest))>=12 && Math.max(...hold.map(r=>r.chest))<28,
    'the chest lays square face-down like the arches: '+Math.min(...hold.map(r=>r.chest)).toFixed(1)+
    '..'+Math.max(...hold.map(r=>r.chest)).toFixed(1))
  assert.ok(Math.max(...hold.map(r=>r.stack))<=.12,
    'the shoulders never stack (the anti-sail read, the sail never closing below .17): '+
    Math.max(...hold.map(r=>r.stack)).toFixed(2))
  assert.ok(Math.max(...hold.map(r=>r.shoulders))<=.05,
    'the shoulders never wound fore-aft (the anti-helix read, the helix never closing below .13): '+
    Math.max(...hold.map(r=>r.shoulders)).toFixed(2))
})

test('the plunge holds the wide line into the steep fall, the body laying deeper',()=>{
  const plunge=rows.filter(r=>r.phase==='dive'&&r.f>=110&&r.f<=118)
  assert.ok(plunge.length>=6,'the plunge was sampled')
  assert.ok(Math.min(...plunge.map(r=>r.hands))>1.27,
    'the wide line holds through the plunge: '+Math.min(...plunge.map(r=>r.hands)).toFixed(2))
  assert.ok(Math.max(...plunge.map(r=>Math.min(...r.knees)))<35,
    'the lead leg stays long into the fall: '+Math.max(...plunge.map(r=>Math.min(...r.knees))).toFixed(1))
  assert.ok(Math.max(...plunge.map(r=>r.spread))<.65,
    'the legs keep their together line: '+Math.max(...plunge.map(r=>r.spread)).toFixed(2))
  assert.ok(Math.max(...plunge.map(r=>r.stack))<=.06,
    'the shoulders stay square into the fall: '+Math.max(...plunge.map(r=>r.stack)).toFixed(2))
})
