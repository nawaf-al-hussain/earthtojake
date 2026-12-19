import test from 'node:test'
import assert from 'node:assert/strict'
import {Euler,Matrix4,Quaternion,Vector3} from 'three'
import {fit,solve,library,mirrored,scaleOf} from '../src/crowd/retarget.js'
import {poses} from '../src/crowd/poses.js'
import {pattern} from './crowd-pattern.mjs'

const names=poses.names,J=names.length
function rig(){
  const p=pattern()
  const parents=p.bones.map(b=>p.bones.indexOf(b.parent))
  return {p,rig:{bones:p.bones,parents,rest:p.bind,inverses:p.mesh.skeleton.boneInverses}}
}
// Where the rig's joints are now, as a recorded frame.
function read(p,into=new Float32Array(J*3),frame=0){
  p.bones[0].parent.updateMatrixWorld(true)
  const v=new Vector3()
  names.forEach((n,k)=>{
    v.setFromMatrixPosition(p.bones.find(b=>b.name===n).matrixWorld)
    into.set([v.x,v.y,v.z],(frame*J+k)*3)
  })
  return into
}
const bone=(p,name)=>p.bones.find(b=>b.name===name)
function strike(p){
  const turn=(name,x,y,z)=>bone(p,name).quaternion.setFromEuler(new Euler(x,y,z))
  bone(p,'hip').position.set(.1,.8,-.05)
  turn('hip',.2,.5,-.1);turn('spine_02',.3,0,.1);turn('spine_03',-.1,.4,0);turn('neck',.2,0,.2);turn('head',-.3,.2,0)
  turn('upperarm_l',0,.3,1.1);turn('lowerarm_l',0,-1.2,0);turn('hand_l',.4,0,.3)
  turn('upperarm_r',.5,0,-.9);turn('lowerarm_r',0,.7,0)
  turn('upperleg_l',-1,0,.1);turn('lowerleg_l',1.3,0,0);turn('foot_l',-.4,0,0)
  turn('upperleg_r',.6,.1,0);turn('lowerleg_r',.2,0,0);turn('foot_r',.5,0,.1)
}

test('the rig at rest is left at rest', () => {
  const {p,rig:r}=rig()
  const plan=fit(r,names),joints=read(p)
  solve(plan,joints,J,0)
  plan.turns.forEach((q,i)=>assert.ok(Math.abs(Math.abs(q.w)-1)<1e-9||q.angleTo(new Quaternion())<1e-4,p.bones[i].name+' is turned'))
  plan.spots.forEach((s,i)=>assert.ok(s.distanceTo(plan.at[i])<1e-6,p.bones[i].name+' has moved'))
  // Every matrix is then the mesh as it was bound.
  const lib=library(plan,joints,J,1)
  for(let i=0;i<plan.n;i++)for(let k=0;k<12;k++)assert.ok(Math.abs(lib[i*12+k]-(k%5===0?1:0))<1e-5)
})

test('a pose puts every recorded joint where it was recorded', () => {
  const {p,rig:r}=rig()
  const plan=fit(r,names)
  strike(p)
  const joints=read(p)
  solve(plan,joints,J,0)
  names.forEach((n,k)=>{
    const i=p.bones.indexOf(bone(p,n))
    const d=Math.hypot(plan.spots[i].x-joints[k*3],plan.spots[i].y-joints[k*3+1],plan.spots[i].z-joints[k*3+2])
    assert.ok(d<1e-6,n+' is '+d+' m off')
  })
  // The fingers and the face go with the hand and the head.
  const tip=p.bones.indexOf(bone(p,'index_end_l')),hand=p.bones.indexOf(bone(p,'hand_l'))
  assert.ok(Math.abs(plan.spots[tip].distanceTo(plan.spots[hand])-plan.at[tip].distanceTo(plan.at[hand]))<1e-9)
  // The skinning matrix of a bone carries its own place at rest to where it is.
  const lib=library(plan,joints,J,1),m=new Matrix4()
  for(const i of [hand,tip,p.bones.indexOf(bone(p,'foot_r')),p.bones.indexOf(bone(p,'head'))]){
    const e=lib.subarray(i*12,i*12+12)
    m.set(e[0],e[1],e[2],e[3],e[4],e[5],e[6],e[7],e[8],e[9],e[10],e[11],0,0,0,1)
    assert.ok(plan.at[i].clone().applyMatrix4(m).distanceTo(plan.spots[i])<1e-6)
    // And only turns it: nothing is stretched.
    assert.ok(Math.abs(m.determinant()-1)<1e-6)
  }
})

test('the hips and chest face the way the frame does', () => {
  const {p,rig:r}=rig()
  const plan=fit(r,names)
  bone(p,'hip').quaternion.setFromEuler(new Euler(0,1.1,0))
  solve(plan,read(p),J,0)
  const q=plan.turns[p.bones.indexOf(bone(p,'hip'))]
  assert.ok(q.angleTo(new Quaternion().setFromEuler(new Euler(0,1.1,0)))<1e-6)
  const head=plan.turns[p.bones.indexOf(bone(p,'head'))]
  assert.ok(head.angleTo(q)<1e-6)
})

test('a taller person keeps their own size', () => {
  const {p,rig:r}=rig()
  const plan=fit(r,names)
  const small=read(p).map(v=>v*.8)
  assert.ok(Math.abs(scaleOf(plan,small,J,1)-1.25)<1e-6)
  solve(plan,small,J,0,scaleOf(plan,small,J,1))
  const hip=p.bones.indexOf(bone(p,'hip')),foot=p.bones.indexOf(bone(p,'foot_l'))
  assert.ok(plan.spots[hip].distanceTo(plan.at[hip])<1e-6)
  assert.ok(plan.spots[foot].distanceTo(plan.at[foot])<1e-6)
})

test('the other hand holds the mirrored frame', () => {
  const {p}=rig()
  strike(p)
  const joints=new Float32Array(2*J*3)
  read(p,joints,0)
  mirrored(joints,names,0,joints,1)
  const l=names.indexOf('hand_l'),rr=names.indexOf('hand_r'),h=names.indexOf('head')
  assert.equal(joints[(J+rr)*3],-joints[l*3])
  assert.equal(joints[(J+rr)*3+1],joints[l*3+1])
  assert.equal(joints[(J+h)*3],-joints[h*3])
})

test('the recorded poses fit the rig without a bone leaving the body', () => {
  const {p,rig:r}=rig()
  const plan=fit(r,names)
  const bytes=Uint8Array.from(atob(poses.data),c=>c.charCodeAt(0))
  const joints=Float32Array.from(new Int16Array(bytes.buffer),v=>v/1000)
  const frames=joints.length/(J*3)
  const lib=library(plan,joints,J,frames)
  assert.equal(lib.length,frames*plan.n*12)
  for(const v of lib)assert.ok(Number.isFinite(v))
  const hip=p.bones.indexOf(bone(p,'hip'))
  for(let f=0;f<frames;f++){
    solve(plan,joints,J,f,scaleOf(plan,joints,J,frames))
    for(const s of plan.spots)assert.ok(s.distanceTo(plan.spots[hip])<1.6)
  }
})
