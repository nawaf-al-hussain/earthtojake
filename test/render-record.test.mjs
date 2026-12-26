// A face of four corners told once (render/record.js): the far tier's
// walls leave their vertices for records the shader reads the same
// numbers from. Checked on every far region, as boxes and in outline, and
// on the far shores: each field of each corner, to the bit.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {DataUtils} from 'three'
import {decodeFar} from '../src/island/format.js'
import {wallFeet} from '../src/island/far.js'
import {suppressor} from '../src/island/seams.js'
import {buildFarCity,buildFarBlocks} from '../src/island/farCity.js'
import {shoreBlocks} from '../src/island/water/shores.js'
import {Layer} from '../src/island/build.js'
import {recorded,records,weight,ROW,TEXELS} from '../src/render/record.js'

const read = path => readFileSync(new URL(path,import.meta.url),'utf8')
const dir = new URL('../data/island/',import.meta.url)
const index = JSON.parse(readFileSync(new URL('index.json',dir)))
const unzipped = name => { const u = gunzipSync(readFileSync(new URL(name,dir))); return u.buffer.slice(u.byteOffset,u.byteOffset+u.byteLength) }

// A geometry's fields as built, and the bytes they take on a card that
// reads fields in steps of four.
function kept(g) {
  const fields = {}, n = g.attributes.position.count
  let bytes = 0
  for (const [name,a] of Object.entries(g.attributes)) {
    fields[name] = {array:a.array.slice(),size:a.itemSize}
    bytes += Math.ceil(a.array.BYTES_PER_ELEMENT*a.itemSize/4)*4*n
  }
  return {fields,n,bytes}
}
// What the shader reads for each corner (render/wash.vert, RECORDS), as
// the raw numbers the fields held. Returns how many differ.
function differing(data,{fields,n}) {
  const floats = new Float32Array(data.buffer), half = v => [v & 65535,v >>> 16], byte = (v,k) => v << 24-8*k >> 24
  let odd = 0
  const same = (name,v,got) => { const a = fields[name]; for (let k = 0; k < a.size; k++) if (!Object.is(a.array[a.size*v+k],got[k])) odd++ }
  for (let v = 0; v < n; v++) {
    const o = 4*TEXELS*(v >> 2), own = o+4*(v & 3)
    same('position',v,floats.subarray(own,own+3))
    same('uv',v,half(data[own+3]))
    same('normal',v,[byte(data[o+16],0),byte(data[o+16],1),byte(data[o+16],2)])
    same('color',v,[data[o+17] & 255,data[o+17] >>> 8 & 255,data[o+17] >>> 16 & 255])
    same('surface',v,[DataUtils.toHalfFloat(data[o+17] >>> 24),...half(data[o+18])])
    if (fields.cell) same('cell',v,[DataUtils.toHalfFloat(data[o+19])])
    same('bay',v,[...half(data[o+20]),...half(data[o+21])])
    same('house',v,[...half(data[o+22]),...half(data[o+23])])
  }
  return odd
}

test('every far wall is told once, and read back as it was built',() => {
  const far = decodeFar(unzipped(index.files.far)), feet = wallFeet(far,suppressor()), {grid} = index
  const sum = {faces:0,before:0,after:0}
  const check = (g,name) => {
    if (!g) return
    const was = kept(g), order = g.index.array.slice(), sphere = g.boundingSphere.clone()
    assert.equal(recorded(g,['bay','house']),true,name)
    assert.deepEqual(Object.keys(g.attributes),[],name)
    assert.deepEqual(g.index.array,order,'the index is as it was')
    assert(g.boundingSphere.equals(sphere))
    assert(!g.boundingBox.isEmpty() && g.boundingBox.containsPoint(sphere.center),name)
    const data = g.userData.records
    assert(data instanceof Uint32Array && data.length%(4*TEXELS*ROW) === 0 && data.length >= 4*TEXELS*was.n/4,name)
    assert.equal(weight(g),data.byteLength)
    assert.equal(differing(data,was),0,name)
    sum.faces += was.n/4; sum.before += was.bytes; sum.after += data.byteLength
  }
  for (const simple of [true,false]) for (let i = grid.i0; i < grid.i0+grid.cols; i += 8) for (let j = grid.j0; j < grid.j0+grid.rows; j += 8)
    check(buildFarCity(far,grid,index.bands,[i,i+8,j,j+8],feet,simple).walls,`${simple ? 'boxes' : 'outline'} ${i},${j}`)
  check(buildFarBlocks(shoreBlocks(),{cell:0,solid:true}).walls,'the far shores')
  assert(sum.faces > 400000,String(sum.faces))
  // 96 bytes a face, and rows filled out; 176 as vertices.
  assert(sum.after < .56*sum.before,`${sum.after} of ${sum.before}`)
})

