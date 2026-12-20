import test from 'node:test'
import assert from 'node:assert/strict'
import {BufferAttribute,BufferGeometry,Int8BufferAttribute,Uint16BufferAttribute} from 'three'
import {split,spread} from '../src/island/perf/chunks.js'

// The plain way to cut a geometry into squares, vertex by vertex: what the
// fast one must give, value for value and in the same order.
function plainly(g,size) {
  const index = g.index.array, p = g.attributes.position.array, cells = new Map()
  for (let t = 0; t < index.length; t += 3) {
    const mid = axis => Math.floor((p[3*index[t]+axis]+p[3*index[t+1]+axis]+p[3*index[t+2]+axis])/3/size)
    const key = mid(0)+','+mid(2)
    if (!cells.has(key)) cells.set(key,[])
    cells.get(key).push(index[t],index[t+1],index[t+2])
  }
  return [...cells.values()].map(corners => {
    const order = [...new Set(corners)], at = new Map(order.map((old,k) => [old,k]))
    const attributes = Object.fromEntries(Object.entries(g.attributes).map(([name,{array,itemSize}]) =>
      [name,order.flatMap(old => Array.from(array.subarray(old*itemSize,(old+1)*itemSize)))]))
    return {index:corners.map(old => at.get(old)),attributes}
  })
}

// A geometry of random triangles with attributes of several widths, some of
// them views that start part-way into a larger buffer.
function sample(random,vertices,triangles,reach) {
  const g = new BufferGeometry()
  const fill = (array,value) => { for (let k = 0; k < array.length; k++) array[k] = value(); return array }
  g.setAttribute('position',new BufferAttribute(fill(new Float32Array(new ArrayBuffer(vertices*12+8),8,vertices*3),() => (random()-.5)*reach),3))
  g.setAttribute('normal',new Int8BufferAttribute(fill(new Int8Array(vertices*3),() => random()*255-127),3,true))
  g.setAttribute('uv',new Uint16BufferAttribute(fill(new Uint16Array(new ArrayBuffer(vertices*4+2),2,vertices*2),() => random()*65535),2,true))
  g.setIndex(new BufferAttribute(fill(new Uint32Array(triangles*3),() => Math.floor(random()*vertices)),1))
  return g
}

test('cutting into squares gives the plain way\'s squares, value for value',() => {
  let seed = 7
  const random = () => (seed = seed*16807%2147483647)/2147483647
  for (const [vertices,triangles,reach,size] of [[40,90,900,250],[600,300,4000,1000],[3000,5000,9000,2500],[60,120,9e8,2500]]) {
    const g = sample(random,vertices,triangles,reach), want = plainly(g,size), got = split(g,size)
    assert.equal(spread(g,size),want.length)
    assert.equal(got.length,want.length)
    got.forEach((piece,k) => {
      assert.deepEqual(Array.from(piece.index.array),want[k].index)
      for (const [name,source] of Object.entries(g.attributes)) {
        const made = piece.attributes[name]
        assert.deepEqual(Array.from(made.array),want[k].attributes[name],name)
        assert.equal(made.array.constructor,source.array.constructor)
        assert.equal(made.normalized,source.normalized)
      }
    })
  }
})

test('long runs of neighbouring vertices are copied whole',() => {
  const n = 200, g = new BufferGeometry(), position = new Float32Array(n*9), index = new Uint32Array(n*3)
  for (let k = 0; k < n*3; k++) { position.set([k < n*1.5 ? k%7 : 5000+k%7,k,k%5],k*3); index[k] = k }
  g.setAttribute('position',new BufferAttribute(position,3)); g.setIndex(new BufferAttribute(index,1))
  const got = split(g,2500), want = plainly(g,2500)
  assert.equal(got.length,2)
  got.forEach((piece,k) => assert.deepEqual(Array.from(piece.attributes.position.array),want[k].attributes.position))
})

test('a geometry within one square is left alone',() => {
  const g = new BufferGeometry()
  g.setAttribute('position',new BufferAttribute(new Float32Array([1,0,1,2,0,1,1,0,2]),3)); g.setIndex([0,1,2])
  assert.equal(split(g,2500),null)
})
