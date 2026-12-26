// The newer emotes on the real rig, and the flip's drawing rate.
import test from 'node:test'
import assert from 'node:assert/strict'
import {Bone} from 'three'
import {figure,air,V} from './real-rig.js'
import {dance,DANCES} from '../src/player/dance.js'
import {poseHold} from '../src/player/cadence.js'

async function playing(id,seconds){
  const m=await figure()
  const stand=i=>m.step(air({mode:'ground',velocity:V(0,0,0),clearance:0,age:i*m.dt}))
  for(let i=0;i<60;i++)stand(i)
  const rig=dance(m.rig());rig.play(id)
  for(let i=0;i<seconds/m.dt;i++){stand(60+i);rig(m.dt,true,0,false);m.bones[0].updateWorldMatrix(false,true)}
  return m
}

test('the stretch reaches over her head',async()=>{
  const {at}=await playing('stretch',.95)
  for(const k of ['_l','_r'])assert(at('hand'+k).y>at('head').y+.15,'hand over the head')
})

test('the peace sign holds two fingers up beside the face',async()=>{
  const {at}=await playing('peace',1.2)
  const reach=name=>at(name+'_03_r').distanceTo(at('hand_r'))
  assert(reach('index')>reach('ring')+.02 && reach('middle')>reach('ring')+.02)
  assert(at('hand_r').y>at('upperarm_r').y-.05)
})

test('the bow dips the head and comes back up',async()=>{
  const low=(await playing('bow',1.5)).at('head').y, up=(await playing('bow',2.95)).at('head').y
  assert(up-low>.15,'dip '+(up-low).toFixed(2))
})

test('every dance has its own id',()=>{
  assert.equal(new Set(DANCES.map(d=>d.id)).size,DANCES.length)
})

test('a turning body is never held between drawings',()=>{
  const bone=new Bone(),hold=poseHold([bone]),dt=1/60
  const action={mode:'air',velocity:V(0,0,0),clearance:50,move:null,hand:0,anchor:null,age:0}
  for(let i=0;i<60;i++){
    bone.rotation.x=i*.1;const drawn=bone.quaternion.clone()
    assert.equal(hold.apply(i*dt,dt,i===0,action,null,true),false)
    assert(bone.quaternion.angleTo(drawn)<1e-6)
    hold.restore()
  }
})
