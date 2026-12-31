// The landing's takes and taps, end to end in the headless solvers. The
// roll now has two takes — straight over the back and over the shoulder —
// picked by the seeded variation at the start of each roll, so a run of
// landings mixes them. The three-point's far palm only rides the blow: it
// taps at the impact and lifts with the eyes, gone before the picture
// settles on its one hand. Every bone stays finite through all of it.
import test from 'node:test'
import assert from 'node:assert/strict'
import {Bone,Group,Vector2,Vector3,Vector4} from 'three'
import {movement} from '../src/player/movement.js'
import {hairSpring} from '../src/player/hair.js'
import {poseHold} from '../src/player/cadence.js'
import {director} from '../src/player/phases.js'
import {tree} from '../src/crowd/rig-layout.js'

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

const landing=extra=>({mode:'air',age:0,dive:false,touchdown:0,clearance:0,
  velocity:new Vector3(0,-6,extra.speed||1),speed:extra.speed||1,hand:0,anchor:null,tension:0,
  catchAge:Infinity,catchSpeed:0,impact:30,windup:false,wetTouch:false,move:null,moveAge:0,hoist:null,
  holdDist:0,runWall:null,wall:null,releaseQuality:0,releaseRise:0,sample:null,grade:null,support:null,
  beam:null,water:null,gliding:false,trickGate:false,...extra})

// Land once (or twice, with the air windows given) and read the hands.
// A window is [out, back, mid?]: at `out` the mode becomes `mid` (air
// unless named), at `back` it becomes land again — except a stint of
// 'jump', which returns to the air it came from. A jump stint also
// spends one seeded beat draw, which is how a test pins WHICH three-
// point take the landing will draw.
function land(mine,pace,airWindows){
  const s={x:0,y:0,z:0,yaw:0,pace,action:landing({speed:pace,velocity:new Vector3(0,-6,pace)})}
  const rows=[]
  let t=0,lastAct=null
  for(let f=0;f<Math.round(3.2*60);f++){
    t+=1/60;s.action.age=t;s.action.moveAge=t
    s.z+=(s.action.mode==='air'?8:pace)/60
    for(const [out,back,mid] of airWindows)
      if(Math.abs(t-out)<.008)s.action.mode=mid||'air'
      else if(Math.abs(t-back)<.008){
        s.action.mode=mid==='jump' ? 'air' : 'land'
        if(mid!=='jump'){s.action.velocity.set(0,0,pace);s.action.impact=30}
      }
    mine.frame(s,t,1/60,f===0)
    assert.ok(finite(mine.bones),'the landing stays finite')
    rows.push({t,act:mine.feet.act,
      L:world(mine.bones,'hand_l').y,R:world(mine.bones,'hand_r').y,
      headRel:world(mine.bones,'head').y-world(mine.bones,'hip').y})
    lastAct=rows.at(-1).act
  }
  return rows
}

test('the far palm rides the blow and lifts with the eyes',()=>{
  // The thrown-back take draws this: a jump stint first spends the first
  // seeded draw, so the landing's variation lands on it (.048). Which
  // SIDE taps rides the lead foot, so the reads are side-agnostic: the
  // tap palm is the lower hand at the impact and the higher one after.
  const rows=land(own(),1,[[.05,.08,'jump'],[-1,.16]])
  const at=t=>rows.find(r=>Math.abs(r.t-t)<.025)
  // .25: just past the 70 ms the landing takes to blend in from .16.
  const impact=at(.25),held=at(.7)
  // At the impact the tap palm sits lowest of the two; by the time the
  // eyes come up it has crossed above the palm that stays planted.
  const gap=impact&&impact.L-impact.R
  assert.ok(gap!==undefined&&Math.abs(gap)>.04,
    `the tap palm takes the blow: ${gap?.toFixed(3)}`)
  assert.ok(held&&gap*(held.L-held.R)<0&&Math.abs(held.L-held.R)>.03,
    `the tap palm lifts with the eyes: ${(held.L-held.R).toFixed(3)}`)
})

test('the roll mixes its takes: two landings, two different rolls',()=>{
  const rows=land(own(),8,[[-1,.16],[1.3,1.44]])
  const rolls=[[],[]]
  let index=0
  let last=null
  for(const r of rows){
    if(r.act==='roll'&&last!=='roll')index++
    if(r.act==='roll'&&index>=1&&index<=2)rolls[index-1].push(r.headRel)
    last=r.act
  }
  assert.ok(rolls[0].length>10&&rolls[1].length>10,'both rolls play out')
  // The two takes read apart at their first inversion: the over-the-back
  // roll carries the head well below the hips, the shoulder roll keeps it
  // far prouder through the turn.
  const first=c=>c.slice(4,9).reduce((x,y)=>x+y,0)/5
  const gap=Math.abs(first(rolls[0])-first(rolls[1]))
  assert.ok(gap>.15,`the two takes read apart: ${gap.toFixed(3)}`)
})
