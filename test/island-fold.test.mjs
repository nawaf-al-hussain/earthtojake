// On an Apple card the island's fields are padded to steps of four bytes
// (render/pad.js), and the surface's kind and the far tier's cell folded
// into the room that leaves: the shader must read the same numbers, to the
// bit, from real regions of the island, the far shores and real tiles.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import * as T from 'three'
import {decodeFar} from '../src/island/format.js'
import {wallFeet} from '../src/island/far.js'
import {suppressor} from '../src/island/seams.js'
import {buildFarCity,buildFarBlocks} from '../src/island/farCity.js'
import {shoreBlocks} from '../src/island/water/shores.js'
import {pad,padded,folded,bufferOf} from '../src/render/pad.js'
import {free} from '../src/render/free.js'
import {chunk} from '../src/island/perf/chunks.js'
import {readdirSync} from 'node:fs'
import {decodeTile} from '../src/island/format.js'
import {buildTile} from '../src/island/build.js'
import {planFile} from '../src/island/planFile.js'

const dir = new URL('../data/island/',import.meta.url)
const index = JSON.parse(readFileSync(new URL('index.json',dir)))
let raw = readFileSync(new URL(index.files.far,dir))
try { raw = gunzipSync(raw) } catch {}
const far = decodeFar(raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.byteLength))
const feet = wallFeet(far,suppressor())
const planBytes = readFileSync(new URL('plan.json',dir)), plan = planFile(planBytes.buffer.slice(planBytes.byteOffset,planBytes.byteOffset+planBytes.byteLength))
const tile = (i,j) => {
  const f = readdirSync(dir).find(n => n.startsWith(`t${i}_${j}-`))
  const u = gunzipSync(readFileSync(new URL(f,dir)))
  return decodeTile(u.buffer.slice(u.byteOffset,u.byteOffset+u.byteLength))
}
const f32 = Math.fround

// What a vertex shader is given for each field, vertex by vertex: a 16-bit
// float as its bits, a normalized byte as the float the card makes of it.
function given(a) {
  const n = a.count, size = a.itemSize, out = []
  const array = bufferOf(a).array, stride = a.isInterleavedBufferAttribute ? a.data.stride : size, at = a.offset ?? 0
  const half = a.isFloat16BufferAttribute || a.data?.isFloat16BufferAttribute
  for (let i = 0; i < n; i++) for (let c = 0; c < size; c++) {
    const v = array[i*stride+at+c]
    out.push(half ? v : a.normalized ? (array instanceof Int8Array ? Math.max(-1,f32(v/127)) : f32(v/255)) : v)
  }
  return out
}
// The surface (kind, glow, shade) and cell as the material reads them:
// from their own fields, or folded (render/wash.vert; FOLDED_CELL where
// the geometry kept a cell).
const byte = v => Math.floor(f32(f32(v)*255)+.5)
function surfaceOf(g) {
  const {color,surface,cell,shine,bearing} = g.attributes, n = color.count, out = []
  if (surface) {
    const s = given(surface), c = cell ? given(cell) : null
    for (let i = 0; i < n; i++) out.push(T.DataUtils.fromHalfFloat(s[3*i]),s[3*i+1],s[3*i+2],c ? T.DataUtils.fromHalfFloat(c[i]) : 0)
  } else {
    const a = given(color), s = given(shine), b = bearing ? given(bearing) : null
    for (let i = 0; i < n; i++) {
      // int(color.a*255.+.5)+256*int(bearing.w*127.+.5), as the shader has it.
      const word = byte(a[4*i+3])+(b ? 256*Math.floor(f32(f32(b[4*i+3])*127)+.5) : 0)
      out.push(b ? word&15 : word,s[2*i],s[2*i+1],b ? word>>4 : 0)
    }
  }
  return out
}
const same = (a,b,what) => {
  assert.equal(a.length,b.length,what)
  for (let k = 0; k < a.length; k++) if (!Object.is(a[k],b[k])) assert.fail(`${what} differs at ${k}: ${a[k]} ${b[k]}`)
}
// Every field the shader reads, the colour's and the normal's three bytes.
function read(g) {
  const out = {surface:surfaceOf(g),index:Array.from(g.index.array)}
  for (const [name,a] of Object.entries(g.attributes)) {
    if (['surface','cell','shine','bearing'].includes(name)) continue
    out[name] = name === 'color' && a.itemSize === 4 ? given(a).filter((x,k) => k%4 < 3) : given(a)
  }
  return out
}
const bytes = g => new Set([g.index,...Object.values(g.attributes)].map(bufferOf)).values().reduce((n,b) => n+b.array.byteLength,0)
// Each field padded on its own, as before the fold.
const apart = g => Object.values(g.attributes).reduce((n,a) => n+bufferOf(padded(a.clone())).array.byteLength,g.index.array.byteLength)
// Folded and padded as a worker does, each array it replaces let go at once
// (render/free.js), so nothing may be read from one after it is handed back.
const check = (g,what,plain = false) => {
  const before = read(g), was = apart(g)
  if (plain) assert.equal(folded(g,undefined,free,true),true)
  pad(g,undefined,null,free)
  assert.equal(g.attributes.cell,undefined,what+': the cell has gone')
  assert.equal(g.attributes.surface,undefined,what+': and the surface')
  assert.equal(g.attributes.color.itemSize,4,what)
  for (const a of Object.values(g.attributes)) {
    const step = bufferOf(a).array.BYTES_PER_ELEMENT*(a.isInterleavedBufferAttribute ? a.data.stride : a.itemSize)
    assert.equal(step%4,0,what+': in steps of four bytes')
    assert.equal(((a.offset ?? 0)*bufferOf(a).array.BYTES_PER_ELEMENT)%4,0,what+': at a place of four bytes')
  }
  const after = read(g)
  for (const k of Object.keys(before)) same(after[k],before[k],what+' '+k)
  return {was,now:bytes(g),vertices:g.attributes.position.count}
}

