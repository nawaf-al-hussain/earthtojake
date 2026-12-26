import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {free,resized,sent,alone} from '../src/render/free.js'
import {pad,bufferOf} from '../src/render/pad.js'
import {packer,unpacker} from '../src/world/parcel.js'
import {release} from '../src/render/release.js'
import {shed} from '../src/render/trickle.js'
import {Layer} from '../src/island/build.js'
import {Batch} from '../src/world/batch.js'
import {chunk} from '../src/island/perf/chunks.js'

const MB = 1<<20
const held = () => process.memoryUsage().arrayBuffers
const moves = typeof ArrayBuffer.prototype.transfer === 'function'

test('a freed array gives its bytes back at once, without a collection',{skip:!moves},() => {
  const before = held(), a = new Float32Array(8*MB).fill(1)
  assert(held()-before >= 32*MB)
  assert.equal(free(a),32*MB)
  assert(held()-before < MB,'The store is gone while the array is still in hand')
  assert.equal(a.length,0)
  assert.equal(free(a),0,'Freed twice, nothing happens')
})

test('only an array that is the whole of its own store is freed',() => {
  const store = new Float32Array(16).fill(3)
  const part = store.subarray(4,8), shared = new Float32Array(new SharedArrayBuffer(64))
  assert.equal(free(part),0)
  assert.equal(free(shared),0)
  assert.equal(free(null),0)
  assert.equal(free([1,2,3]),0)
  assert.deepEqual([...store],new Array(16).fill(3),'Its neighbours are still read')
  assert.equal(shared.length,16)
})

test('a resized array holds what it held, and the old one is let go',() => {
  const a = Uint16Array.from([1,2,3,4])
  const longer = resized(a,6)
  assert(longer instanceof Uint16Array)
  assert.deepEqual([...longer],[1,2,3,4,0,0])
  if (moves) assert.equal(a.length,0)
  const shorter = resized(longer,2)
  assert.deepEqual([...shorter],[1,2])
  const part = new Float32Array([5,6,7,8]).subarray(1)
  assert.deepEqual([...resized(part,4)],[6,7,8,0],'A part of a store is copied')
  assert.deepEqual([...part],[6,7,8])
})

test('where a store cannot be moved, nothing is freed and a resize is a copy',async () => {
  const transfer = ArrayBuffer.prototype.transfer
  delete ArrayBuffer.prototype.transfer
  try {
    const old = await import('../src/render/free.js?without')
    const a = Float32Array.from([1,2,3])
    assert.equal(old.free(a),0)
    assert.deepEqual([...a],[1,2,3])
    assert.deepEqual([...old.resized(a,5)],[1,2,3,0,0])
    assert.deepEqual([...old.resized(a,2)],[1,2])
    assert.deepEqual([...a],[1,2,3])
  } finally { if (transfer) ArrayBuffer.prototype.transfer = transfer }
})

// Some walls, as a tile's builder draws them: more than a layer starts with room for.
function drawn() {
  const layer = new Layer({glass:1})
  for (let k = 0; k < 900; k++) {
    const at = layer.n
    layer.grow(4,6)
    for (let i = 0; i < 4; i++) {
      layer.pos.set([k+i,i*2.5,k%7],3*(at+i))
      layer.nrm.set([127,0,-127],3*(at+i))
      layer.col.set([k%256,i*60,9],3*(at+i))
      layer.srf.set([k/8,i/4,.5],3*(at+i))
      layer.uv.set([i/3,k/900],2*(at+i))
      layer.more.glass[at+i] = k
    }
    layer.idx.set([at,at+1,at+2,at,at+2,at+3],layer.ni)
    layer.n += 4
    layer.ni += 6
  }
  return layer
}
const fields = g => Object.fromEntries([['index',g.index],...Object.entries(g.attributes)].map(([k,a]) => [k,[a.array.constructor.name,a.itemSize,a.normalized,[...a.array]]]))

test('a layer made for the last time is the same geometry, and keeps none of its scratch',() => {
  const kept = drawn(), last = drawn()
  const before = held()
  const a = kept.geometry(), b = last.geometry(true)
  assert.deepEqual(fields(b),fields(a))
  assert.equal(b.attributes.position.count,3600)
  assert.equal(last.pos,null)
  assert.deepEqual(fields(kept.geometry()),fields(a),'One made without the word can be made again')
  if (moves) {
    const out = [b.index,...Object.values(b.attributes)].reduce((sum,x) => sum+x.array.byteLength,0)
    const scratch = [kept.pos,kept.nrm,kept.col,kept.srf,kept.uv,kept.idx,kept.more.glass].reduce((sum,x) => sum+x.byteLength,0)
    // Both layers' geometries and the kept layer's own scratch were made since: the last layer's scratch is not among them.
    assert(scratch > out/2)
    assert(held()-before <= 3*out+1024,`${held()-before} bytes held for ${out} of geometry`)
  }
})

