import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {KEEP,through,surplus,room} from '../src/island/spare.js'

const MB = 1048576

test('a part is spare only well past the distance it is asked for at',() => {
  assert.equal(through(150,200,260),null,'asked for')
  assert.equal(through(200+KEEP,200,260),null,'a step past the edge and back builds nothing twice')
  assert.equal(through(330,200,260),.5)
  assert(through(461,200,260) > 1)
})

test('with room to spare nothing is let go',() => {
  const spares = [{through:.9,bytes:50*MB},{through:.2,bytes:10*MB}]
  assert.deepEqual(surplus(spares,0),[])
  assert.deepEqual(surplus(spares,-MB),[])
  assert.deepEqual(surplus([],100*MB),[])
})

test('over its room the city lets go of what cannot be seen first, the farthest through its linger first',() => {
  const fine = {through:.3,bytes:20*MB,name:'fine'}, mid = {through:.8,bytes:8*MB,name:'mid'}
  const tile = {through:.95,bytes:30*MB,seen:true}, block = {through:.5,bytes:15*MB,seen:true}
  const spares = [tile,fine,block,mid]
  assert.deepEqual(surplus(spares,MB),[mid],'one is enough')
  assert.deepEqual(surplus(spares,9*MB),[mid,fine])
  assert.deepEqual(surplus(spares,28*MB),[mid,fine],'to the byte')
  assert.deepEqual(surplus(spares,28*MB+1),[mid,fine,tile],'what is seen only once the rest has gone')
  assert.deepEqual(surplus(spares,1e12),[mid,fine,tile,block],'no more than there is')
  assert.deepEqual(spares,[tile,fine,block,mid],'the list is the caller\'s')
  // A part of no size frees nothing.
  assert.deepEqual(surplus([{through:.9,bytes:0},fine],MB),[fine])
  // Of two as far through, the larger.
  const small = {through:.5,bytes:MB}, large = {through:.5,bytes:9*MB}
  assert.deepEqual(surplus([small,large],MB),[large])
})

test('a device gives the city room by what it is, and less after the browser ended its page',() => {
  const desktop = room(), laptop = room({low:true}), phone = room({low:true,coarse:true}), small = room({low:true,coarse:true,memory:4})
  assert(desktop > laptop && laptop > phone && phone > small)
  // No device's room is under what the city asks for standing still at the
  // median place, some 200 MB on the light tier and 240 MB on the full one.
  assert(small >= 250*MB && desktop >= 600*MB)
  // An iPhone tells no memory.
  assert.equal(room({low:true,coarse:true,memory:undefined}),phone)
  const once = room({low:true,coarse:true,died:1}), twice = room({low:true,coarse:true,died:2})
  assert(once < phone && twice < once)
  assert.equal(room({low:true,coarse:true,died:9}),twice,'and no less than that')
  assert.equal(room({low:true,coarse:true,died:-1}),phone)
  for (const r of [desktop,laptop,phone,small,once,twice]) assert(Number.isInteger(r) && r > 0)
})

test('the island counts every byte it lets go of',() => {
  // What trimTo weighs is nearBytes+extraBytes+farBytes: a layer let go
  // without its bytes taken off would leave the city over its room for good.
  const source = readFileSync(new URL('../src/island/index.js',import.meta.url),'utf8')
  const added = source.match(/extraBytes \+= /g)?.length ?? 0, taken = source.match(/extraBytes -= /g)?.length ?? 0
  assert.equal(added,1)
  assert.equal(taken,2,'where a layer is dropped and where its tile is')
  assert.match(source,/const room = ctx\.room > 0 \? ctx\.room : Infinity/,'no room given: all that lingers is kept')
})