test('real far regions read the same numbers folded as from their own fields', () => {
  let was = 0, now = 0, vertices = 0, kinds = new Set(), cells = new Set()
  for (const [i,j,simple] of [[-8,-8,true],[0,-8,false],[-16,0,true],[8,0,false]]) {
    const r = buildFarCity(far,index.grid,index.bands,[i,i+8,j,j+8],feet,simple)
    for (const [g,what] of [[r.walls,'walls'],[r.decks,'roofs']]) {
      assert.ok(g?.attributes.position.count > 1000,what)
      const s = surfaceOf(g)
      for (let k = 0; k < s.length; k += 4) { kinds.add(s[k]); cells.add(s[k+3]) }
      const m = check(g,`${what} ${i},${j}`)
      was += m.was; now += m.now; vertices += m.vertices
    }
  }
  assert.ok(kinds.size > 3 && cells.size > 20,`many kinds (${kinds.size}) and cells (${cells.size}) were read`)
  // Eight bytes a vertex fewer than padding each field on its own.
  assert.equal(was-now,8*vertices)
})

test('the far shores fold too, cut into squares as the page cuts them', () => {
  const r = buildFarBlocks(shoreBlocks(),{cell:7,solid:true})
  for (const [g,what] of [[r.walls.clone(),'shore walls'],[r.decks.clone(),'shore roofs']]) check(g,what)
  // The page pads the squares it cuts (perf/chunks.js): folded there as well.
  const root = new T.Scene(), mesh = new T.Mesh(r.walls,new T.MeshBasicMaterial())
  root.add(mesh)
  assert.ok(chunk(root,{pads:true,free:true,triangles:1000}) > 1)
  for (const square of mesh.children) {
    assert.equal(square.geometry.attributes.cell,undefined)
    assert.equal(square.geometry.attributes.color.itemSize,4)
  }
})

test('a tile\'s trim and layers read the same numbers folded', () => {
  let was = 0, now = 0, vertices = 0, kinds = new Set()
  for (const [i,j] of [[0,0],[-1,0]]) for (const detail of ['base','mid','fine']) {
    const r = buildTile(tile(i,j),index.bands,{detail,low:true,plan:plan.near(i,j)})
    for (const [g,name] of [[r.solid,'trim'],...r.layers.map(l => [l.geometry,l.name])]) {
      // The sheets' layers keep fields of 32-bit floats, which fold no way.
      if (!(g?.attributes.color.array instanceof Uint8Array)) { if (g) assert.equal(folded(g,undefined,null,true),false); continue }
      for (const k of surfaceOf(g).filter((x,n) => n%4 === 0)) kinds.add(k)
      const m = check(g,`${i},${j} ${detail} ${name}`,true)
      was += m.was; now += m.now; vertices += m.vertices
    }
  }
  assert.ok(kinds.size > 5 && vertices > 300000,`${kinds.size} kinds, ${vertices} vertices`)
  // Four bytes a vertex fewer: the surface's half to spare and its kind.
  assert.equal(was-now,4*vertices)
})

test('a geometry is folded only where its kinds fit a byte and nothing else shares its fields', () => {
  const g = buildFarBlocks(shoreBlocks().slice(0,3),{cell:3}).decks
  const odd = g.clone()
  odd.attributes.surface.array[0] = T.DataUtils.toHalfFloat(2.5)
  assert.equal(folded(odd),false)
  // Beside a cell, a kind past 15 or a cell past 2047 does not fit.
  const wide = g.clone(), far = g.clone()
  wide.attributes.surface.array[0] = T.DataUtils.toHalfFloat(16)
  far.attributes.cell.array[0] = T.DataUtils.toHalfFloat(2048)
  assert.equal(folded(wide),false)
  assert.equal(folded(far),false)
  // Without a cell, only where asked.
  const plain = g.clone()
  plain.deleteAttribute('cell')
  assert.equal(folded(plain),false)
  assert.equal(folded(plain,undefined,null,true),true)
  const shared = g.clone(), done = new Map([[shared.attributes.color,shared.attributes.color]])
  assert.equal(folded(shared,done),false)
  assert.equal(folded(g),true)
  assert.equal(folded(g),false,'not twice')
})
