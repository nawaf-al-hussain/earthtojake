import test from 'node:test'
import assert from 'node:assert/strict'
import {gzipSync} from 'node:zlib'
import {pool} from '../src/island/pool.js'
import {asks} from '../src/island/asks.js'
import {encodeFar,TILE} from '../src/island/format.js'
import {PREWAR} from '../src/island/classify.js'

// Workers the test answers by hand: each keeps the messages it was sent.
function crew() {
  const made = []
  const make = () => {
    const w = {sent:[],postMessage(m) { this.sent.push(m) },terminate() {}}
    made.push(w)
    return w
  }
  const answer = (w,data) => w.onmessage({data:{id:w.sent[0].id,...data}})
  return {made,make,answer}
}
const told = w => w.sent.filter(m => m.taken).map(m => m.taken)
const tick = () => new Promise(resolve => setTimeout(resolve))

test('a worker is told a part is taken once the page has had it, and only a part that has a cost',() => {
  const {made,make,answer} = crew()
  const shop = pool(1,1,make), had = []
  shop.run({kind:'far'},{part:d => { assert.equal(told(made[0]).length,had.length,'not before'); had.push(d.n) }})
  answer(made[0],{part:true,n:1,cost:40})
  assert.deepEqual(told(made[0]),[40])
  assert.equal(made[0].sent.at(-1).id,made[0].sent[0].id,'for the job it is a part of')
  answer(made[0],{part:true,n:2,cost:9})
  assert.deepEqual(told(made[0]),[40,9])
  answer(made[0],{part:true,n:3})
  assert.deepEqual(told(made[0]),[40,9],'one sent as before is answered as before: not at all')
  // A part that could not be put in the scene is taken all the same: its worker does not wait for good.
  const broken = pool(1,1,make)
  broken.run({kind:'far'},{part:() => { throw new Error('spoiled') }})
  assert.throws(() => answer(made[1],{part:true,cost:7}),/spoiled/)
  assert.deepEqual(told(made[1]),[7])
  assert.deepEqual(had,[1,2,3])
})

test('the parts of a job asked ahead are taken when the page takes the job over, in the order they came',() => {
  const {made,make,answer} = crew()
  const shop = pool(1,1,make)
  shop.ahead({kind:'far',paced:50})
  answer(made[0],{part:true,n:1,cost:30})
  answer(made[0],{part:true,n:2,cost:20})
  assert.deepEqual(told(made[0]),[],'they wait for the page, and the worker for it')
  const had = []
  shop.run({kind:'far',paced:50},{part:d => had.push(d.n)})
  assert.deepEqual(had,[1,2])
  assert.deepEqual(told(made[0]),[30,20])
  answer(made[0],{part:true,n:3,cost:10})
  assert.deepEqual(had,[1,2,3])
  assert.deepEqual(told(made[0]),[30,20,10],'from then on as each comes')
})

test('a part that fails as the page takes a job over leaves the parts after it neither lost nor untold',() => {
  const {made,make,answer} = crew()
  const shop = pool(1,1,make)
  shop.ahead({kind:'far',paced:50})
  for (const [n,cost] of [[1,30],[2,20],[3,10]]) answer(made[0],{part:true,n,cost})
  const had = []
  assert.throws(() => shop.run({kind:'far',paced:50},{part:d => { had.push(d.n); if (d.n < 3) throw new Error('spoiled '+d.n) }}),/spoiled 1/)
  assert.deepEqual(had,[1,2,3],'each was handed on')
  assert.deepEqual(told(made[0]),[30,20,10],'and its worker told so: it waits for none of them')
})

test('a job asked ahead and never asked for lets its parts go, and its worker run on',() => {
  const {made,make,answer} = crew()
  const shop = pool(1,1,make)
  shop.ahead({kind:'far',paced:50})
  answer(made[0],{part:true,cost:30})
  shop.forget()
  assert.deepEqual(told(made[0]),[30])
  answer(made[0],{part:true,cost:45})
  assert.deepEqual(told(made[0]),[30,45])
})

