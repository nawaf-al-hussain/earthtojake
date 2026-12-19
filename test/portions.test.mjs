import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {inPortions,vertices} from '../src/render/portions.js'

test('the vertices of a draw count its copies, its range and its group',()=>{
  const g=new T.BoxGeometry(),m=new T.MeshBasicMaterial()
  assert.equal(vertices(new T.Mesh(g,m),g,null),36)
  assert.equal(vertices(new T.Mesh(g,m),g,g.groups[0]),6)
  assert.equal(vertices(new T.InstancedMesh(g,m,5),g,null),180)
  const part=g.clone()
  part.setDrawRange(0,12)
  assert.equal(vertices(new T.Mesh(part,m),part,null),12)
  const bare=new T.BufferGeometry().setAttribute('position',new T.BufferAttribute(new Float32Array(9),3))
  assert.equal(vertices(new T.Points(bare,m),bare,null),3)
  const many=new T.InstancedBufferGeometry().copy(g)
  assert(Number.isFinite(vertices(new T.Mesh(many,m),many,null)),'A set with no count of its own yet')
  many.instanceCount=4
  many._maxInstanceCount=9
  assert.equal(vertices(new T.Mesh(many,m),many,null),144)
})

test('a pass is handed over each time a portion has been drawn',()=>{
  const g=new T.BoxGeometry(),o=new T.Mesh(g,new T.MeshBasicMaterial())
  let flushes=0
  const renderer={getContext:()=>({flush(){flushes++}})},counts=[]
  o.onAfterRender=inPortions(100)
  for(let i=0;i<7;i++){
    o.onAfterRender(renderer,null,null,g,o.material,null)
    counts.push(flushes)
  }
  assert.deepEqual(counts,[0,0,1,1,1,2,2])
})
