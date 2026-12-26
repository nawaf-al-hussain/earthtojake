// The held web-line idle, end to end in the headless solvers. Hanging
// still on the line, long past the catch and the cast's carry, the swing's
// gesture sinks into a lazy dangle and sways there; the moment the line
// moves again the gesture comes back out; and an arc's dead point — where
// the velocity also crosses zero — never lasts long enough to arm it.
// The line's own hand never leaves the strand through any of it.
import test from 'node:test'
import assert from 'node:assert/strict'

// Pinned to the fast low pendulum (?take=1, read once at import): the idle and
// the dead point are mechanisms every take shares, and the pull-out's
// "inside a beat" band assumes the drawn take's own knees are stiff. Each
// new family reshuffles the seeded stream, so the pin holds the tests to
// the streaming take they were tuned on.
globalThis.__TEST__=true
globalThis.location={search:'?take=1'}
const {Bone,Group,Vector2,Vector3,Vector4}=await import('three')
const {movement}=await import('../src/player/movement.js')
const {hairSpring}=await import('../src/player/hair.js')
const {poseHold}=await import('../src/player/cadence.js')
const {director}=await import('../src/player/phases.js')
const {tree}=await import('../src/crowd/rig-layout.js')

const names=Object.keys(tree)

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
  const world=(bones,name)=>{
    const b=bones.find(x=>x.name===name)
    return new Vector3().setFromMatrixPosition(b.matrixWorld)
  }
  return {bones,uniforms,feet,world,step(action,t,dt=1/60,reset=false){
    root.position.set(0,0,0);root.rotation.y=0
    const view=direct(action,dt,reset)
    hold.restore()
    animate(t,dt,0,reset,view)
    follow(dt,reset,uniforms.curlLag.value)
    hold.apply(t,dt,reset,view,feet.stunt)
    root.updateMatrixWorld(true)
    feet.stroke=0
  }}
}
const finite=bones=>bones.every(b=>b.quaternion.toArray().concat(b.position.toArray())
  .every(Number.isFinite))

const anchor=new Vector3(0,14,-6)
const hanging=()=>({mode:'swing',age:0,dive:false,touchdown:Infinity,clearance:150,
  velocity:new Vector3(0,0,0),speed:0,hand:0,anchor,tension:1,catchAge:Infinity,
  catchSpeed:0,impact:0,windup:false,wetTouch:false,move:'swing',moveAge:0,hoist:null,
  holdDist:0,runWall:null,wall:null,releaseQuality:0,releaseRise:0,sample:null,grade:null,
  support:null,beam:null,water:null,gliding:false,trickGate:false})

// The knee's flexion: the angle at each knee joint, in degrees. The lazy
// hang softens both knees well past the streaming legs of a swing.
function knees(mine,side){
  const thigh=mine.world(mine.bones,'upperleg'+side),
    knee=mine.world(mine.bones,'lowerleg'+side),
    shin=mine.world(mine.bones,'foot'+side)
  const a=knee.clone().sub(thigh).normalize(),b=shin.clone().sub(knee).normalize()
  return Math.acos(Math.max(-1,Math.min(1,a.dot(b))))*180/Math.PI
}
// How far the holding hand sits off the strand it holds.
function offLine(mine,action){
  const top=action.anchor,root=new Vector3(0,1.27,0)
  const d=top.clone().sub(root),hand=mine.world(mine.bones,'hand_l')
  const t=Math.max(0,Math.min(1,hand.clone().sub(root).dot(d)/d.lengthSq()))
  return hand.distanceTo(root.clone().addScaledVector(d,t))
}

test('hanging still the swing sinks into a lazy dangle',()=>{
  const mine=own(),action=hanging()
  let late
  for(let f=0;f<280;f++){
    const t=f/60
    action.age=t;action.moveAge=t
    mine.step(action,t,1/60,f===0)
    assert.ok(finite(mine.bones),'the dangle stays finite')
    if(t>4.4)late={a:knees(mine,'_l'),b:knees(mine,'_r'),off:offLine(mine,action)}
  }
  // The knees soften well past the streaming legs a swing holds.
  assert.ok(late.b>60,'the gathered knee softens: '+late.b.toFixed(1))
  assert.ok(late.a>30,'the long knee softens: '+late.a.toFixed(1))
  // The hand never leaves the strand while she dangles on it.
  const base=own(),fresh=hanging()
  for(let f=0;f<50;f++){const t=f/60;fresh.age=t;fresh.moveAge=t;base.step(fresh,t,1/60,f===0)}
  assert.ok(late.off<offLine(base,fresh)+.05,'the hand stays on the line: '
    +late.off.toFixed(3)+' vs '+offLine(base,fresh).toFixed(3))
})

test('the idle lets go the moment the line moves again',()=>{
  const mine=own(),action=hanging()
  for(let f=0;f<280;f++){
    const t=f/60
    action.age=t;action.moveAge=t
    mine.step(action,t,1/60,f===0)
  }
  const armed=knees(mine,'_r')
  assert.ok(armed>60,'the dangle was armed: '+armed.toFixed(1))
  // The line pulls: the gesture comes back out inside a beat.
  let back=0
  for(let f=280;f<360;f++){
    const t=f/60
    action.age=t;action.moveAge=t
    action.velocity.set(0,0,25)
    mine.step(action,t,1/60,false)
    back=knees(mine,'_r')
    if(back<45)break
  }
  assert.ok(back<45,'the swing re-arms inside a beat: '+back.toFixed(1))
})

test("an arc's dead point never lasts long enough to arm it",()=>{
  const mine=own(),action=hanging()
  let worst=0
  for(let f=0;f<Math.round(9*60);f++){
    const t=f/60
    action.age=t;action.moveAge=t
    // A pendulum's velocity crosses zero twice an arc; the pose never dangles.
    action.velocity.set(0,0,16*Math.cos(2.4*t))
    mine.step(action,t,1/60,f===0)
    assert.ok(finite(mine.bones),'the swing stays finite')
    if(t>1)worst=Math.max(worst,knees(mine,'_r'))
  }
  assert.ok(worst<45,'a swinging knee never softens into the dangle: '+worst.toFixed(1))
})