// Some ironwork, as a landmark's builder draws it: enough for several chunks.
function ironwork(boxes = 2000) {
  const b = new Batch()
  for (let k = 0; k < boxes; k++) {
    b.box(k%40,k%7,k*.5,1+k%3,2,1,{color:[k%5/5,.4,.8],kind:k%3},k*.01)
    if (k%9 === 0) b.rod([k,0,0],[k,4,1],.2,'#8a6',6)
    if (k%50 === 0) b.push(k,1,2,.3).quad([0,0,0],[1,0,0],[1,1,0],[0,1,0],0x334455).pop()
  }
  return b
}
const chunks = b => b._chunks.flatMap(c => [c.pos,c.normal,c.uv,c.color,c.surface,c.index])

test('a batch made for the last time is the same geometry, and keeps none of its chunks',() => {
  const kept = ironwork(), last = ironwork()
  const scratch = chunks(last), bytes = scratch.reduce((sum,x) => sum+x.byteLength,0)
  assert(last._chunks.length > 8,'More than one chunk is copied')
  const a = kept.geometry(), b = last.geometry(true)
  assert.deepEqual(fields(b),fields(a))
  assert.equal(b.index.array.constructor,Uint16Array)
  assert.equal(last.indexCount,kept.indexCount,'How much was drawn is still answered')
  assert.equal(last.indexCount,b.index.count)
  assert.throws(() => last.box(0,0,0,1,1,1),TypeError,'A spent batch is not drawn on')
  assert.throws(() => last.geometry(),TypeError,'nor made again')
  assert.deepEqual(fields(kept.geometry()),fields(a),'One made without the word can be made again')
  assert.deepEqual(fields(kept.box(0,0,0,1,1,1).geometry(true)),fields(ironwork().box(0,0,0,1,1,1).geometry()),'and drawn on, and then made for the last time')
  if (moves) {
    const out = [b.index,...Object.values(b.attributes)].reduce((sum,x) => sum+x.array.byteLength,0)
    assert(scratch.every(x => x.length === 0),'Every chunk went back as it was copied')
    assert(bytes > out)
    assert(b.index.array.length > 0 && Object.values(b.attributes).every(x => x.array.length > 0),'The geometry is its own arrays')
  }
})

test('a large batch made for the last time has a wide index, to the same values',() => {
  const kept = ironwork(4000), last = ironwork(4000)
  const a = kept.geometry(), b = last.geometry(true)
  assert(a.attributes.position.count > 65535)
  assert.equal(b.index.array.constructor,Uint32Array)
  for (const k of ['position','normal','color','surface','uv']) assert.deepEqual(b.attributes[k].array,a.attributes[k].array,k)
  assert.deepEqual(b.index.array,a.index.array)
})

test('the bytes of a batch made for the last time go back at once',{skip:!moves},() => {
  const last = ironwork(4000)
  const bytes = chunks(last).reduce((sum,x) => sum+x.byteLength,0)
  const before = held()
  const b = last.geometry(true)
  const out = [b.index,...Object.values(b.attributes)].reduce((sum,x) => sum+x.array.byteLength,0)
  assert(bytes > 2*MB)
  // The geometry was made since and the chunks given back: without the word the chunks would still be held beside it.
  assert(held()-before <= out-bytes+1024,`${held()-before} bytes more are held for ${out} of geometry made from ${bytes} of chunks`)
})

test('a padded field\'s first array is handed to whoever lets it go',() => {
  const g = new T.BufferGeometry(), normal = Int16Array.from([1,2,3,4,5,6]), position = new Float32Array(6)
  g.setAttribute('position',new T.BufferAttribute(position,3))
  g.setAttribute('normal',new T.BufferAttribute(normal,3,true))
  const spent = []
  pad(g,undefined,null,a => spent.push(a))
  assert.deepEqual(spent,[normal],'Only the one a padded copy has replaced')
  assert.deepEqual([...g.attributes.normal.data.array],[1,2,3,0,4,5,6,0])
  free(spent[0])
  assert.deepEqual([...g.attributes.normal.data.array],[1,2,3,0,4,5,6,0])
})

