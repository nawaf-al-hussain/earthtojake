import test from 'node:test'
import assert from 'node:assert/strict'
import {Float32BufferAttribute,Matrix4,Scene} from 'three'
import {fit} from '../src/crowd/retarget.js'
import {figures} from '../src/crowd/figure.js'
import {actors} from '../src/crowd/actors.js'
import {decode,SHOWN} from '../src/crowd/index.js'
import {poses} from '../src/crowd/poses.js'
import {stances as spiderPose} from '../src/player/spider/stances.js'
import {spiderPattern,spiderDecoded,spiderColours} from './spider-pattern.mjs'

const settle=()=>new Promise(go=>setTimeout(go,0))

test('spider\'s recorded stances mirror the crowd\'s clip layout',() => {
  assert.deepEqual(spiderPose.names,poses.names,'the same joints, in the same places')
  for(const [name,clip] of Object.entries(poses.clips)){
    const mine=spiderPose.clips[name]
    assert.ok(mine,name+' has frames of its own')
    assert.equal(mine.at,clip.at,name+' starts where the picker looks')
    assert.equal(mine.n,clip.n,name+' has the picker\'s frame count')
    if(clip.keys)assert.deepEqual(mine.keys,clip.keys,name+' keys the picker reads')
  }
  // The gait strides are his own calibration, not the recorded rig's.
  assert.ok(spiderPose.clips.walk.stride>2&&spiderPose.clips.walk.stride<2.5)
  assert.ok(spiderPose.clips.run.stride>3.5&&spiderPose.clips.run.stride<4.5)
})

test('the wall\'s frames were captured lying on a wall and are stood back up',() => {
  const s=spiderDecoded(),J=spiderPose.names.length
  const hip=spiderPose.names.indexOf('hip'),head=spiderPose.names.indexOf('head')
  const foot=spiderPose.names.indexOf('foot_l'),ball=spiderPose.names.indexOf('ball_r')
  const wall=spiderPose.clips.wall
  for(let k=0;k<wall.n;k++){
    const f=(wall.at+k)*J*3
    assert.ok(s.joints[f+hip*3+1]>.15&&s.joints[f+hip*3+1]<1.4,'hip upright, frame '+k)
    assert.ok(s.joints[f+head*3+1]>s.joints[f+hip*3+1],'head above hip, frame '+k)
    assert.ok(s.joints[f+foot*3+1]>-.02&&s.joints[f+ball*3+1]>-.02,'feet on the ground, frame '+k)
  }
})

test('the retarget\'s aliases put spider\'s bones under the recorded rules',() => {
  const p=spiderPattern()
  const plan=fit({bones:p.bones,parents:p.bones.map(b=>p.bones.indexOf(b.parent)),
    rest:p.bind,inverses:p.mesh.skeleton.boneInverses},spiderPose.names)
  const kinds=plan.rules.map(r=>r.kind)
  assert.ok(kinds.filter(k=>k===1).length>=10,'the aimed bones swing')
  assert.ok(kinds.filter(k=>k===2).length>=3,'the hip, the chest and the head turn whole')
  // The recorded frames are millimetres; the scale normalizes by the legs —
  // the rig's own leg length, about a metre.
  assert.ok(plan.leg>0.8&&plan.leg<1.1,'a leg of about a metre, for the millimetre frames')
})

test('spider\'s figures read his own stances and suit, not the recorded rig\'s',() => {
  const p=spiderPattern()
  const P={...p,parents:p.bones.map(b=>p.bones.indexOf(b.parent)),seat:new Matrix4(),
    levels:(()=>{const index=p.mesh.geometry.index
      return {index,ranges:[{start:0,count:index.count}]}})()}
  const f=figures({},P,{pigments:[new Float32BufferAttribute(spiderColours(),4)],
    denim:new Float32Array(6),stances:spiderDecoded(),limit:SHOWN})
  assert.equal(f.outfits,1,'one suit, one row of colours')
  const pose=f.uniforms.stances.value
  assert.equal(pose.image.width,p.bones.length*3,'a row of the spider rig\'s bones')
  assert.equal(pose.image.height,spiderDecoded().frames,'every frame, the mirror included')
  for(const v of pose.image.data)assert.ok(Number.isFinite(v),'the posed bones are all finite')
  // The figure's shader: the suit's own, with the crowd's fade and the air.
  assert.ok(f.mesh.material.vertexShader.includes('crowdBone(skinIndex.x)'))
  assert.ok(!f.mesh.material.fragmentShader.includes('texture2D(twill'))
  assert.ok(f.mesh.material.fragmentShader.includes('crowdFade'))
  assert.ok(f.mesh.material.fragmentShader.includes('air(c,'))
  assert.ok(!f.mesh.material.uniforms.twill)
})

test('a size-0 pool — a phone — still gives Spider-Man his light figures',async () => {
  const scene=new Scene()
  const cast=async() => spiderPattern()
  const thin=async(index,position,{share}) => index.slice(0,Math.floor(index.length*share/3)*3||3)
  const c=actors({scene,size:0,cast,wait:settle,dye:()=>({}),thin,stances:decode(),light:{most:SHOWN}})
  for(let i=0;i<400&&!c.ready(0);i++)await settle()
  const f=c.figure(0)
  assert.ok(f,'the regression: spider drawn at the figure level, not skipped')
  assert.equal(c.lights.length,1)
  assert.equal(f.mesh.parent,scene)
  assert.equal(c.stats.built,0,'no full characters built for the pool of none')
  assert.ok(c.stats.light[0]>0)
})