test('only a job of several far regions is paced, and only where the page asks',() => {
  const index = {grid:{i0:0,j0:0,cols:16,rows:8},bands:[],files:{base:'base.bin',far:'far.bin'},tiles:[]}
  const regions = [{cells:[0,8,0,8]},{cells:[8,16,0,8]}], path = name => 'https://example.com/'+name
  const paced = asks({index,path,low:true,paced:1000}), plain = asks({index,path,low:false})
  assert.equal(paced.far(regions,true).paced,1000)
  assert.equal('paced' in paced.far([regions[0]]),false)
  assert.equal('paced' in paced.far([regions[0]],true,false),false)
  assert.equal('paced' in plain.far(regions,true),false)
  assert.equal('paced' in paced.tile([0,0,'t.bin']),false)
})

test('paced, a worker sends a far region only once the page has taken those before it; the regions are the same',async () => {
  // Three regions of eight by eight tiles, a few buildings in each.
  const grid = {i0:0,j0:0,cols:24,rows:8}, bands = [{from:-1e9}]
  const square = (x,z,w) => [x,z,x+w,z,x+w,z+w,x,z+w]
  const buildings = []
  for (let region = 0; region < 3; region++) for (let n = 0; n < 4+region; n++) {
    const i = region*8+n, j = 2+n%3
    buildings.push({id:buildings.length+1,bin:100+buildings.length,height:30+20*n,family:PREWAR,floors:8+5*n,
      ring:square(i*TILE+60,j*TILE+80,30+4*n),tile:j*grid.cols+i})
  }
  const file = gzipSync(encodeFar([0,0],buildings))
  globalThis.fetch = async () => new Response(file)
  const posted = []
  globalThis.self = {postMessage:(m,transfer) => posted.push(transfer?.length ? structuredClone(m,{transfer}) : m)}
  await import('../src/island/worker.js')
  const worker = globalThis.self
  assert.deepEqual(posted.splice(0),[{ready:true}])
  const settle = async () => { for (let k = 0; k < 5; k++) await tick() }
  const message = {kind:'far',url:'https://example.com/far.bin',grid,bands,pads:true,simple:true,regions:[[0,8,0,8],[8,16,0,8],[16,24,0,8]]}
  // As before: every region, then the end, with no word from the page.
  worker.onmessage({data:{...message,id:1}})
  await settle()
  const plain = posted.splice(0)
  assert.deepEqual(plain.map(m => m.part ? 'part' : m.done ? 'done' : m),['part','part','part','done'])
  assert.ok(plain.every(m => !('cost' in m)))
  // Paced by less than any region: one at a time.
  worker.onmessage({data:{...message,paced:1,id:2}})
  await settle()
  const paced = posted.splice(0)
  assert.equal(paced.length,1,'the first leaves at once; the second waits, built')
  assert.ok(paced[0].cost > 0)
  worker.onmessage({data:{id:2,taken:paced[0].cost}})
  await settle()
  paced.push(...posted.splice(0))
  assert.equal(paced.length,2)
  worker.onmessage({data:{id:2,taken:paced[1].cost}})
  await settle()
  paced.push(...posted.splice(0))
  assert.deepEqual(paced.map(m => m.done ?? m.part),[true,true,true,true],'the last, and with it the end')
  // The word that the last was taken finds the job over, and is let pass.
  worker.onmessage({data:{id:2,taken:paced[2].cost}})
  // Under a bound that holds the last two of them (each is larger than the
  // one before), the third waits for the first to be taken.
  assert.ok(paced[0].cost < paced[1].cost && paced[1].cost < paced[2].cost)
  worker.onmessage({data:{...message,paced:paced[1].cost+paced[2].cost,id:3}})
  await settle()
  assert.equal(posted.length,2)
  worker.onmessage({data:{id:3,taken:posted[0].cost}})
  await settle()
  assert.deepEqual(posted.splice(0).map(m => m.done ?? m.part),[true,true,true,true])
  // The same regions, byte for byte, in the same order.
  const parcels = list => JSON.stringify(list.filter(m => m.part).map(m => m.parcel),(key,v) => ArrayBuffer.isView(v) ? [v.constructor.name,...v] : key === '$order' ? undefined : v)
  assert.ok(parcels(plain).length > 2000)
  assert.equal(parcels(paced),parcels(plain))
  // Each tells the bytes of its buffers: as its cost where they are counted.
  const sizes = plain.filter(m => m.part).map(m => m.bytes)
  assert.ok(sizes.every(n => n > 0))
  assert.deepEqual(paced.filter(m => m.part).map(m => m.cost),sizes)
})
