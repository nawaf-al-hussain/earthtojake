import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {pad,padded,bufferOf} from '../src/render/pad.js'
import {packer,unpacker} from '../src/world/parcel.js'
import {release} from '../src/render/release.js'
import {shed} from '../src/render/trickle.js'
import {chunk} from '../src/island/perf/chunks.js'

const numbers=a=>Array.from({length:a.count},(_,i)=>{
  const raw=a.isInterleavedBufferAttribute&&a.data.isFloat16BufferAttribute,read=v=>raw?T.DataUtils.fromHalfFloat(v):v
  return [a.getX(i),a.itemSize>1?a.getY(i):0,a.itemSize>2?a.getZ(i):0].map(read)
})
const step=a=>bufferOf(a).array.BYTES_PER_ELEMENT*(a.isInterleavedBufferAttribute?a.data.stride:a.itemSize)

// What a packed batch of the city holds (render/pack.js).
function batch(n=5){
  const g=new T.BufferGeometry(),three=(Type,f)=>Type.from({length:3*n},(_,i)=>f(i))
  g.setAttribute('position',new T.BufferAttribute(three(Float32Array,i=>i/3),3))
  g.setAttribute('normal',new T.BufferAttribute(three(Int16Array,i=>i*1000-7000),3,true))
  g.setAttribute('color',new T.BufferAttribute(three(Uint8Array,i=>i*17),3,true))
  g.setAttribute('surface',new T.Float16BufferAttribute(three(Uint16Array,i=>T.DataUtils.toHalfFloat(i/4)),3))
  g.setIndex([0,1,2,2,3,4])
  return g
}

test('a padded field reads the same numbers in steps of four bytes',()=>{
  const g=batch(),before=Object.fromEntries(Object.entries(g.attributes).map(([k,a])=>[k,numbers(a)]))
  const {position}=g.attributes
  pad(g)
  for(const [k,a] of Object.entries(g.attributes)){
    assert.deepEqual(numbers(a),before[k],k)
    assert.equal(step(a)%4,0,k)
    assert.equal(a.count,5)
    assert.equal(a.itemSize,3,'A colour of four numbers would be another shader')
  }
  assert.equal(g.attributes.position,position,'One that is in step stays as it is')
  assert.equal(g.attributes.surface.data.isFloat16BufferAttribute,true)
  assert.equal(g.attributes.normal.normalized,true)
  const key=padded(new T.BufferAttribute(new Uint16Array([7,8,9]),1))
  assert.deepEqual([step(key),...numbers(key).map(n=>n[0])],[4,7,8,9])
  assert.equal(padded(g.attributes.normal),g.attributes.normal,'Not twice')
})

test('geometries that share a field share its padded buffer, and it crosses from a worker',()=>{
  const a=batch(),b=new T.BufferGeometry().setAttribute('normal',a.attributes.normal),done=new Map()
  pad(a,done);pad(b,done)
  assert.equal(a.attributes.normal,b.attributes.normal)
  const {pack}=packer(),unpack=unpacker(),parcel=pack({g:a},'x')
  unpack.prepare(parcel)
  const {g}=unpack(parcel)
  for(const k of Object.keys(a.attributes))assert.deepEqual(numbers(g.attributes[k]),numbers(a.attributes[k]),k)
  assert.equal(g.attributes.surface.data.isFloat16BufferAttribute,true)
  assert.equal(g.attributes.surface.data.stride,4)
})

test('both ways of letting go pad only when asked, and drop the padded sources once sent',()=>{
  for(const pads of [false,true])for(const way of [
    scene=>release({scene,pads}),
    scene=>shed(scene,{pads})
  ]){
    const scene=new T.Scene(),material=new T.ShaderMaterial({vertexColors:true}),g=batch()
    scene.add(new T.Mesh(g,material))
    way(scene)
    assert.equal(!!g.attributes.normal.isInterleavedBufferAttribute,pads)
    for(const a of Object.values(g.attributes)){
      const buffer=bufferOf(a)
      assert(buffer.array)
      buffer.onUploadCallback()
      assert.equal(buffer.array,null)
      assert.equal(a.count,5)
    }
  }
})

test('wide scenery is padded once it is cut, or sorted to be drawn by its squares in view',()=>{
  for(const pads of [false,true])for(const multi of [false,true]){
    const g=batch(6),root=new T.Scene(),mesh=new T.Mesh(g,new T.MeshBasicMaterial()),attached=[]
    g.attributes.position.array.set([0,0,0, 1,0,0, 0,0,1, 900,0,0, 901,0,0, 900,0,1])
    g.setIndex([0,1,2,3,4,5])
    const before=numbers(g.attributes.surface)
    root.add(mesh)
    assert.equal(chunk(root,{size:100,triangles:1,free:true,pads,runs:{multi,attach:(...a)=>attached.push(a)}}),2)
    const cut=multi?[g.attributes]:mesh.children.map(o=>o.geometry.attributes)
    assert.equal(attached.length,multi?1:0)
    assert.deepEqual(cut.flatMap(a=>numbers(a.surface)),before)
    for(const a of cut)for(const f of [a.normal,a.color,a.surface]){
      assert.equal(step(f)%4===0,pads)
      bufferOf(f).onUploadCallback()
      assert.equal(bufferOf(f).array,null)
    }
  }
})
