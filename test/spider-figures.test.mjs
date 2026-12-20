// The native Spider-Man's crowd tests: his pattern is the standard shape now
// (the layout rig, the hands as sockets, no kind, no clip bank), so the
// crowd draws him exactly like any other person — including on a phone,
// where only the light figures exist.
import test from 'node:test'
import assert from 'node:assert/strict'
import {Float32BufferAttribute,Matrix4,Scene} from 'three'
import {figures} from '../src/crowd/figure.js'
import {actors} from '../src/crowd/actors.js'
import {decode,SHOWN} from '../src/crowd/index.js'
import {spiderPattern} from './spider-pattern.mjs'
import {names} from './crowd-pattern.mjs'

const settle=()=>new Promise(go=>setTimeout(go,0))

test('the native spider pattern carries the standard fields',() => {
  const p=spiderPattern()
  assert.deepEqual(p.bones.map(b=>b.name),names,'the layout rig, in the layout order')
  assert.equal(p.bind.length,p.bones.length,'a bind per bone')
  assert.equal(p.exits.length,2,'two web sockets')
  for(const [socket] of p.exits)
    assert.equal(socket.bone.name.startsWith('hand'),true,'a socket on a hand')
  assert.equal(p.kind,'spider','the suit fragment adapter rides the pattern')
  assert.equal(typeof p.figureFragment,'function','the suit\'s own figure fragment')
  assert.equal(p.clips,undefined,'no clip bank: the crowd\'s own stances serve')
  assert.ok(p.hang.isMatrix4,'the frame the bones hang in')
})

test('figures draw him through the standard path',() => {
  const p=spiderPattern()
  const P={...p,parents:p.bones.map(b=>p.bones.indexOf(b.parent)),
    seat:new Matrix4(),
    levels:(()=>{const index=p.mesh.geometry.index
      return {index,ranges:[{start:0,count:index.count}]}})()}
  const f=figures({},P,{pigments:[new Float32BufferAttribute(p.bones.length*4,4)],
    denim:new Float32Array(6),stances:decode(),limit:SHOWN})
  assert.equal(f.outfits,1,'one suit, one row of colours')
  const pose=f.uniforms.stances.value
  assert.ok(Number.isFinite(pose.image.data[0]),'the posed bones are finite')
  // The standard figure shader, with the crowd's fade and the air.
  assert.ok(f.mesh.material.vertexShader.includes('crowdBone(skinIndex.x)'))
  assert.ok(f.mesh.material.fragmentShader.includes('crowdFade'))
  assert.ok(f.mesh.material.fragmentShader.includes('air(c,'))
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
