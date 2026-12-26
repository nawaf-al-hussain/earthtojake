// The perch takes two shapes, picked by the seeded variation the arrival
// drew: the gargoyle leans forward onto its hands (both palms planted on
// the surface AHEAD of the shoulders, between the splayed knees — a
// negative swing would plant them behind the hips and shrug the shoulders
// into a crab), and the rest sits back on its heels under a prouder torso,
// arms reaching down ahead of it, hands hanging soft over the edge. The
// feet stay planted flat through both: only the drawing changes, never
// the footing. Every bone stays finite.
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
  return {root,bones,feet,table,frame(s,t,dt,reset){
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

// Pulled to a point and left alone: the arrival is heard once, then the
// figure stands on the perch. `vary` is the seeded variation the arrival
// drew — the beat carries it into the hold, which picks its take there.
function hold(mine,vary,frames=190){
  const s={x:0,y:0,z:0,yaw:0,pace:0,action:null}
  const act={mode:'air',move:'point',moveAge:.3,anchor:new Vector3(0,2,30),hand:1,
    velocity:new Vector3(0,0,50),speed:50,vy:20,age:.3,dive:false,touchdown:Infinity,
    clearance:0,impact:0,windup:false,wetTouch:false,gliding:false,trickGate:false,
    catchAge:Infinity,catchSpeed:0,holdDist:0,runWall:null,wall:null,tension:0,
    releaseQuality:0,releaseRise:0,moveAge:0,sample:null,grade:null,support:null,
    beam:null,water:null,hoist:null}
  s.action=act
  mine.frame(s,0,1/60,true)
  // The motor stands her on the perch: the same object mutates in place,
  // the way the director tracks one action through its modes.
  Object.assign(act,{mode:'ground',move:null,moveAge:0,anchor:null,hand:0,
    velocity:new Vector3(0,0,0),speed:0,vy:0,age:.5,tension:0})
  // The hold picks its take from the beat's variation on its first frame.
  mine.table.rig.beat.variation=vary
  const rows=[]
  for(let f=0;f<frames;f++){
    const t=.5+(f+1)/60
    act.age=t;act.moveAge=t
    mine.frame(s,t,1/60,false)
    assert.ok(finite(mine.bones),'the perch hold stays finite')
    rows.push({t:f/60,
      handL:world(mine.bones,'hand_l'),handR:world(mine.bones,'hand_r'),
      kneeL:world(mine.bones,'lowerleg_l'),kneeR:world(mine.bones,'lowerleg_r'),
      footL:world(mine.bones,'foot_l'),footR:world(mine.bones,'foot_r'),
      hip:world(mine.bones,'hip'),head:world(mine.bones,'head')})
  }
  return rows
}

// The settled hold: the mean of the last second, past every blend.
function settled(rows){
  const tail=rows.slice(-60)
  const mean=k=>{
    const v=tail.map(r=>r[k])
    return new Vector3(v.reduce((a,p)=>a+p.x,0)/v.length,
      v.reduce((a,p)=>a+p.y,0)/v.length,v.reduce((a,p)=>a+p.z,0)/v.length)
  }
  return {handL:mean('handL'),handR:mean('handR'),kneeL:mean('kneeL'),kneeR:mean('kneeR'),
    footL:mean('footL'),footR:mean('footR'),hip:mean('hip'),head:mean('head')}
}

test('the gargoyle plants its hands on the surface ahead of the shoulders',()=>{
  const p=settled(hold(own(),.15))
  // Both palms lie ON the deck beside the splayed knees — the solved plant
  // (movement.js plantArm) targets a wrist height five centimetres over
  // the surface, so the hand bone rides just under the foot's bone. The
  // height band keeps them on the deck without sinking; the reach band is
  // the crab guard — a negative swing plants the hands behind the hips
  // and this fails first.
  assert.ok(p.handL.y<p.footL.y+.02&&p.handL.y>p.footL.y-.09,
    'the left palm lies on the deck: '+(p.handL.y-p.footL.y).toFixed(3))
  assert.ok(p.handR.y<p.footR.y+.02&&p.handR.y>p.footR.y-.09,
    'the right palm lies on the deck: '+(p.handR.y-p.footR.y).toFixed(3))
  assert.ok(p.handL.z-p.footL.z>.25&&p.handR.z-p.footR.z>.25,
    'the palms plant ahead of the body, not behind the hips: '
      +(p.handL.z-p.footL.z).toFixed(3)+' / '+(p.handR.z-p.footR.z).toFixed(3))
  assert.ok(p.handL.x-p.footL.x>.04,'the left palm sits outside its squared foot: '+(p.handL.x-p.footL.x).toFixed(3))
  // The torso rides down over the hands: the head stays below the shoulders.
  assert.ok(p.head.y-p.hip.y<.45,'the gargoyle folds over its hands: '+(p.head.y-p.hip.y).toFixed(3))
})

test('the rest sits back: the hands hang ahead of it, clear of the surface',()=>{
  const p=settled(hold(own(),.85))
  // Both hands clear of the surface by a palm's height or more.
  assert.ok(p.handL.y>p.footL.y+.16,'the near hand rides above the surface: '+(p.handL.y-p.footL.y).toFixed(3))
  assert.ok(p.handR.y>p.footR.y+.16,'the far hand rides above the surface: '+(p.handR.y-p.footR.y).toFixed(3))
  // The arms reach down AHEAD of the body — elbows inside the knees, the
  // hands hanging over the edge. Behind the hips is the crab, not a rest.
  assert.ok(p.handL.z-p.footL.z>.15&&p.handR.z-p.footR.z>.15,
    'the rest reaches ahead of itself, not behind: '
      +(p.handL.z-p.footL.z).toFixed(3)+' / '+(p.handR.z-p.footR.z).toFixed(3))
  // Each hand hangs nearer its own knee than the gargoyle's wide plant:
  // the reach stops at the knees instead of planting past them. The bare
  // rig leans on its lead side, so the far hand rides a little wider.
  const near=p.handL.distanceTo(p.kneeL),far=p.handR.distanceTo(p.kneeR)
  assert.ok(near<.42&&far<.5,'the hands stay inside the knee span: '+near.toFixed(3)+' / '+far.toFixed(3))
  // A prouder torso than the gargoyle's: the head rides above the hips.
  assert.ok(p.head.y>p.hip.y,'the rest keeps its head up: '+p.head.y.toFixed(3))
})

test('both takes keep the footing: the feet never move between them',()=>{
  const plant=settled(hold(own(),.15)),rest=settled(hold(own(),.85))
  assert.ok(plant.footL.distanceTo(rest.footL)<.02&&plant.footR.distanceTo(rest.footR)<.02,
    'the feet stand exactly where the take left them')
  // The rest reads taller at the shoulders: its head above the gargoyle's.
  assert.ok(rest.head.y>plant.head.y,'the rest sits prouder than the gargoyle: '
    +rest.head.y.toFixed(3)+' vs '+plant.head.y.toFixed(3))
})

test('the variation mixes the takes, and the same draw keeps its take',()=>{
  const a=settled(hold(own(),.15)),b=settled(hold(own(),.85)),c=settled(hold(own(),.15))
  // Two draws, two shapes: the gargoyle plants further forward than the
  // rest's hanging reach — the hands read apart by a palm's width.
  const gap=a.handL.distanceTo(b.handL)
  assert.ok(gap>.08,'the two takes read apart: '+gap.toFixed(3))
  // The same draw, the same shape — the take is the seed's, not the clock's.
  assert.ok(a.handL.distanceTo(c.handL)<.01,'the same draw repeats its take')
  // A hold re-picks only when it begins: two arrivals, two chances to mix.
  const mine=own()
  const first=settled(hold(mine,.15)),second=settled(hold(mine,.85))
  assert.ok(first.handL.distanceTo(second.handL)>.08,'a fresh arrival re-rolls the take')
})
