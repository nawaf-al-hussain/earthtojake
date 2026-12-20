import test from 'node:test'
import assert from 'node:assert/strict'
import {cell,hold} from '../src/island/perf/cell.js'
import {prepare} from '../src/game/motion/geometry.js'

// A square as it was kept: room for eight shapes from the start.
const before = () => ({shapes:[],at:new Float32Array(6*8)})
function held(bucket,shape) {
  const n = bucket.shapes.push(shape)-1
  if (6*n+6 > bucket.at.length) {
    const wider = new Float32Array(bucket.at.length*2)
    wider.set(bucket.at)
    bucket.at = wider
  }
  const at = bucket.at, k = 6*n
  at[k] = shape.minX-.01; at[k+1] = shape.maxX+.01
  at[k+2] = shape.minZ-.01; at[k+3] = shape.maxZ+.01
  at[k+4] = shape.minY-.01; at[k+5] = shape.maxY+.01
}
// What a query hands on of a square (island/index.js, query): the shapes in the box, in the order they came.
function scan({shapes,at},x0,z0,x1,z1,y0 = -Infinity,y1 = Infinity) {
  const over = []
  for (let k = 0, n = 0, end = shapes.length; n < end; n++, k += 6)
    if (at[k] <= x1 && at[k+1] >= x0 && at[k+2] <= z1 && at[k+3] >= z0 && at[k+4] <= y1 && at[k+5] >= y0) over.push(shapes[n])
  return over
}
function blocks(count,seed = 7) {
  let s = seed
  const u = () => (s = (s*1664525+1013904223)%4294967296)/4294967296
  return Array.from({length:count},(_,k) => prepare({},{x:u()*64-32,y:u()*60,z:u()*64-32,w:2+u()*40,h:3+u()*120,d:2+u()*40,
    yaw:k%3 ? u()*6.28 : 0,r:0,slope:0,tag:'building',grip:true,roof:true},k+1,false))
}

test('a square of the collider grid holds the same bounds, whatever room it began with',() => {
  for (const count of [0,1,2,3,4,5,8,9,16,17,33,100,1000]) {
    const shapes = blocks(count,count+3), a = before(), b = cell()
    for (const s of shapes) { held(a,s); hold(b,s) }
    assert.equal(b.shapes.length,count)
    assert.deepEqual(b.shapes,a.shapes)
    for (let n = 0; n < count; n++) assert.equal(b.shapes[n],shapes[n],'The shapes themselves, in the order they came')
    assert.deepEqual([...b.at.subarray(0,6*count)],[...a.at.subarray(0,6*count)])
    assert.ok(b.at.length >= 6*count && b.at.length <= Math.max(6,a.at.length))
    let s = 11
    const u = () => (s = (s*1103515245+12345)%2147483648)/2147483648
    for (let q = 0; q < 200; q++) {
      const x = u()*90-45, z = u()*90-45, r = u()*30, y = u()*150, tall = q%4 ? Infinity : u()*40
      const one = scan(a,x-r,z-r,x+r,z+r,q%4 ? -Infinity : y,q%4 ? Infinity : y+tall), other = scan(b,x-r,z-r,x+r,z+r,q%4 ? -Infinity : y,q%4 ? Infinity : y+tall)
      assert.equal(other.length,one.length)
      for (const [k,shape] of one.entries()) assert.equal(other[k],shape)
    }
  }
})

test('a square that holds one shape keeps six numbers, not forty-eight',() => {
  const b = cell()
  assert.equal(b.at.length,6)
  hold(b,blocks(1)[0])
  assert.equal(b.at.length,6)
  hold(b,blocks(2)[1])
  assert.equal(b.at.length,12)
  // A square that is emptied and filled again (a tile let go) starts from what it has.
  const kept = b.shapes.slice(1)
  b.shapes = []
  for (const s of kept) hold(b,s)
  assert.equal(b.shapes.length,1)
  assert.deepEqual([...b.at.subarray(0,6)].map(v => +v.toFixed(2)),[kept[0].minX-.01,kept[0].maxX+.01,kept[0].minZ-.01,kept[0].maxZ+.01,kept[0].minY-.01,kept[0].maxY+.01].map(v => +Math.fround(v).toFixed(2)))
})
