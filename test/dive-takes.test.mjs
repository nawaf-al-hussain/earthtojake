// The dive's default read under the feel restoration: the owner's ladder
// verdict (swing-t2 is the last build whose dive reads like the original's)
// gates the fork's dive layers behind the ?ab=damaged pin, so on the default
// path a fresh press of the dive draws the flavor's own body — the commit
// sweep keeps its hand off it — and the dive row is the verdict build's
// birth row: seven slots, styles 0-6, every one reachable, never the one
// just drawn. Round 17's own contract (the commit and the retuned row) is
// pinned whole, behind its pin, in test/dive-commit.test.mjs.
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
// fall both ways, so the press and the passive fall measure against each
// other. The swing phase is the identical script in both runs.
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

test('the press draws the flavor\'s own body: no commit sweep on the default path',()=>{
  // The commit's own signature was the lead hand riding .19 above the
  // shoulder line inside the first act; with the gate at its default the
  // fresh press never sweeps the arm up the line — the compass flavor
  // (pinned above) keeps its arms pressed low and long.
  const window=powered.filter(r=>r.f>=92&&r.f<=98)
  assert.ok(Math.max(...window.map(r=>r.lead))<=-.02,
    'the press never takes the lead line: '+Math.max(...window.map(r=>r.lead)).toFixed(3))
  assert.ok(Math.min(...window.map(r=>r.spread))>1.05,
    'the compass split survives the press: '+Math.min(...window.map(r=>r.spread)).toFixed(2))
})

test('every frame of the dive press and the passive fall stays finite',()=>{
  assert.ok(powered.every(r=>r.finite),'the dive press is finite')
  assert.ok(passive.every(r=>r.finite),'the passive fold is finite')
})

test('the birth row: seven slots, all reachable, never the one just drawn',async()=>{
  // The chooser above is pinned to the compass (?take=12); the row is
  // judged unpinned, on its own seeded stream.
  globalThis.location={search:''}
  const {repertoire:unpinned}=await import('../src/player/performance.js?row-restored')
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
  for(const s of [0,1,2,3,4,5,6])
    assert.ok((counts[s]??0)>0,'the verdict build\'s flavor '+s+' stays reachable')
  for(const s of [7,8,9,10,11,12,13])
    assert.equal(counts[s]??0,0,'the fork\'s flavor '+s+' stays behind the pin')
  assert.equal(order.filter((s,i)=>i&&s===order[i-1]).length,0,
    'no immediate repeat across fresh presses')
})