// What a worker sends of a tile: a geometry, padded for the card or not.
function sentOver(pads) {
  const g = new T.BufferGeometry(), n = 30000
  g.setAttribute('position',new T.BufferAttribute(new Float32Array(3*n).fill(2),3))
  g.setAttribute('normal',new T.BufferAttribute(new Int8Array(3*n).fill(5),3,true))
  g.setAttribute('surface',new T.Float16BufferAttribute(new Uint16Array(3*n).fill(7),3))
  g.setIndex(new T.BufferAttribute(new Uint32Array(n).fill(1),1))
  if (pads) pad(g,undefined,null,free)
  const {pack,transfer} = packer(), parcel = pack({solid:g},'island')
  const there = structuredClone(parcel,{transfer:transfer()})
  const u = unpacker()
  u.prepare(there)
  return u(there).solid
}

test('a worker\'s geometry gives its bytes back as each buffer reaches the card',{skip:!moves},() => {
  for (const pads of [false,true]) {
    const g = sentOver(pads), start = held()
    const buffers = [g.index,...Object.values(g.attributes)].map(bufferOf)
    assert.equal(!!g.attributes.normal.isInterleavedBufferAttribute,pads)
    let back = 0
    for (const b of buffers) {
      b.onUpload(sent)
      const array = b.array
      back += array.byteLength
      b.onUploadCallback()
      assert.equal(b.array,null)
      assert.equal(array.length,0)
      assert(start-held() >= back,`${start-held()} bytes back of the ${back} sent`)
    }
    assert(back >= 750000)
    assert.equal(g.attributes.position.count,30000,'What is drawn is still known')
  }
})

test('letting a scene go frees the padded copies made for it, and no array of the scene\'s own',() => {
  for (const way of [scene => release({scene}),scene => shed(scene)]) {
    const scene = new T.Scene(), g = new T.BufferGeometry(), n = 6
    const own = {
      position:new Float32Array(3*n).fill(2),normal:new Int16Array(3*n).fill(5),color:new Uint8Array(3*n).fill(9),
      surface:new Uint16Array(3*n).fill(7),uv:new Float32Array(2*n).fill(1),index:Uint16Array.from([0,1,2,3,4,5])
    }
    g.setAttribute('position',new T.BufferAttribute(own.position,3))
    g.setAttribute('normal',new T.BufferAttribute(own.normal,3,true))
    g.setAttribute('color',new T.BufferAttribute(own.color,3,true))
    g.setAttribute('surface',new T.Float16BufferAttribute(own.surface,3))
    g.setAttribute('uv',new T.BufferAttribute(own.uv,2))
    g.setIndex(new T.BufferAttribute(own.index,1))
    scene.add(new T.Mesh(g,new T.ShaderMaterial({vertexColors:true})))
    way(scene)
    const made = ['normal','color','surface'].map(k => g.attributes[k].data.array)
    for (const a of [g.index,...Object.values(g.attributes)]) bufferOf(a).onUploadCallback?.()
    for (const k of ['position','normal','color','surface','uv']) assert.equal(bufferOf(g.attributes[k]).array,null,k)
    if (moves) for (const a of made) assert.equal(a.length,0,'A copy made for the card is given back')
    // Whoever built the mesh may still read what it built it from.
    assert.deepEqual([...own.position],new Array(3*n).fill(2))
    assert.deepEqual([...own.normal],new Array(3*n).fill(5))
    assert.deepEqual([...own.color],new Array(3*n).fill(9))
    assert.deepEqual([...own.surface],new Array(3*n).fill(7))
    assert.deepEqual([...own.uv],new Array(2*n).fill(1))
    assert.deepEqual([...own.index],[0,1,2,3,4,5])
  }
})

