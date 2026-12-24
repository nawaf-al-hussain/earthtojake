// The catch unwinds in two envelopes. The torso recovers first (the same
// window it always had); the legs trail it on a later one — the toes keep
// falling after the shoulders have sprung back, one whip, not one freeze.
// The arms and the pelvis ride the torso's envelope with it.
import test from 'node:test'
import assert from 'node:assert/strict'
import {Bone,Group,Vector2,Vector3,Vector4} from 'three'
import {movement} from '../src/player/movement.js'
import {hairSpring} from '../src/player/hair.js'
import {poseHold} from '../src/player/cadence.js'
import {director} from '../src/player/phases.js'
import {tree} from '../src/crowd/rig-layout.js'

const names=Object.keys(tree)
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

const world=name=>new Vector3().setFromMatrixPosition(bones.find(b=>b.name===name).matrixWorld)
const knee=side=>{
  const thigh=world('upperleg'+side),k=world('lowerleg'+side),shin=world('foot'+side)
  const a=k.clone().sub(thigh).normalize(),b=shin.clone().sub(k).normalize()
  return Math.acos(Math.max(-1,Math.min(1,a.dot(b))))*180/Math.PI
}

// One pass holds every reading: the drawn pose at each tick, so the
// assertions read the same catch at the frames its envelopes cross.
const anchor=new Vector3(0,14,-6)
const rows=[]
{
  const action={mode:'swing',age:0,dive:false,touchdown:Infinity,clearance:150,
    velocity:new Vector3(0,0,30),speed:30,hand:0,anchor,tension:1.6,
    catchAge:.02,catchSpeed:70,impact:0,windup:false,wetTouch:false,
    move:'swing',moveAge:0,hoist:null,holdDist:0,runWall:null,wall:null,
    releaseQuality:0,releaseRise:0,sample:null,grade:null,support:null,
    beam:null,water:null,gliding:false,trickGate:false}
  for(let f=0;f<100;f++){
    const t=f/60
    action.age=t;action.moveAge=t;action.catchAge=.02+t
    root.position.set(0,0,0);root.rotation.y=0
    const view=direct(action,1/60,f===0)
    hold.restore()
    animate(t,1/60,0,f===0,view)
    follow(1/60,f===0,uniforms.curlLag.value)
    hold.apply(t,1/60,f===0,view,feet.stunt)
    root.updateMatrixWorld(true)
    feet.stroke=0
    assert.ok(bones.every(b=>b.quaternion.toArray().concat(b.position.toArray())
      .every(Number.isFinite)),'the catch stays finite')
    rows.push({t,catchTime:.02+t,kneeR:knee('_r'),kneeL:knee('_l')})
  }
}
const at=time=>rows[Math.round(time*60)]

test('the legs hold the catch while the torso recovers',()=>{
  // Deep in the torso's own release window the knees are still tucked.
  assert.ok(at(.25).kneeR>=62,'the tuck holds past the catch: '+at(.25).kneeR.toFixed(1))
})

test('the toes keep falling after the shoulders have sprung back',()=>{
  // The torso's envelope is spent by catchTime .61; the legs trail it.
  assert.ok(at(.63).kneeR>=35,'the legs trail the torso: '+at(.63).kneeR.toFixed(1))
  // And the release runs one way, no re-tuck: a whip, not a wobble.
  assert.ok(at(.45).kneeR>at(.63).kneeR&&at(.63).kneeR>at(.9).kneeR,
    'the release runs one way: '+at(.45).kneeR.toFixed(1)+' → '+at(.63).kneeR.toFixed(1)
    +' → '+at(.9).kneeR.toFixed(1))
})

test('the whole whip is spent by the second beat',()=>{
  // Past the legs' own window the pose reads the streaming swing again.
  const settled=at(1.3).kneeR
  assert.ok(settled<30,'the legs come all the way out: '+settled.toFixed(1))
  // And they end where a catch-free swing holds them (the same run).
  assert.ok(Math.abs(settled-at(.95).kneeR)<.5,'the release settles, it does not drift')
})