test('a geometry that is not faces of shared fields is left as it is',() => {
  const wall = () => {
    const L = new Layer({bay:4,house:4,cell:1})
    for (let k = 0; k < 3; k++) L.quad([k,0,0],[k+1,0,0],[k+1,2,0],[k,2,0],[0,0,1],{color:[.5,.25,1],kind:'brick',glow:.5,ao:.75},{bay:[1,2,.5,.25],house:[3,k,1,2],cell:[7+k]})
    return L
  }
  assert.equal(recorded(wall().geometry(),['bay','house']),true)
  // One corner of another colour, normal, glow, house or cell.
  for (const spoil of [L => { L.col[3] = 9 },L => { L.nrm[7] = 5 },L => { L.srf[10] = .25 },L => { L.more.house[5] = 8 },L => { L.more.cell[2] = 3 }]) {
    const L = wall()
    spoil(L)
    const g = L.geometry(), was = Object.keys(g.attributes)
    assert.equal(recorded(g,['bay','house']),false)
    assert.deepEqual(Object.keys(g.attributes),was)
    assert.equal(g.userData.records,undefined)
    assert.equal(weight(g),0)
  }
  // Vertices that are not in fours, a kind that is no whole number, fields that are not eight halves.
  const odd = wall()
  odd.points([0,0,0,0,0],[0,1,0],{color:[1,1,1]},{bay:[1,1,1,1],house:[0,0,0,0],cell:[0]})
  assert.equal(recorded(odd.geometry(),['bay','house']),false)
  const part = wall()
  part.srf.fill(1.5,0,3*part.n)
  assert.equal(recorded(part.geometry(),['bay','house']),false)
  assert.equal(recorded(wall().geometry(),['bay']),false)
  assert.equal(recorded(wall().geometry(),[]),false)
})

test('the records are the texture the far walls\' material reads, made once and let go with the geometry',() => {
  const L = new Layer({bay:4,house:4,cell:1})
  for (let k = 0; k < 300; k++) L.quad([k,0,0],[k+1,0,0],[k+1,2,0],[k,2,0],[0,0,1],{color:[1,1,1],kind:'stone'},{bay:[1,1,1,1],house:[0,0,1,2],cell:[k]})
  const g = L.geometry(), plain = new Layer().geometry()
  assert.equal(records(g),null,'a geometry of vertices has none')
  assert.equal(recorded(g,['bay','house']),true)
  const t = records(g)
  assert.equal(records(g),t)
  assert.deepEqual([t.image.width,t.image.height,t.isDataTexture],[TEXELS*ROW,3,true])
  assert.equal(t.image.data.length,4*TEXELS*ROW*3)
  assert.equal(weight(g),4*4*TEXELS*ROW*3)
  assert.equal(t.generateMipmaps,false)
  // Its numbers go back as it reaches the card; its weight stays.
  t.onUpdate(t)
  assert.equal(t.image.data,null)
  assert.equal(weight(g),4*4*TEXELS*ROW*3)
  let gone = 0
  t.addEventListener('dispose',() => gone++)
  g.dispose()
  assert.equal(gone,1)
  assert.equal(plain,null)
  // The shader, the builder and the page agree on the form.
  const vert = read('../src/render/wash.vert')
  assert.match(vert,/ivec2 told=ivec2\(6\*\(face&127\),face>>7\);/)
  assert.deepEqual([TEXELS,ROW],[6,128])
  const worker = read('../src/island/worker.js'), page = read('../src/island/index.js')
  assert.match(worker,/told\(r\.walls\)\n\s*pad\(r\.decks,undefined,null,free\)/)
  assert.match(worker,/if \(!data\.plain\) Object\.assign\(r,squared\(r\)\)\n\s*told\(r\.walls\)/)
  assert.match(worker,/if \(walls && !recorded\(walls,\['bay','house'\]\)\) throw new Error/)
  assert.match(page,/m\.defines\.RECORDS = 1/)
  assert.match(page,/m\.uniforms\.records\.value = records\(geometry\)\n\s*m\.uniformsNeedUpdate = true/)
  assert.match(read('../src/render/index.js'),/const told=records\(o\.geometry\)\n\s*if\(told\)renderer\.initTexture\(told\)/)
})
