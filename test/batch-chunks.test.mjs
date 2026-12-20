import test from 'node:test'
import assert from 'node:assert/strict'
import {Batch,keepChunks,keptChunks} from '../src/world/batch.js'
import {encodeTile,decodeTile} from '../src/island/format.js'
import {PREWAR,WALKUP,MODERN,LOFT,SMALL} from '../src/island/classify.js'
import {buildTile} from '../src/island/build.js'

const arrays = g => [g.index.array,...Object.keys(g.attributes).sort().map(k => g.attributes[k].array)]
const drawn = (n,last = false) => {
  const b = new Batch()
  for (let i = 0; i < n; i++) b.box(i,i%7,2*i,1+i%3,2,1,{color:[i%5/5,.5,.25],kind:i%4,glow:i%2,ao:.5+i%2/2},i/10)
  return arrays(b.geometry(last))
}

test('a batch draws the same on chunks another batch has drawn on',() => {
  const plain = drawn(300)
  keepChunks(1 << 20)
  try {
    assert.equal(keptChunks(),0)
    // Other drawings first, on the chunks the batch under test is then given.
    const other = new Batch()
    for (let i = 0; i < 700; i++) other.box(-i,3,i,2,1+i%4,3,{color:0xff8040,kind:2,glow:1},i/3)
    other.geometry(true)
    const kept = keptChunks()
    assert.ok(kept > 0,'a spent batch leaves its chunks')
    assert.deepEqual(drawn(300,true),plain)
    assert.ok(keptChunks() >= kept,'and so does the one after it')
    const dropped = new Batch()
    dropped.box(0,0,0,1,1,1,0xffffff)
    dropped.drop()
    dropped.drop()
    assert.throws(() => dropped.box(0,0,0,1,1,1,0xffffff),'a dropped batch is spent')
    assert.deepEqual(drawn(300),plain)
    assert.ok(keptChunks() <= 1 << 20,'no more kept than asked')
  } finally { keepChunks(0) }
  assert.equal(keptChunks(),0)
  assert.deepEqual(drawn(300,true),plain)
})

const buffer = bytes => bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)
const rect = (x,z,w,d) => [x,z,x+w,z,x+w,z+d,x,z+d]
const tile = () => decodeTile(buffer(encodeTile(0,0,[
  {id:101,bin:1,height:60,floors:16,year:1928,family:PREWAR,cls:'D4',rings:[rect(10,10,40,30)]},
  {id:202,bin:2,height:16,floors:5,year:1905,family:WALKUP,cls:'C5',rings:[rect(100,100,8,25)]},
  {id:203,bin:6,height:17,floors:5,year:1903,family:WALKUP,cls:'C5',rings:[rect(108,100,8,25)]},
  {id:303,bin:3,height:120,floors:32,year:1970,family:MODERN,cls:'O4',rings:[rect(150,20,50,40)]},
  {id:404,bin:4,height:20,floors:5,year:1910,family:LOFT,cls:'K1',rings:[[60,150,90,150,90,170,75,185,60,170]]},
  {id:505,bin:5,height:3,floors:1,year:1990,family:SMALL,cls:'Z0',rings:[rect(200,200,5,5)]}])))
const bands = [{name:'all',from:null}]
// Every array a part of a tile sends, by where it is in the answer.
const sent = r => {
  const out = []
  for (const k of ['solid','shade','walls','decks','road']) if (r[k]) out.push([k,arrays(r[k])])
  for (const l of r.layers ?? []) out.push([l.name+' '+l.reach,arrays(l.geometry)])
  return out
}

test('a tile sends the same bytes whether the chunks of its batches are kept or made new',() => {
  for (const low of [true,false]) for (const detail of ['base','mid','fine','all']) {
    const plain = sent(buildTile(tile(),bands,{low,detail}))
    assert.ok(plain.length > 0,detail+' sends something')
    // Nothing sent was given back on the way: every array has its bytes.
    for (const [name,list] of plain) for (const a of list) assert.ok(a.length > 0,`${detail} ${name} holds its arrays`)
    keepChunks(8 << 20)
    try {
      // Twice, the second on chunks the first drew on.
      for (let pass = 0; pass < 2; pass++) assert.deepEqual(sent(buildTile(tile(),bands,{low,detail})),plain,`${low ? 'low' : 'high'} ${detail}, pass ${pass}`)
      assert.ok(keptChunks() > 0,'the chunks are kept between tiles')
    } finally { keepChunks(0) }
  }
})
