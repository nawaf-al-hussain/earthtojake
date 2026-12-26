// The walls' flat fields (bay, house, coat, family) give a face the value
// at one corner, and the page says which where the browser lets it
// (render/open.js, first). The picture is the same either way only while
// every face has the same value at all its corners: checked here on real
// tiles, far regions and the far shores.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,readdirSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {decodeFar,decodeTile} from '../src/island/format.js'
import {wallFeet} from '../src/island/far.js'
import {suppressor} from '../src/island/seams.js'
import {buildFarCity,buildFarBlocks} from '../src/island/farCity.js'
import {shoreBlocks} from '../src/island/water/shores.js'
import {buildTile} from '../src/island/build.js'
import {planFile} from '../src/island/planFile.js'
import {first} from '../src/render/open.js'

const dir = new URL('../data/island/',import.meta.url)
const index = JSON.parse(readFileSync(new URL('index.json',dir)))
const bytes = name => { const b = readFileSync(new URL(name,dir)); return b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength) }
const unzipped = name => { const u = gunzipSync(readFileSync(new URL(name,dir))); return u.buffer.slice(u.byteOffset,u.byteOffset+u.byteLength) }
const far = decodeFar(unzipped(index.files.far)), feet = wallFeet(far,suppressor())
const plan = planFile(bytes('plan.json'))
const tile = (i,j) => decodeTile(unzipped(readdirSync(dir).find(n => n.startsWith(`t${i}_${j}-`))))

const FLAT = ['bay','house','coat','family']
// The faces whose corners differ in a flat field, and how many were read.
function uneven(g) {
  const index = g.index.array, fields = FLAT.map(name => g.attributes[name]).filter(Boolean)
  let odd = 0
  for (let k = 0; k < index.length; k += 3) for (const a of fields) for (let c = 0; c < a.itemSize; c++) {
    const at = i => a.array[index[k+i]*a.itemSize+c]
    if (at(0) !== at(1) || at(0) !== at(2)) odd++
  }
  return {odd,faces:index.length/3,fields:fields.length}
}

test('every wall of the island has its flat fields the same at all its corners', () => {
  let faces = 0
  const check = (g,what,fields) => {
    const r = uneven(g)
    assert.equal(r.fields,fields,what+': its flat fields')
    assert.equal(r.odd,0,what)
    faces += r.faces
  }
  for (const [i,j,simple] of [[-8,-8,true],[0,-8,false],[-16,0,true],[8,0,false]])
    check(buildFarCity(far,index.grid,index.bands,[i,i+8,j,j+8],feet,simple).walls,`far walls ${i},${j}`,2)
  check(buildFarBlocks(shoreBlocks(),{cell:7,solid:true}).walls,'shore walls',2)
  for (const [i,j] of [[0,0],[-1,0],[3,-9]]) check(buildTile(tile(i,j),index.bands,{detail:'base',low:true,plan:plan.near(i,j)}).walls,`walls ${i},${j}`,4)
  assert.ok(faces > 100000,`${faces} faces were read`)
})

test('the page says the first corner where the browser lets it, and nothing where it does not', () => {
  const said = []
  const gl = {getExtension:name => name === 'WEBGL_provoking_vertex' ? {FIRST_VERTEX_CONVENTION_WEBGL:0x8E4D,provokingVertexWEBGL:mode => said.push(mode)} : null}
  assert.equal(first(gl),true)
  assert.deepEqual(said,[0x8E4D])
  assert.equal(first({getExtension:() => null}),false)
})
