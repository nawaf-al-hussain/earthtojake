// The slingshot's repertoire: the pull, the release and the gain each draw
// from a small cast, chosen off the anchors so every viewer — and the
// replay — sees the same take for the same lines.
import test from 'node:test'
import assert from 'node:assert/strict'
import {Vector3, Quaternion} from 'three'
import {slingDraw, slingPoses, PULL} from '../src/player/slingstyle.js'

const D=Math.PI/180
const X=new Vector3(1,0,0), Y=new Vector3(0,1,0), Z=new Vector3(0,0,1)
const turn=(axis,a)=>new Quaternion().setFromAxisAngle(axis,a*D)

// The bone helpers acrobat.js builds its poses with, reduced to counters:
// a pose must set the spine once, both legs and both arms, and read its
// face back as finite numbers.
function rig() {
  const calls={spine:0,legs:[],arms:[]}
  const helpers={
    spine:()=>{calls.spine++},
    pelvis:{set(){}},
    leg:(...a)=>{calls.legs.push(a.slice(2))},
    arm:(...a)=>{calls.arms.push(a.slice(1))},
    pitch:a=>turn(X,a), yaw:a=>turn(Y,a), roll:a=>turn(Z,a)
  }
  return {calls, poses:slingPoses(helpers)}
}

test('the take is the anchors\' own: the same lines give the same shapes',()=>{
  const at=[new Vector3(-9,14,-16),new Vector3(11,13,-17)]
  const a=slingDraw(at), b=slingDraw([at[0].clone(),at[1].clone()])
  assert.deepEqual(a,b,'the same anchors, the same take')
  for(const key of ['pull','release','gain','variation'])
    assert(Number.isFinite(a[key]),key+' is a number')
  assert(a.pull>=0&&a.pull<PULL.length,'a pull family')
  assert(a.release>=0&&a.release<4,'a release family')
  assert(a.gain>=0&&a.gain<3,'a gain family')
})

test('a broken pair still draws a take — one line is enough to choose by',()=>{
  const one=[new Vector3(6,18,-20),null]
  const take=slingDraw(one)
  assert(Number.isFinite(take.pull)&&Number.isFinite(take.release)&&Number.isFinite(take.gain))
  assert.deepEqual(slingDraw(one),take,'stable on the one anchor')
  assert.deepEqual(slingDraw([null,null]),{pull:0,release:0,gain:0,variation:.5},'nothing armed')
})

test('every family of every moment stays reachable across the city',()=>{
  // The anchors walk a grid of midpoints: over enough roofs, each pull,
  // release and gain family must come up — no shape dead in the table.
  const seen={pull:new Set(),release:new Set(),gain:new Set()}
  for(let x=-60;x<=60;x+=13) for(let z=-70;z<=10;z+=17) for(let y=6;y<=40;y+=11) {
    const take=slingDraw([new Vector3(x-5,y,z-6),new Vector3(x+5,y-1,z-7)])
    seen.pull.add(take.pull); seen.release.add(take.release); seen.gain.add(take.gain)
  }
  assert.deepEqual([...seen.pull].sort(),[0,1,2,3],'the four pulls')
  assert.deepEqual([...seen.release].sort(),[0,1,2,3],'the four releases')
  assert.deepEqual([...seen.gain].sort(),[0,1,2],'the three gains')
})

test('family 0 is the shipped draw — the old look stays in the rotation',()=>{
  const stone=PULL[0]
  assert.equal(stone.dip,.08,'the shipped sink')
  assert.equal(stone.lean,.24,'the shipped lean')
  assert.equal(stone.pitch,.3,'the shipped chest tip')
  for(const key of ['shift','coil','head','elbow','raise','wrist'])
    assert.equal(stone[key],0,'the shipped draw adds no '+key)
})

test('the pull table is well-formed and stays inside the body\'s reach',()=>{
  for(const [i,f] of PULL.entries()) {
    for(const key of ['dip','lean','shift','coil','head','pitch','elbow','raise','wrist'])
      assert(Number.isFinite(f[key]),`family ${i}: ${key}`)
    assert(f.dip>=0&&f.dip<=.35,`family ${i}: the sink stays a crouch`)
    assert(f.lean>=0&&f.lean<=.4,`family ${i}: the lean stays a lean`)
    assert(Math.abs(f.shift)<=.12,`family ${i}: the slide stays under the hips`)
    assert(Math.abs(f.coil)<=.4&&Math.abs(f.head)<=.4,`family ${i}: the coil stays a turn of the chest`)
    assert(f.pitch>=0&&f.pitch<=.6,`family ${i}: the chest tips back, not over`)
    assert(f.elbow>=0&&f.elbow<=1&&f.raise>=0&&f.raise<=1,`family ${i}: the fold and the lift are shares`)
  }
})

test('every flight pose draws a whole body and reads a finite face',()=>{
  const {calls,poses}=rig()
  const beat={age:.2,foot:1,count:3}
  const v=new Vector3(3,22,-28)
  for(const [moment,list] of [['release',poses.release],['gain',poses.gain]])
    for(const [i,pose] of list.entries()) {
      calls.spine=0; calls.legs.length=0; calls.arms.length=0
      const face=pose(beat,v,.1)
      assert.equal(calls.spine,1,`${moment} ${i}: the spine once`)
      assert.equal(calls.legs.length,2,`${moment} ${i}: both legs`)
      assert.equal(calls.arms.length,2,`${moment} ${i}: both arms`)
      for(const key of ['aimX','aimY','furrow','drag','jolt'])
        assert(Number.isFinite(face[key]),`${moment} ${i}: ${key}`)
    }
})

test('the families are shapes apart — no two poses draw the same body',()=>{
  const {calls,poses}=rig()
  const beat={age:.24,foot:1,count:3}
  const v=new Vector3(4,26,-31)
  const silhouettes=list=>list.map(pose=>{
    calls.arms.length=0
    pose(beat,v,0)
    return JSON.stringify(calls.arms)
  })
  const releases=silhouettes(poses.release), gains=silhouettes(poses.gain)
  assert.equal(new Set(releases).size,releases.length,'four releases, four bodies')
  assert.equal(new Set(gains).size,gains.length,'three gains, three bodies')
})

test('the poses hold through the yank — young, mid and late in the flight',()=>{
  const {poses}=rig()
  const v=new Vector3(2,30,-24)
  for(const age of [0,.12,.3,.55,.9])
    for(const pose of [...poses.release,...poses.gain]) {
      const face=pose({age,foot:-1,count:1},v,-.14)
      for(const key of ['aimX','aimY','furrow','drag','jolt'])
        assert(Number.isFinite(face[key]),`age ${age}: ${key}`)
    }
})
