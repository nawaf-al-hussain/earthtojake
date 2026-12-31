// The drawing is eased over a jump between poses, and left alone otherwise.
import test from 'node:test'
import assert from 'node:assert/strict'
import {Bone,Group,Vector3} from 'three'
import {ease} from '../src/player/ease.js'

const dt=1/60
function arm(){
  const root=new Group()
  const bones=['hip','spine_01','upperarm_l','lowerarm_l','hand_l'].map(name=>Object.assign(new Bone(),{name}))
  bones.forEach((b,i)=>{ (i?bones[i-1]:root).add(b); if(i)b.position.y=.2 })
  return {root,bones,smooth:ease(root,bones)}
}
// One frame as the game runs it: the solvers pose from nothing, then the ease.
function frame(rig,angle,key='air',reset=false){
  rig.smooth.restore()
  rig.bones[2].rotation.set(0,0,angle)
  rig.smooth.apply(dt,reset,false,key)
  return rig.bones[2].rotation.z
}

test('motion that carries on is drawn as the solver asked',()=>{
  const rig=arm()
  frame(rig,0,'air',true)
  let a=0
  for(let i=1;i<60;i++){
    a+=Math.min(.45,i*.05)
    const want=Math.atan2(Math.sin(a),Math.cos(a)), drawn=frame(rig,want)
    assert(Math.abs(drawn-want)<1e-6,'frame '+i)
  }
})

test('a jump between poses is crossed over several frames and arrives',()=>{
  const rig=arm()
  frame(rig,0,'air',true)
  let last=0, biggest=0
  for(let i=0;i<20;i++){
    const drawn=frame(rig,1.5)
    biggest=Math.max(biggest,Math.abs(drawn-last))
    last=drawn
  }
  assert(biggest<.4,'largest step '+biggest.toFixed(2))
  assert(Math.abs(last-1.5)<1e-6,'arrived')
})

test('a change of state is eased, and the hips do not teleport',()=>{
  const rig=arm()
  frame(rig,0,'air',true)
  rig.smooth.restore()
  rig.bones[0].position.y=-.4
  rig.smooth.apply(dt,false,false,'land')
  assert(rig.bones[0].position.y>-.1,'starts from where it was')
  rig.smooth.restore()
  assert.equal(rig.bones[0].position.y,-.4,'the solver gets its own pose back')
})

test('a quarter turn of the whole figure is not drawn in one frame',()=>{
  const rig=arm()
  frame(rig,0,'ground',true)
  rig.root.rotation.y=Math.PI/2
  rig.smooth.restore()
  rig.smooth.apply(dt,false,false,'wall')
  rig.root.updateMatrixWorld(true)
  const facing=new Vector3(0,0,1).transformDirection(rig.bones[0].matrixWorld)
  assert(facing.z>.9,'still facing where she was on the first frame')
})
