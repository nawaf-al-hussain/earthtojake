// The trick command, end to end in the headless solvers: B opens the
// gate, the motor carries it on the action as a read-only fact, and the
// flourishes answer it — a plain fall with room draws the tucked
// vocabulary on the release cadence, the wing keeps her flight when it is
// out, a fall without room draws nothing, and with the gate closed the
// air is the plain air it always was. Drawn and heard only: the flight,
// the clock and the race run the same with or without.
import test from 'node:test'
import assert from 'node:assert/strict'
import {Bone,Group,Vector2,Vector3,Vector4} from 'three'
import {movement} from '../src/player/movement.js'
import {hairSpring} from '../src/player/hair.js'
import {poseHold} from '../src/player/cadence.js'
import {director} from '../src/player/phases.js'
import {tree} from '../src/crowd/rig-layout.js'

const names=Object.keys(tree)
const TRICKS=new Set(['back','front','cork','double','twist','flip','barrel'])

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

const finite=bones=>bones.every(b=>b.quaternion.toArray().concat(b.position.toArray())
  .every(Number.isFinite))

const air=extra=>({mode:'air',age:0,dive:false,touchdown:3,clearance:150,
  velocity:new Vector3(0,-9,14),speed:0,hand:0,anchor:null,tension:0,catchAge:Infinity,catchSpeed:0,
  impact:0,windup:false,wetTouch:false,move:null,moveAge:0,hoist:null,holdDist:0,runWall:null,wall:null,
  releaseQuality:0,releaseRise:0,sample:null,grade:null,support:null,beam:null,water:null,
  gliding:false,glide:1,trickGate:false,...extra})

// Play a plain fall for `seconds` and report what the figure named and
// whether every bone stayed finite.
function fall(mine,seconds,action){
  const s={x:0,y:60,z:0,yaw:0,pace:0,action}
  const named=new Set()
  let t=0
  for(let f=0;f<Math.round(seconds*60);f++){
    t+=1/60;s.action.age=t;s.action.moveAge=t
    s.y+=s.action.velocity.y/60;s.z+=s.action.velocity.z/60
    mine.frame(s,t,1/60,f===0)
    assert.ok(finite(mine.bones),'the fall stays finite')
    if(mine.feet.act)named.add(mine.feet.act)
  }
  return named
}

test('the open gate answers a plain fall with the tucked vocabulary',()=>{
  const named=fall(own(),1.6,air({trickGate:true}))
  const drawn=[...named].filter(n=>TRICKS.has(n))
  assert.ok(drawn.length>=1,
    `the gate draws a flourish: ${JSON.stringify([...named])}`)
})

test('with the gate closed the air stays the plain air it always was',()=>{
  const named=fall(own(),1.6,air({trickGate:false}))
  assert.ok(![...named].some(n=>TRICKS.has(n)),
    `no flourish without the gate: ${JSON.stringify([...named])}`)
})

test('the wing keeps her flight: the gate draws nothing while gliding',()=>{
  const named=fall(own(),1.6,air({trickGate:true,gliding:true,glide:1}))
  assert.ok(![...named].some(n=>TRICKS.has(n)),
    `no flourish on the wing: ${JSON.stringify([...named])}`)
})

test('a fall without room draws nothing, gate or no gate',()=>{
  const named=fall(own(),1.2,air({trickGate:true,touchdown:.3,clearance:2}))
  assert.ok(![...named].some(n=>TRICKS.has(n)),
    `no flourish inside the contact forecast: ${JSON.stringify([...named])}`)
})

test('the stick names the trick: the one called is the one drawn',()=>{
  for(const name of ['back','cork','barrel']){
    const drawn=[...fall(own(),.5,air({trickGate:true,trickAim:name}))].filter(n=>TRICKS.has(n))
    assert.deepEqual(drawn,[name],`called ${name}: ${JSON.stringify(drawn)}`)
  }
})

test('a launch timed to the beat turns over, a late one does not',()=>{
  const flips=quality=>[...fall(own(),.5,air({move:'launch',releaseQuality:quality}))].filter(n=>TRICKS.has(n))
  assert.deepEqual(flips(.95),['front'])
  assert.deepEqual(flips(.5),[])
})
