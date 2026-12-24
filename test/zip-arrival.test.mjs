// The zip's arrival, end to end in the headless solvers. The gather plays
// in time — at the zip's own 48-78 m/s the old fixed 4.5 metre window held
// the tuck inside a single drawing, so the pose never finished reaching
// itself before the door — and the shape follows where the line points: a
// point above the chest gathers her up onto it, a point below keeps the
// spine on the line and lets the legs reach long toward the surface for
// the step that follows. Every bone stays finite through all of it.
//
// The reads are in the line's own frame: `along` is a bone's offset from
// the hips measured toward the anchor, `perp` is what is left across the
// line. Matrix updates run on every frame — at 55 m/s a drawing held over
// one frame drifts the root by a metre.
import test from 'node:test'
import assert from 'node:assert/strict'
import {Bone,Group,Vector2,Vector3,Vector4} from 'three'
import {movement} from '../src/player/movement.js'
import {hairSpring} from '../src/player/hair.js'
import {poseHold} from '../src/player/cadence.js'
import {director} from '../src/player/phases.js'
import {tree} from '../src/crowd/rig-layout.js'
import {V} from '../src/player/atelier.js'

const names=Object.keys(tree)

// The player's own frame (player/index.js) on bones of its own: the same
// harness the crowd and glide tests use to mirror the game's figure.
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
    hold.apply(t,dt,reset,action,feet.stunt)
    root.updateMatrixWorld(true)
    feet.stroke=0
  }}
}

const world=(bones,name)=>{
  const b=bones.find(x=>x.name===name)
  return new Vector3().setFromMatrixPosition(b.matrixWorld)
}
const finite=bones=>bones.every(b=>b.quaternion.toArray().concat(b.position.toArray())
  .every(Number.isFinite))

const zipAction=(anchor,velocity)=>({mode:'air',age:0,dive:false,touchdown:Infinity,clearance:150,
  velocity,speed:0,hand:1,anchor,tension:0,catchAge:Infinity,catchSpeed:0,
  impact:0,windup:false,wetTouch:false,move:'point',moveAge:0,hoist:null,holdDist:0,runWall:null,wall:null,
  releaseQuality:0,releaseRise:0,sample:null,grade:null,support:null,beam:null,water:null})

// Fly the chest straight at the anchor at the zip's own pace and stop
// `remain` metres short of it, reading the figure's geometry each frame.
function fly(mine,from,anchor,pace,remain){
  const dir=anchor.clone().sub(from).normalize()
  const s={x:from.x,y:from.y,z:from.z,yaw:0,pace:0,
    action:zipAction(anchor,dir.clone().multiplyScalar(pace))}
  const marks=[]
  let t=0,reset=true
  while(new Vector3(s.x,s.y,s.z).distanceTo(anchor)>remain){
    const dt=1/60;t+=dt
    s.x+=dir.x*pace*dt;s.y+=dir.y*pace*dt;s.z+=dir.z*pace*dt
    s.action.age=t;s.action.moveAge=t
    s.action.velocity.copy(dir).multiplyScalar(pace)
    mine.frame(s,t,dt,reset);reset=false
    assert.ok(finite(mine.bones),'the zip stays finite')
    const root=new Vector3(s.x,s.y,s.z),chest=root.clone().add(V(0,1.27,0))
    const line=anchor.clone().sub(chest).normalize()
    const leg=world(mine.bones,'foot_l').sub(world(mine.bones,'hip'))
    const head=world(mine.bones,'head').sub(world(mine.bones,'hip'))
    marks.push({remain:new Vector3(s.x,s.y,s.z).distanceTo(anchor),
      footY:leg.y,fold:leg.length(),
      footAlong:leg.dot(line),footPerp:leg.clone().addScaledVector(line,-leg.dot(line)).length(),
      headPerp:head.clone().addScaledVector(line,-head.dot(line)).length()})
  }
  return marks
}

test('the perch gather completes as drawn by the door',()=>{
  const chest=V(0,1.27,0)
  const climb=fly(own(),chest.clone(),new Vector3(0,10,-24),55,2.2).at(-1)
  // The tuck reached its own shape before the point: the leg folded, the
  // body gathered close to the line, the feet carried toward the anchor.
  assert.ok(climb.fold>.8,`the lead leg has folded: ${climb.fold.toFixed(3)}`)
  assert.ok(climb.headPerp<.35,`the body is gathered close to the line: ${climb.headPerp.toFixed(3)}`)
  assert.ok(climb.footAlong>.5,`the feet carry toward the point: ${climb.footAlong.toFixed(3)}`)
})

test('a point below keeps the legs long off the line for the step that follows',()=>{
  const chest=V(0,1.27,0)
  const climb=fly(own(),chest.clone(),new Vector3(0,10,-24),55,2.2).at(-1)
  const below=fly(own(),chest.clone(),new Vector3(0,-12,-24),55,2.2).at(-1)
  // The run-through does not fold: the legs reach across the line toward
  // the surface below the point, where the eye already looks.
  assert.ok(below.footPerp>climb.footPerp+.15,
    `the run-through keeps the feet off the line: ${(below.footPerp-climb.footPerp).toFixed(3)}`)
  assert.ok(below.fold>.85,`the run-through leg stays long: ${below.fold.toFixed(3)}`)
})

test('both arrivals bring the feet down toward the surface as the point closes',()=>{
  const chest=V(0,1.27,0)
  const climb=fly(own(),chest.clone(),new Vector3(0,10,-24),55,2.2)
  const below=fly(own(),chest.clone(),new Vector3(0,-12,-24),55,2.2)
  const near=climb.at(-1),mid=climb.find(m=>m.remain<9.5)
  const lowNear=below.at(-1),lowMid=below.find(m=>m.remain<9.5)
  assert.ok(mid&&near.footY<mid.footY-.15,
    `the perch swings the shoes through: mid ${mid.footY.toFixed(3)} near ${near.footY.toFixed(3)}`)
  assert.ok(lowMid&&lowNear.footY<lowMid.footY-.15,
    `the run-through reaches the legs down: mid ${lowMid.footY.toFixed(3)} near ${lowNear.footY.toFixed(3)}`)
})

test('the gather begins in time at the zip pace, not only in the last metres',()=>{
  const chest=V(0,1.27,0)
  // The same ~10 metres out: a slow approach (whose gather window is still
  // the old 6.2 metres) must still be streaming, a zip-pace approach must
  // already be gathering.
  const anchor=new Vector3(0,8,-30)
  const fast=fly(own(),chest.clone(),anchor,70,10.5).at(-1)
  const slow=fly(own(),chest.clone(),anchor,25,10.5).at(-1)
  assert.ok(fast.footY<slow.footY-.12,
    `the zip-pace gather has begun by 10 m out: fast ${fast.footY.toFixed(3)} slow ${slow.footY.toFixed(3)}`)
})