// Four quads three kilometres apart, as scenery wide enough to be cut.
function wide() {
  const g = new T.BufferGeometry(), n = 16
  const own = {
    position:Float32Array.from({length:3*n},(_,k) => k%3 === 0 ? 3000*Math.floor(k/12)+(k%12 === 3 || k%12 === 6 ? 10 : 0) : k%3 === 1 && k%12 >= 6 ? 5 : 0),
    normal:Int16Array.from({length:3*n},(_,k) => 100+k),color:Uint8Array.from({length:3*n},(_,k) => k),
    surface:Uint16Array.from({length:3*n},(_,k) => 7+k),uv:Float32Array.from({length:2*n},(_,k) => k/8),
    index:Uint16Array.from([0,1,2,0,2,3,4,5,6,4,6,7,8,9,10,8,10,11,12,13,14,12,14,15])
  }
  g.setAttribute('position',new T.BufferAttribute(own.position,3))
  g.setAttribute('normal',new T.BufferAttribute(own.normal,3,true))
  g.setAttribute('color',new T.BufferAttribute(own.color,3,true))
  g.setAttribute('surface',new T.Float16BufferAttribute(own.surface,3))
  g.setAttribute('uv',new T.BufferAttribute(own.uv,2))
  g.setIndex(new T.BufferAttribute(own.index,1))
  // A field of half floats holds a copy of what it is given.
  own.surface = g.attributes.surface.array
  return {mesh:new T.Mesh(g,new T.MeshBasicMaterial()),own,was:Object.fromEntries(Object.entries(own).map(([k,a]) => [k,[...a]]))}
}
// Each buffer goes to the card: what it held then, and what its array is after.
function upload(g) {
  const out = {}
  for (const [k,a] of [['index',g.index],...Object.entries(g.attributes)]) {
    const b = bufferOf(a), array = b.array
    out[k] = {sent:[...array],array}
    b.onUploadCallback()
    assert.equal(b.array,null,k+' is let go')
  }
  return out
}

test('cut scenery sends the same bytes, and gives back the arrays nothing else holds',() => {
  const runs = {multi:true,attach() {}}
  const parts = m => m.children.length ? m.children.map(c => c.geometry) : [m.geometry]
  const drawn = ['position','uv','index'], fields = ['normal','color','surface']
  // Sorted by square and drawn from its own buffers, then cut into squares of their own.
  for (const [cut,options] of [[false,{triangles:8,runs}],[true,{size:2500,triangles:8}]]) {
    const plain = wide()
    assert.equal(chunk(new T.Group().add(plain.mesh),{...options,free:true}),4)
    const a = parts(plain.mesh).map(upload)
    assert.equal(a.length,cut ? 4 : 1)
    // Sorted, not cut, its fields are the ones it was built with, a fourth number after every three.
    if (!cut) for (const name of fields) assert.deepEqual(a[0][name].sent.filter((_,i) => i%4 < 3),plain.was[name],name)
    // Its builder's, or (lone) a geometry that nothing else holds, as a worker's is.
    for (const lone of [false,true]) {
      const made = wide(), {own,was} = made
      if (lone) alone(made.mesh.geometry)
      assert.equal(chunk(new T.Group().add(made.mesh),{...options,free:true}),4)
      // What it was built from, before anything is sent.
      for (const [name,array] of Object.entries(own)) {
        const gone = moves && lone && (cut || fields.includes(name))
        if (gone) assert.equal(array.length,0,name+': copied from and not drawn, given back at once')
        else if (name === 'index') assert.deepEqual([...array].sort((x,y) => x-y),[...was.index].sort((x,y) => x-y))
        else assert.deepEqual([...array],was[name],name)
      }
      const b = parts(made.mesh).map(upload)
      assert.equal(b.length,a.length)
      for (const [k,part] of a.entries()) for (const name of [...drawn,...fields]) {
        const one = part[name], other = b[k][name], padded = fields.includes(name)
        assert.deepEqual(other.sent,one.sent,name+': the same numbers are sent')
        if (padded) assert.equal(other.sent.length%4,0,name+': a fourth number after every three')
        // A square's arrays and a padded copy are made by the cutter; the rest is its builder's unless it is alone.
        if (cut || lone || padded) { if (moves) assert.equal(other.array.length,0,name+': given back as it is sent') }
        else assert.equal(other.array.length,other.sent.length,name+': its builder\'s, the collector\'s')
      }
      // What its builder may still read, once everything is on the card.
      if (!lone) for (const [name,array] of Object.entries(own)) {
        if (name === 'index') assert.deepEqual([...array].sort((x,y) => x-y),[...was.index].sort((x,y) => x-y))
        else assert.deepEqual([...array],was[name],name)
      }
    }
  }
})

test('scenery that came padded is not cut, and its copies are not given back',() => {
  const {mesh} = wide(), g = mesh.geometry
  pad(g)
  const came = ['normal','color','surface'].map(k => g.attributes[k].data)
  for (const options of [{triangles:8,runs:{multi:true,attach() {}}},{size:2500,triangles:8}])
    assert.equal(chunk(new T.Group().add(mesh),{...options,free:true}),0)
  for (const b of came) {
    assert.equal(Object.hasOwn(b,'onUploadCallback'),false)
    assert.equal(b.array.length,64,'Made elsewhere: whoever made it may read it')
  }
})
