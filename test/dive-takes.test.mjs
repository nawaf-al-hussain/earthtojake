// Round 17 — the dive as a signature, not a lottery. Two halves, both
// measured on the real rig through the shipped pipeline.
//
// The commit: a fresh press of the dive belongs to the fall before it
// belongs to a flavor. The chest crosses the line ahead of the hips, both
// arms sweep into the dive's own lead line (the fist-forward shape the
// spear flavor carries) and the eyes take the ground, eased over the first
// act of every powered dive — the same committed read at every ledge, on
// every flavor — and the body hands back to the flavor and the descent arc
// before the kite's plunge window opens. The passive fold keeps round 16's
// own read: no commit without a press.
//
// The row: the dive draw row's first retune since birth. The birth row was
// near-flat and its three unlisted slots drew 19% of presses into the
// flavor-less base pose — a dive that never committed to anything. The
// line flavors carry the button now and the generics are spices.
globalThis.__TEST__=true
globalThis.location={search:'?take=12&vary=.75'}
const {Bone,Group,Vector2,Vector3,Vector4}=await import('three')
const {movement}=await import('../src/player/movement.js')
const {tree}=await import('../src/crowd/rig-layout.js')
const {repertoire}=await import('../src/player/performance.js')

import test from 'node:test'
import assert from 'node:assert/strict'

const names=Object.keys(tree)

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
const spreadOf=bones=>at(bones,'foot_l').distanceTo(at(bones,'foot_r'))

const anchor=new Vector3(0,16,-6)
const base={dive:false,touchdown:Infinity,clearance:150,impact:0,windup:false,
  hand:1,anchor,tension:1.6,catchAge:Infinity,catchSpeed:70,hoist:null,holdDist:0,
  releaseQuality:0,releaseRise:0,runWall:null,wall:null,sample:null,grade:null,
  support:null,beam:null,water:null,gliding:false,trickGate:false,wetTouch:false,move:null,moveAge:0}

// Hold a swing, let go, press (or not press) the dive — the same scripted
// fall both ways, so the commit and its gate measure against each other.
function run(diveFlag,frames=130){
  const {animate,root,bones}=rig()
  const rows=[]
  for(let f=0;f<frames;f++){
    const t=f/60
    const phase=f<72?'swing':f<86?'air':'dive'
    const action={...base,mode:phase==='swing'?'swing':'air',age:t,
      velocity:phase==='swing'?new Vector3(0,-2,14):phase==='air'?new Vector3(0,-6,16):new Vector3(0,diveFlag?-16:-40,3),
      dive:phase==='dive'&&diveFlag,anchor:phase==='swing'?anchor:null,
      clearance:phase==='swing'?40:80,touchdown:Infinity}
    root.position.set(0,0,0);root.rotation.y=0
    animate(t,1/60,14,f===0,action)
    root.updateMatrixWorld(true)
    const hip=at(bones,'hip'),head=at(bones,'head')
    const axis=head.clone().sub(hip).normalize()
    const proj=name=>at(bones,name).sub(hip).dot(axis)
    const shoulder=Math.max(proj('upperarm_l'),proj('upperarm_r'))
    rows.push({f,phase,
      lead:Math.max(proj('hand_l'),proj('hand_r'))-shoulder,
      spread:spreadOf(bones),
      finite:bones.every(b=>b.quaternion.toArray().concat(b.position.toArray()).every(Number.isFinite))})
  }
  return rows
}

const powered=run(true), passive=run(false)

test('the press commits: the lead arm takes the line inside the first act',()=>{
  const peak=powered.filter(r=>r.f>=92&&r.f<=98)
  assert.ok(peak.length>=5,'the commit was sampled')
  assert.ok(Math.max(...peak.map(r=>r.lead))>=.19,
    'the lead hand rides above the shoulder line at the commit: '+
    Math.max(...peak.map(r=>r.lead)).toFixed(3))
  assert.ok(Math.min(...peak.map(r=>r.spread))>1.05,
    'the compass split survives the commit: '+Math.min(...peak.map(r=>r.spread)).toFixed(2))
})

test('the commit hands the body back before the plunge window',()=>{
  const after=powered.filter(r=>r.f>=102&&r.f<=104)
  assert.ok(Math.max(...after.map(r=>r.lead))<=.12,
    'the flavor and the arc own the body again by diveAge .3: '+
    Math.max(...after.map(r=>r.lead)).toFixed(3))
})

test('no press, no commit: the passive fold keeps its own read',()=>{
  const window=passive.filter(r=>r.f>=92&&r.f<=98)
  assert.ok(Math.max(...window.map(r=>r.lead))<=-.05,
    'the passive fall never sweeps the lead arm up the line: '+
    Math.max(...window.map(r=>r.lead)).toFixed(3))
  const poweredPeak=Math.max(...powered.filter(r=>r.f>=92&&r.f<=98).map(r=>r.lead))
  assert.ok(poweredPeak-(-.139)>=.25,
    'the commit is a press away, not part of the fall: '+(poweredPeak+0.139).toFixed(3))
})

test('every frame of the committed dive and the passive fold stays finite',()=>{
  assert.ok(powered.every(r=>r.finite),'the committed dive is finite')
  assert.ok(passive.every(r=>r.finite),'the passive fold is finite')
})

test('the row carries the line flavors and the generics are spices',async()=>{
  // The chooser above is pinned to the compass (?take=12); the row is
  // judged unpinned, on its own seeded stream.
  globalThis.location={search:''}
  const {repertoire:unpinned}=await import('../src/player/performance.js?row')
  const beat=unpinned()
  const counts={},order=[]
  let t=10,pressed=false
  for(let i=0;i<400;i++){
    t+=.1;pressed=!pressed
    const b=beat(t,.1,8,false,{mode:'air',age:t,dive:pressed,
      velocity:{x:0,y:-16,z:3},clearance:80,touchdown:Infinity})
    if(pressed){counts[b.style]=(counts[b.style]??0)+1;order.push(b.style)}
  }
  const total=order.length
  assert.ok(total>=150,'the draws were sampled: '+total)
  const unlisted=(counts[9]??0)+(counts[10]??0)+(counts[11]??0)
  assert.ok(unlisted/total<=.12,
    'the flavor-less generics stay spices: '+(unlisted/total*100).toFixed(1)+'%')
  const line=(counts[0]??0)+(counts[5]??0)+(counts[7]??0)+(counts[12]??0)+(counts[13]??0)
  assert.ok(line/total>=.4,
    'the line flavors carry the button: '+(line/total*100).toFixed(1)+'%')
  for(const s of [0,1,2,3,4,5,6,7,8,12,13])
    assert.ok((counts[s]??0)>0,'flavor '+s+' stays reachable')
  assert.equal(order.filter((s,i)=>i&&s===order[i-1]).length,0,
    'no immediate repeat across fresh presses')
})
