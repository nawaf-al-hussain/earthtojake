// How far each wall stands from the street before it (facade/neighbors.js
// gaps): the door goes where it says, so it must say what it always did.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {decodeTile} from '../src/island/format.js'
import {gaps} from '../src/island/facade/neighbors.js'

// The plain way, kept here as the measure: a list of five a stretch.
function plainGaps(t) {
  const segs = []
  for (const s of t.streets ?? []) {
    const p = s.points
    for (let i = 0; i+3 < p.length; i += 2) segs.push([p[i],p[i+1],p[i+2],p[i+3],(s.width ?? 10)/2])
  }
  const out = []
  for (let b = 0; b < t.count; b++) {
    const r = t.rings[b][0], n = r.length/2
    const list = new Float32Array(n).fill(Infinity)
    for (let k = 0; k < n; k++) {
      const q = (k+1)%n, ax = r[2*k], az = r[2*k+1], bx = r[2*q], bz = r[2*q+1]
      const len = Math.hypot(bx-ax,bz-az)
      if (len < .4) continue
      const nx = (bz-az)/len, nz = -(bx-ax)/len, mx = (ax+bx)/2, mz = (az+bz)/2
      for (let d = 1; d <= 40 && list[k] === Infinity; d += 1.5) {
        const x = mx+nx*d, z = mz+nz*d
        for (const [x0,z0,x1,z1,half] of segs) {
          const ex = x1-x0, ez = z1-z0, l2 = ex*ex+ez*ez
          const u = l2 ? Math.max(0,Math.min(1,((x-x0)*ex+(z-z0)*ez)/l2)) : 0
          if (Math.hypot(x-x0-ex*u,z-z0-ez*u) <= half) { list[k] = d; break }
        }
      }
    }
    out.push(list)
  }
  return out
}
const same = (t,label) => {
  const want = plainGaps(t), got = gaps(t)
  assert.equal(got.length,want.length,label)
  let found = 0
  for (const [b,list] of want.entries()) {
    assert.ok(got[b] instanceof Float32Array && got[b].length === list.length,`${label}: building ${b}`)
    assert.equal(Buffer.compare(Buffer.from(got[b].buffer),Buffer.from(list.buffer)),0,`${label}: building ${b}`)
    found += list.filter(v => v < Infinity).length
  }
  return found
}

test('a wall finds the street before it, and none behind it or too far',() => {
  // A house 10 by 10 whose south wall is 6 m from the middle of a street 8 m wide.
  const house = [0,0,10,0,10,10,0,10]
  const t = {count:1,rings:[[house]],streets:[{points:[-50,-6,60,-6],width:8}]}
  const [list] = gaps(t)
  // (the first wall looks south, to the street; the third looks away from it)
  assert.deepEqual(Array.from(list),[2.5,Infinity,Infinity,Infinity])
  same(t,'one house')
  // A street with no width given is 10 m wide; one of no length is a point.
  const more = {count:2,rings:[[house],[[30,0,40,0,40,.1,40,10,30,10]]],
    streets:[{points:[-50,-9,60,-9]},{points:[20,5,20,5],width:6},{points:[45,-30,45,0,50,30,80,30],width:12}]}
  assert.ok(same(more,'three streets') >= 3)
  // No streets, or none read: no wall finds one.
  for (const streets of [[],undefined]) assert.ok(gaps({count:1,rings:[[house]],streets})[0].every(v => v === Infinity))
})

test('the island\'s walls find their streets as the plain way finds them',() => {
  const dir = new URL('../data/island/',import.meta.url)
  const {tiles} = JSON.parse(readFileSync(new URL('index.json',dir)))
  let walls = 0, read = 0
  // A tile in seven, the length of the island.
  for (let k = 0; k < tiles.length; k += 7) {
    let raw = readFileSync(new URL(tiles[k][2],dir))
    try { raw = gunzipSync(raw) } catch {}
    walls += same(decodeTile(raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.byteLength)),'tile '+tiles[k][0]+','+tiles[k][1])
    read++
  }
  assert.ok(read > 100 && walls > 10000,`${walls} walls on a street in ${read} tiles`)
})
