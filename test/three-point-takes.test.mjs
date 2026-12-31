// The three-point's two takes, drawn on the real rig. A hard, nearly
// stopped landing (impact 30, half a metre a second along the roof) is
// the 'three' stunt, and which take draws — the thrown-back arm or the
// braced bow — is the seeded beat variation at the touch tick. A plain
// fall draws .890 (the bow); a jump taken in between spends that draw
// and lands the thrown-back arm (.048). Both bands below were measured
// off the drawn rig (scripts/probe_new_takes.mjs); the seam between
// them is the test.
import test from 'node:test'
import assert from 'node:assert/strict'
import {Bone,Group,Vector2,Vector3,Vector4} from 'three'
import {movement} from '../src/player/movement.js'
import {tree} from '../src/crowd/rig-layout.js'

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
  return {animate,root,bones,feet}
}

const at=(bones,name)=>new Vector3().setFromMatrixPosition(bones.find(b=>b.name===name).matrixWorld)
function elbow(bones,side){
  const up=at(bones,'upperarm'+side),f=at(bones,'lowerarm'+side),h=at(bones,'hand'+side)
  const a=f.clone().sub(up).normalize(),b=h.clone().sub(f).normalize()
  return Math.acos(Math.max(-1,Math.min(1,a.dot(b))))*D
}
// The chest fold: the hip→head axis against straight up, in degrees.
function chestFromUp(bones){
  const hip=at(bones,'hip'),head=at(bones,'head')
  const a=head.clone().sub(hip).normalize()
  return Math.acos(Math.max(-1,Math.min(1,a.dot(new Vector3(0,1,0)))))*D
}

// One landing pass. `jumps` spends the first seeded draw on a jump taken
// in the air, which flips the touch-tick variation from the bow to the
// thrown-back arm. The rig is owned start to finish: the drivers latch
// their state, so passes never interleave.
function landing(jumps){
  const {animate,root,bones,feet}=rig()
  const landAt=jumps?9:3
  const modeOf=f=>f<landAt ? (jumps&&f>=3&&f<6 ? 'jump' : 'air') : 'land'
  const rows=[]
  for(let f=0;f<40;f++){
    const t=f/60
    const mode=modeOf(f)
    const air=mode!=='land'
    const action={mode,age:t,dive:false,touchdown:air?Infinity:.2,
      clearance:air?60:0,velocity:air?new Vector3(0,mode==='jump'?8:-12,0):new Vector3(0,0,0),
      impact:air?0:30,windup:false,move:null,moveAge:0,hand:0,anchor:null,tension:0,
      hoist:null,catchAge:Infinity,releaseQuality:0,releaseRise:0,runWall:null,wall:null,
      sample:null,grade:null,support:null,beam:null,gliding:false,trickGate:false,wetTouch:false}
    root.position.set(0,air?2-t*2:0,0);root.rotation.y=0
    animate(t,1/60,.5,f===0,action)
    root.updateMatrixWorld(true)
    rows.push({f,act:feet.act,hipY:at(bones,'hip').y,
      minFootY:Math.min(feet[0].y,feet[1].y),
      chest:chestFromUp(bones),
      hands:[at(bones,'hand_l').distanceTo(at(bones,'hip')),
             at(bones,'hand_r').distanceTo(at(bones,'hip'))],
      elbows:[elbow(bones,'_l'),elbow(bones,'_r')],
      finite:bones.every(b=>b.quaternion.toArray().concat(b.position.toArray()).every(Number.isFinite))})
  }
  return rows
}

const bow=landing(false),thrown=landing(true)
const window=(rows,from,to)=>rows.filter(r=>r.f>=from&&r.f<=to)

test('a hard stopped landing draws the three-point, feet and hip on the roof',()=>{
  // From the fourth frame after the touch: the landing blends in over 70 ms.
  for(const [rows,from] of [[bow,7],[thrown,13]]){
    const held=window(rows,from,26)
    assert.ok(held.every(r=>r.finite),'finite throughout')
    assert.ok(held.every(r=>r.act==='three'),'the stunt holds')
    assert.ok(held.every(r=>r.minFootY<.05),'a foot and a knee on the roof')
    assert.ok(held.every(r=>r.hipY>.4&&r.hipY<.52),'the hips sit deep: '+held[0].hipY.toFixed(2))
  }
})

test('the bow: the chest folds over the thigh and the forearm braces across',()=>{
  // The braced take folds the chest deeper and, once settled, pulls one
  // hand in across the front thigh.
  const held=window(bow,7,14)
  assert.ok(Math.min(...held.map(r=>r.chest))>=58,
    'the chest folds deep: '+Math.min(...held.map(r=>r.chest)).toFixed(1))
  const settled=window(bow,18,26)
  assert.ok(Math.min(...settled.map(r=>Math.min(...r.hands)))<=.65,
    'the forearm braces in: '+Math.min(...settled.map(r=>Math.min(...r.hands))).toFixed(2))
  assert.ok(Math.max(...settled.map(r=>Math.max(...r.elbows)))>=38,
    'the brace bends the elbow: '+Math.max(...settled.map(r=>Math.max(...r.elbows))).toFixed(1))
})

test('the thrown-back arm: the chest stays higher and both hands stay out',()=>{
  const held=window(thrown,13,18)
  assert.ok(Math.max(...held.map(r=>r.chest))<=55,
    'the chest reads higher: '+Math.max(...held.map(r=>r.chest)).toFixed(1))
  const settled=window(thrown,10,26)
  assert.ok(Math.min(...settled.map(r=>Math.min(...r.hands)))>=.70,
    'no hand braces in: '+Math.min(...settled.map(r=>Math.min(...r.hands))).toFixed(2))
  assert.ok(Math.max(...settled.map(r=>Math.max(...r.elbows)))<=30,
    'the arms stay thrown out: '+Math.max(...settled.map(r=>Math.max(...r.elbows))).toFixed(1))
})

test('the two takes are distinct pictures, and each rig draws the same one every time',()=>{
  const bowChest=Math.min(...window(bow,7,14).map(r=>r.chest))
  const thrownChest=Math.max(...window(thrown,13,18).map(r=>r.chest))
  assert.ok(bowChest-thrownChest>=8,'the folds read apart: '+(bowChest-thrownChest).toFixed(1))
  const again=landing(false)
  assert.deepEqual(again.map(r=>[r.f,r.act,r.chest.toFixed(3)]),
    bow.map(r=>[r.f,r.act,r.chest.toFixed(3)]),'the seeded stream picks the same take twice')
})
