// The far walls no eye can reach (far.js wallFeet), found over the whole
// island in a few long tables: the same walls, to the last bit, as weighing
// them a list a square of ground and an array a building.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {decodeFar} from '../src/island/format.js'
import {wallFeet} from '../src/island/far.js'
import {heightAt} from '../src/island/scale.js'
import {suppressor} from '../src/island/seams.js'

const dir = new URL('../data/island/',import.meta.url)
const index = JSON.parse(readFileSync(new URL('index.json',dir)))
let raw = readFileSync(new URL(index.files.far,dir))
try { raw = gunzipSync(raw) } catch {}
const far = decodeFar(raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.byteLength))

// The plain way, kept here as the measure: an array a building, or null.
function plainFeet(far,skip = null) {
  const CELL = 24, NEAR = 1.2, key = (i,j) => (i+8192)*16384+(j+8192)
  const grid = new Map()
  const edge = (r,k) => { const n = r.length/2, q = (k+1)%n; return [r[2*k],r[2*k+1],r[2*q],r[2*q+1]] }
  const cells = (ax,az,bx,bz,fn) => {
    const i0 = Math.floor(Math.min(ax,bx)/CELL), i1 = Math.floor(Math.max(ax,bx)/CELL)
    const j0 = Math.floor(Math.min(az,bz)/CELL), j1 = Math.floor(Math.max(az,bz)/CELL)
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) fn(key(i,j))
  }
  const rings = Array.from({length:far.count},(_,b) => far.ring(b)), left = new Uint8Array(far.count)
  for (let b = 0; b < far.count; b++) {
    const r = rings[b]
    if (skip?.(far.bin[b],r)) { left[b] = 1; continue }
    for (let k = 0; k < r.length/2; k++) {
      const [ax,az,bx,bz] = edge(r,k)
      cells(ax,az,bx,bz,q => { let l = grid.get(q); if (!l) grid.set(q,l = []); l.push(b,k) })
    }
  }
  const feet = new Array(far.count).fill(null), spans = []
  for (let b = 0; b < far.count; b++) {
    if (left[b]) continue
    const r = rings[b], n = r.length/2, h = heightAt(far.height[b]/10,r[0],r[1],far.id[b])
    for (let k = 0; k < n; k++) {
      const [ax,az,bx,bz] = edge(r,k)
      const len = Math.hypot(bx-ax,bz-az)
      if (len < .3) continue
      const ux = (bx-ax)/len, uz = (bz-az)/len
      spans.length = 0
      cells(ax,az,bx,bz,q => {
        const l = grid.get(q)
        for (let e = 0; e < l.length; e += 2) {
          const o = l[e]
          if (o === b) continue
          const [px,pz,qx,qz] = edge(rings[o],l[e+1])
          const l2 = Math.hypot(qx-px,qz-pz)
          if (l2 < .3 || ((qx-px)*ux+(qz-pz)*uz)/l2 > -.97) continue
          if (Math.abs((px-ax)*uz-(pz-az)*ux) > NEAR || Math.abs((qx-ax)*uz-(qz-az)*ux) > NEAR) continue
          const a = (px-ax)*ux+(pz-az)*uz, c = (qx-ax)*ux+(qz-az)*uz
          const from = Math.max(0,Math.min(a,c)), to = Math.min(len,Math.max(a,c))
          if (to > from) spans.push([from,to,heightAt(far.height[o]/10,rings[o][0],rings[o][1],far.id[o])])
        }
      })
      if (!spans.length) continue
      spans.sort((a,c) => a[0]-c[0])
      let covered = 0, end = 0, low = Infinity
      for (const [from,to,height] of spans) {
        low = Math.min(low,height)
        if (to <= end) continue
        covered += to-Math.max(from,end)
        end = to
      }
      if (covered < .92*len) continue
      feet[b] ??= new Float32Array(n)
      feet[b][k] = low >= h-1 ? Infinity : low
    }
  }
  return feet
}

// Every building's feet alike: free of them, or the same bits wall for wall.
function same(far,skip,label) {
  const want = plainFeet(far,skip), got = wallFeet(far,skip)
  let hidden = 0
  for (let b = 0; b < far.count; b++) {
    const a = want[b], c = got.of(b)
    if (!a || !c) { assert.equal(c,a,`${label}: building ${b}`); continue }
    assert.ok(c instanceof Float32Array && c.length === a.length,`${label}: building ${b}`)
    assert.equal(Buffer.compare(Buffer.from(c.buffer,c.byteOffset,c.byteLength),Buffer.from(a.buffer)),0,`${label}: building ${b}`)
    hidden += a.filter(v => v === Infinity).length
  }
  return hidden
}

test('the island\'s hidden far walls are found as the plain way finds them',() => {
  assert.ok(far.count > 30000)
  assert.ok(same(far,null,'every building') > 30000)
  const skip = suppressor()
  assert.ok(same(far,skip,'the landmarks\' own left out') > 30000)
  // Many left out, so walls come free that had neighbours.
  same(far,bin => bin%3 === 0,'a third left out')
})

test('far walls are weighed alike wherever the buildings stand',() => {
  const rect = (x,z,w,d) => Float32Array.from([x,z,x+w,z,x+w,z+d,x,z+d])
  // A row across the origin and the squares' edges, one wall shared by two
  // neighbours that start at the same place, one building of no size.
  const rings = [rect(-30,-30,20,20),rect(-10,-30,20,8),rect(-10,-30,20,20),rect(10,-30,38,20),rect(-30,-10,78,34),rect(48,-30,.1,.1),
    rect(1000,-2000,24,24),rect(1024,-2000,24,48),new Float32Array(0)]
  const far = {count:rings.length,id:rings.map((_,b) => b+1),bin:rings.map((_,b) => b),height:[120,300,150,90,200,50,400,100,80],
    family:rings.map(() => 0),tile:rings.map(() => 0),ring:b => rings[b]}
  assert.ok(same(far,null,'a row') > 0)
  same(far,bin => bin === 4,'the long one left out')
  same(far,() => true,'all left out')
  assert.equal(wallFeet({count:0,id:[],bin:[],height:[],ring:() => null}).of(0),null)
})
