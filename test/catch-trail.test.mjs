// The catch's first envelope split: the torso springs back on one clock,
// the legs on a later one. A fast catch gathers both knees and lets them
// go on a long tail, so the tuck reads as checked by the line from the
// hips down — not as one stiff shape snapping back at once.
import test from 'node:test'
import assert from 'node:assert/strict'
import {Bone,Euler,Group,Vector2,Vector3,Vector4} from 'three'
import {movement} from '../src/player/movement.js'
import {hairSpring} from '../src/player/hair.js'
import {poseHold} from '../src/player/cadence.js'
import {director} from '../src/player/phases.js'
import {tree} from '../src/crowd/rig-layout.js'

const names=Object.keys(tree)

// The player's own frame (player/index.js) on bones of its own: the same
// harness the glide-pose tests use to mirror the game's figure.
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
    if(hold.apply(t,dt,reset,action,feet.stunt))root.updateMatrixWorld(true)
    feet.stroke=0
  }}
}

const world=(bones,name)=>{
  const b=bones.find(x=>x.name===name)
  return new Vector3().setFromMatrixPosition(b.matrixWorld)
}
const finite=bones=>bones.every(b=>b.quaternion.toArray().concat(b.position.toArray())
  .every(Number.isFinite))
const D=180/Math.PI
// Bend at the knee: 180 minus the interior angle, so straight is 0.
const kneeDev=(bones,side)=>{
  const k=side>0?'_l':'_r'
  const hip=world(bones,'upperleg'+k),knee=world(bones,'lowerleg'+k),ankle=world(bones,'foot'+k)
  const a=hip.clone().sub(knee),b=ankle.clone().sub(knee)
  const interior=Math.acos(Math.max(-1,Math.min(1,a.dot(b)/(a.length()*b.length()))))
  return (Math.PI-interior)*D
}
const hipPitch=bones=>{
  const b=bones.find(x=>x.name==='hip')
  const e=new Euler().setFromQuaternion(b.quaternion,'YXZ')
  return e.x*D
}
const swing=catchSpeed=>({mode:'swing',age:0,hand:1,anchor:new Vector3(0,14,-6),tension:1.6,
  catchSpeed,catchAge:.02,velocity:new Vector3(0,-9,26),speed:27,touchdown:Infinity,clearance:150,
  impact:0,dive:false,wetTouch:false,move:null,moveAge:0,hoist:null,runWall:null,releaseQuality:0,
  releaseRise:0,sample:null,grade:null,support:null,beam:null,water:null,windup:false,holdDist:0})
// One pass down the caught swing. `see` gets (catchAge, bones) each frame;
// a catch that arrests fills `caught`, the identical swing without the
// arrest fills `plain`.
function passes(caught,plain){
  for(const [speed,bucket] of [[95,caught],[20,plain]]){
    const mine=own(),s={x:0,y:40,z:0,yaw:0,pace:0,action:swing(speed)}
    let t=0
    for(let f=0;f<110;f++){
      t+=1/60
      s.action.age+=1/60
      s.action.catchAge=.02+t
      s.z+=s.action.velocity.z/60
      mine.frame(s,t,1/60,f===0)
      bucket.set(Math.round(t*1000),{lead:kneeDev(mine.bones,-1),hip:hipPitch(mine.bones),bones:mine.bones})
    }
  }
}

// Keys are frame timestamps in ms; a mark finds its nearest frame.
const near=(map,ms)=>{
  let best=null,bd=1e9
  for(const k of map.keys()){const d=Math.abs(k-ms);if(d<bd){bd=d;best=k}}
  return map.get(best)
}
test('a fast catch gathers the lead knee and lets it go on a long tail',()=>{
  const caught=new Map(),plain=new Map()
  passes(caught,plain)
  const dev=t=>near(caught,t*1000).lead
  // Gathered hard at the check, still gathered through the torso's window.
  assert(dev(.25)>=62,'knee still gathered at .25 s: '+dev(.25).toFixed(1))
  assert(dev(.63)>=35,'knee holds past the torso: '+dev(.63).toFixed(1))
  // The release is one monotonic spring, not a wobble.
  const curve=[.25,.35,.45,.63,.9,1.1].map(dev)
  for(let i=1;i<curve.length;i++)
    assert(curve[i]<=curve[i-1]+.5,'the release stumbles at '+curve[i-1].toFixed(1)+'->'+curve[i].toFixed(1))
  // Open again before the second beat, and settled to the plain swing.
  const plainAt=t=>near(plain,t*1000).lead
  assert(dev(1.3)<plainAt(1.3)+2,'released by the second beat: '+dev(1.3).toFixed(1))
  assert(Math.abs(dev(1.5)-plainAt(1.5))<.5,'nothing lingers: '+(dev(1.5)-plainAt(1.5)).toFixed(2))
  assert.ok(finite(near(caught,1100).bones),'finite through the pass')
})

test('the legs are still checked after the torso has sprung back',()=>{
  const caught=new Map(),plain=new Map()
  passes(caught,plain)
  const diff=t=>{
    const a=near(caught,t*1000),b=near(plain,t*1000)
    return {knee:a.lead-b.lead,hip:a.hip-b.hip}
  }
  // At .7 s the torso's own envelope is closed; the knee must not be.
  const late=diff(.7)
  assert(late.knee>=8,'the leg envelope outlives the torso: '+late.knee.toFixed(1))
  assert(Math.abs(late.hip)<1.5,'the torso is done by then: '+late.hip.toFixed(1))
  // And at the check itself both speak.
  const early=diff(.15)
  assert(early.knee>=20,'the knee answers the catch: '+early.knee.toFixed(1))
  assert(Math.abs(early.hip)>=15,'the body carries the check: '+early.hip.toFixed(1))
})

test('only a fast catch draws the envelope, and a slow one draws nothing',()=>{
  const caught=new Map(),plain=new Map()
  passes(caught,plain)
  // catchSpeed 20 sits under the arrest band (49-89): both passes there
  // are the same swing, so the envelope must not gather the knee.
  const slow=new Map()
  const mine=own(),s={x:0,y:40,z:0,yaw:0,pace:0,action:swing(20)}
  let t=0
  for(let f=0;f<110;f++){
    t+=1/60
    s.action.age+=1/60
    s.action.catchAge=.02+t
    s.z+=s.action.velocity.z/60
    mine.frame(s,t,1/60,f===0)
    slow.set(Math.round(t*1000),kneeDev(mine.bones,-1))
  }
  const plainAt=t=>near(plain,t*1000).lead
  for(const m of [.15,.35,.55])
    assert(Math.abs(near(slow,m*1000)-plainAt(m))<.5,
      'a slow catch stays plain at '+m+' s: '+(near(slow,m*1000)-plainAt(m)).toFixed(2))
})
