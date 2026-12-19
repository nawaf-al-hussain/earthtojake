import test from 'node:test'
import assert from 'node:assert/strict'
import {Float32BufferAttribute,Scene} from 'three'
import {vertexOf,fragmentOf,lightest,figures} from '../src/crowd/figure.js'
import {actors} from '../src/crowd/actors.js'
import {decode,SHOWN} from '../src/crowd/index.js'
import {layers} from '../src/player/layers.js'
import {poses} from '../src/crowd/poses.js'
import {looks} from '../src/game/look.js'
import {pattern} from './crowd-pattern.mjs'

const outfits=looks.outfit.length
// A person as the characters prepare them, under the character's own paint.
function person(vertices=64,count=30){
  const p=pattern(vertices)
  p.mesh.material=layers({})
  const index=p.mesh.geometry.index
  return {...p,parents:p.bones.map(b=>p.bones.indexOf(b.parent)),seat:p.hang,
    levels:{index,ranges:[{start:0,count:index.count},{start:index.count-count,count}]}}
}

test('the character\'s own shaders take the changes a light figure needs', () => {
  const m=layers({})
  const vertex=vertexOf(m.vertexShader,outfits),fragment=fragmentOf(m.fragmentShader)
  for(const gone of ['modelMatrix','#include <skin','attribute vec4 pigment'])assert.ok(!vertex.includes(gone),gone)
  for(const kept of ['crowdBone(skinIndex.x)','texelFetch(tones','crowdModel*vec4(transformed,1.)','swatch=pigment'])assert.ok(vertex.includes(kept),kept)
  assert.ok(!fragment.includes('texture2D(twill'))
  assert.ok(fragment.includes('vec3 front=denimFront;')&&fragment.includes('vec3 back=denimBack;'))
  assert.ok(fragment.includes('air(c,'))
  // Nothing is declared twice: a name the figures add is not one of the
  // character's own.
  const declared=source=>[...source.replace(/\/\/.*$/gm,'').matchAll(/^\s*(?:uniform|attribute|varying)\s+(?:(?:highp|mediump|lowp)\s+)?\w+\s+([^;]+);/gm)]
    .flatMap(m=>m[1].split(',').map(n=>n.trim().replace(/\[.*$/,'')))
  for(const source of [vertex,fragment]){
    const names=declared(source)
    assert.ok(names.length>20)
    assert.deepEqual(names.filter((n,i)=>names.indexOf(n)!==i),[])
  }
  // A shader that is no longer the one these were written against says so.
  assert.throws(()=>vertexOf('void main(){}',outfits))
  assert.throws(()=>fragmentOf('void main(){}'))
})

test('only the vertices of the lightest level are kept', () => {
  const p=pattern(64),g=p.mesh.geometry
  const position=g.getAttribute('position')
  for(let i=0;i<64;i++)position.setXYZ(i,i,2*i,3*i)
  const index=g.index.array
  const {kept,index:lean,attributes}=lightest(g,index,{start:30,count:12})
  assert.ok(kept.length<=12&&kept.length>=3)
  assert.equal(lean.length,12)
  for(let i=0;i<12;i++){
    assert.equal(kept[lean[i]],index[30+i])
    assert.equal(attributes.position.getY(lean[i]),2*index[30+i])
  }
  assert.ok(!attributes.pigment)
  assert.equal(attributes.skinIndex.array.constructor,Uint16Array)
  assert.equal(attributes.skinIndex.count,kept.length)
})

test('a person\'s figures are one mesh of their lightest level, a frame a row', () => {
  const P=person()
  const stances=decode()
  const pigments=looks.outfit.map((_,o)=>new Float32BufferAttribute(Float32Array.from({length:64*4},(_,i)=>i%4===3?8:o/10),4))
  const f=figures({},P,{pigments,denim:new Float32Array(outfits*6),stances,limit:SHOWN})
  assert.equal(f.triangles,10)
  assert.equal(f.limit,SHOWN)
  assert.equal(f.mesh.geometry.index.count,30)
  const u=f.mesh.material.uniforms
  assert.equal(u.stances.value.image.height,stances.frames)
  assert.equal(u.stances.value.image.width,P.bones.length*3)
  assert.equal(u.tones.value.image.height%outfits,0)
  // Each outfit's colours begin its own rows.
  const rows=u.tones.value.image.height/outfits,wide=u.tones.value.image.width
  for(let o=0;o<outfits;o++){
    assert.ok(Math.abs(u.tones.value.image.data[o*rows*wide*4]-o/10)<1e-6)
    assert.equal(u.tones.value.image.data[o*rows*wide*4+3],8)
  }
  assert.ok(!('twill' in u))
  assert.equal(f.mesh.visible,false)
  f.count=3;f.commit()
  assert.equal(f.mesh.geometry.instanceCount,3)
  assert.equal(f.mesh.visible,true)
  f.count=0;f.commit()
  assert.equal(f.mesh.visible,false)
})

test('the swing\'s frames follow again, mirrored, for the other hand', () => {
  const s=decode(),J=poses.names.length,swing=poses.clips.swing
  assert.equal(s.frames,s.recorded+swing.n)
  assert.equal(s.joints.length,s.frames*J*3)
  const l=poses.names.indexOf('hand_l'),r=poses.names.indexOf('hand_r')
  for(let k=0;k<swing.n;k++){
    const a=((swing.at+k)*J+l)*3,b=((swing.at+k+s.other)*J+r)*3
    assert.equal(s.joints[b],-s.joints[a])
    assert.equal(s.joints[b+1],s.joints[a+1])
    assert.equal(s.joints[b+2],s.joints[a+2])
  }
})

test('a person has their light figures before their characters, and with none', async () => {
  const settle=()=>new Promise(go=>setTimeout(go,0))
  const scene=new Scene()
  const cast=async()=>{const p=pattern();p.mesh.material=layers({});return p}
  const thin=async(index,position,{share})=>index.slice(0,Math.floor(index.length*share/3)*3||3)
  const c=actors({scene,size:0,cast,wait:settle,dye:()=>({}),thin,stances:decode(),light:{most:SHOWN}})
  assert.equal(c.figure(1),null)
  for(let i=0;i<400&&!c.ready(1);i++)await settle()
  const f=c.figure(1)
  assert.ok(f)
  assert.equal(c.lights.length,1)
  assert.equal(f.mesh.parent,scene)
  assert.equal(c.stats.built,0)
  assert.deepEqual(c.stats.light,[f.triangles])
  // An outfit's trousers colour stands for a denim that cannot be read.
  const d=f.uniforms.denim.value
  assert.ok(d.some(v=>v>0))
  for(let o=0;o<outfits;o++)for(let k=0;k<3;k++)assert.equal(d[o*6+k],d[o*6+3+k])
})
