// The swing's timing polish, end to end in the headless solvers. The
// chained-cast gesture builds over the run and saturates (the fourth and
// beyond at full carry); the pose rides the crest a beat past the physics
// apex, so at the same climb rate the falling body still holds the
// follow-through it gathered on the way up; and the gaze takes a corner
// a beat before the shoulders bank into it.
import test from 'node:test'
import assert from 'node:assert/strict'

// Pinned to the fast low pendulum (?take=1, read once at import): the crest lag
// and the gaze are mechanisms every take shares, and their bands assume
// the streaming take's own arm and twist. Each new family reshuffles the
// seeded stream, so the pin holds the tests to the take they were tuned
// on. chainBuild stays unpinned — it is pure arithmetic.
globalThis.__TEST__=true
globalThis.location={search:'?take=1'}
const {Bone,Group,Vector2,Vector3,Vector4}=await import('three')
const {chainBuild}=await import('../src/player/performance.js')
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

test('the chained-cast gesture builds and saturates at the fourth link',()=>{
  assert.equal(chainBuild(0),0)
  const run=[1,2,3,4,9].map(chainBuild)
  for(let i=1;i<run.length;i++)assert.ok(run[i]>=run[i-1],'the carry never runs backwards')
  assert.ok(run[0]<.5&&run[2]>.8,`the first cast carries gently: ${run[0].toFixed(3)}`)
  assert.ok(Math.abs(run[3]-1)<1e-9&&Math.abs(run[4]-1)<1e-9,
    'the fourth and beyond carry fully')
})

test('the pose holds the follow-through a beat past the apex',()=>{
  const mine=own()
  const anchor=new Vector3(0,14,-6)
  const s={x:0,y:0,z:0,yaw:0,pace:0,action:{mode:'swing',age:0,dive:false,touchdown:Infinity,
    clearance:150,velocity:new Vector3(0,0,0),speed:0,hand:0,anchor,tension:1,catchAge:Infinity,
    catchSpeed:0,impact:0,windup:false,wetTouch:false,move:'swing',moveAge:0,hoist:null,holdDist:0,
    runWall:null,wall:null,releaseQuality:0,releaseRise:0,sample:null,grade:null,support:null,
    beam:null,water:null,gliding:false,trickGate:false}}
  const rising=[],falling=[]
  let t=0
  for(let f=0;f<Math.round(5.6*60);f++){
    t+=1/60
    s.action.age=t;s.action.moveAge=t
    s.action.velocity.set(0,12*Math.sin(2.4*t),0)
    mine.frame(s,t,1/60,f===0)
    assert.ok(finite(mine.bones),'the swing stays finite')
    if(t>.6&&Math.abs(s.action.velocity.y-6)<1.2){
      // The mid-climb crossing: rising on the way up, still holding the
      // follow-through on the way back down. The free arm carries the
      // crest (the lead hand stays pulled to the line): it rides farthest
      // from the anchor of the two.
      const free=Math.max(
        world(mine.bones,'hand_l').distanceTo(anchor),
        world(mine.bones,'hand_r').distanceTo(anchor))
      ;(Math.cos(2.4*t)>0?rising:falling).push(free)
    }
  }
  const mean=a=>a.reduce((x,y)=>x+y,0)/a.length
  assert.ok(rising.length>4&&falling.length>4,'both passes of the climb are sampled')
  assert.ok(mean(falling)<mean(rising)-.05,
    `the follow-through holds past the apex: rising ${mean(rising).toFixed(3)} falling ${mean(falling).toFixed(3)}`)
})

test('the gaze takes the corner the corner points to, early',()=>{
  for(const side of [-1,1]){
    const mine=own()
    const anchor=new Vector3(5*side,14,-2)
    const s={x:0,y:0,z:0,yaw:0,pace:0,action:{mode:'swing',age:0,dive:false,touchdown:Infinity,
      clearance:150,velocity:new Vector3(0,6,0),speed:0,hand:0,anchor,tension:1,catchAge:Infinity,
      catchSpeed:0,impact:0,windup:false,wetTouch:false,move:'corner',moveAge:0,hoist:null,holdDist:0,
      runWall:null,wall:null,releaseQuality:0,releaseRise:0,sample:null,grade:null,support:null,
      beam:null,water:null,gliding:false,trickGate:false}}
    let early=0,settled=0
    let t=0
    for(let f=0;f<Math.round(.7*60);f++){
      t+=1/60
      s.action.age=t;s.action.moveAge=t
      mine.frame(s,t,1/60,f===0)
      assert.ok(finite(mine.bones),'the corner stays finite')
      // The head's lead toward the corner side, past its own hips.
      const lead=(world(mine.bones,'head').x-world(mine.bones,'hip').x)*side
      if(t>.1&&t<=.14)early=Math.max(early,lead)
      if(t>.6)settled=Math.max(settled,lead)
    }
    assert.ok(early>.012,`the gaze is already into the corner early: ${early.toFixed(3)}`)
    assert.ok(settled>early,`the lead grows into the corner: ${settled.toFixed(3)}`)
  }
})
