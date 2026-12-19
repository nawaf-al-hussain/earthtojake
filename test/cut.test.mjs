import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {model,standIn,flat,sewnFrom,buffers} from '../src/player/cut.js'
import {people} from '../src/player/people/index.js'
import {looks} from '../src/player/people/all.js'
import {restain,outfits} from '../src/player/wardrobe.js'

// A scan as packs hold it: position and normal interleaved, the rest apart.
function scan(){
  const n=5
  const block=new T.InterleavedBuffer(new Int16Array(n*8).map((_,i)=>i*7-90),8)
  const geometry=new T.BufferGeometry()
  geometry.setAttribute('position',new T.InterleavedBufferAttribute(block,3,0,true))
  geometry.setAttribute('normal',new T.InterleavedBufferAttribute(block,3,4,true))
  geometry.setAttribute('uv',new T.BufferAttribute(new Uint16Array(n*2).map((_,i)=>i*999),2,true))
  geometry.setAttribute('skinIndex',new T.BufferAttribute(new Uint8Array(n*4).map((_,i)=>i%3),4))
  geometry.setAttribute('skinWeight',new T.BufferAttribute(new Uint8Array(n*4).fill(64),4,true))
  geometry.setIndex([0,1,2,2,3,4])
  const bones=['root','hip','head'].map(name=>Object.assign(new T.Bone(),{name}))
  bones[1].position.set(0,1,0);bones[2].position.set(0,2,0)
  const mesh=new T.SkinnedMesh(geometry)
  mesh.bind(new T.Skeleton(bones))
  mesh.bindMatrix.makeTranslation(0,0.5,0)
  const scene=new T.Group();scene.add(mesh,bones[0])
  bones[0].add(bones[1]);bones[1].add(bones[2])
  return {scene}
}

test('a model sent to the cutting worker reads there as it does on the page',()=>{
  const asset=scan()
  const source=asset.scene.getObjectByProperty('isSkinnedMesh',true)
  const sent=structuredClone(model(asset))
  const there=standIn(sent).scene.getObjectByProperty('isSkinnedMesh',true)
  for(const [name,a] of Object.entries(source.geometry.attributes)){
    const b=there.geometry.getAttribute(name)
    assert.equal(b.itemSize,a.itemSize,name);assert.equal(b.normalized,a.normalized,name);assert.equal(b.count,a.count,name)
    for(let i=0;i<a.count;i++)for(let k=0;k<a.itemSize;k++)assert.equal(b.getComponent(i,k),a.getComponent(i,k),name)
  }
  assert.deepEqual([...there.geometry.index.array],[...source.geometry.index.array])
  assert.deepEqual(there.skeleton.bones.map(b=>b.name),source.skeleton.bones.map(b=>b.name))
  source.skeleton.boneInverses.forEach((m,i)=>assert.ok(m.equals(there.skeleton.boneInverses[i])))
  assert.ok(there.bindMatrix.equals(source.bindMatrix))
})

test('reading a model for the worker leaves the model as it was',()=>{
  const asset=scan()
  const source=asset.scene.getObjectByProperty('isSkinnedMesh',true)
  const before=[...source.geometry.attributes.position.data.array]
  const sent=model(asset)
  sent.attributes.position.array.fill(0)
  for(const array of buffers(sent))assert.ok(array instanceof ArrayBuffer)
  assert.deepEqual([...source.geometry.attributes.position.data.array],before)
})

test('a figure sewn in the worker comes back whole, its parts with it',()=>{
  const geometry=new T.BufferGeometry()
  geometry.setAttribute('position',new T.BufferAttribute(new Float32Array([0,1,2,3,4,5,6,7,8]),3))
  geometry.setAttribute('occlusion',new T.BufferAttribute(new Uint8Array([9,200,255]),1,true))
  geometry.setIndex(new T.BufferAttribute(new Uint32Array([0,1,2]),1))
  const parts=Uint8Array.from([1,2,3])
  const back=sewnFrom(structuredClone(flat({geometry,parts})))
  assert.deepEqual([...back.geometry.attributes.position.array],[0,1,2,3,4,5,6,7,8])
  assert.equal(back.geometry.attributes.occlusion.normalized,true)
  assert.ok(back.geometry.index.array instanceof Uint32Array)
  assert.deepEqual([...back.parts],[1,2,3])
})

test('the cutting worker knows every person who can play',()=>{
  assert.deepEqual(Object.keys(looks).sort(),people.map(p=>p.id).sort())
  for(const p of people)if(p.look)assert.ok(Object.keys(looks[p.id]).length,p.id)
})

test('denim dyed a band of rows at a time is the denim dyed at once',()=>{
  const set=outfits.find(o=>o.id==='moss')
  const pixels=new Uint8ClampedArray(64*64*4).map((_,i)=>(i*37+i*i%251)&255)
  const once=restain(pixels.slice(),set)
  assert.notDeepEqual([...once],[...pixels])
  const banded=pixels.slice(),rows=8*64*4
  for(let b=0;b<8;b++)restain(banded.subarray(b*rows,(b+1)*rows),set)
  assert.deepEqual([...banded],[...once])
})
