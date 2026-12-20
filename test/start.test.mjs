import test from 'node:test'
import assert from 'node:assert/strict'
import {keep,kept,store,startFrom} from '../src/start.js'
import {levels} from '../src/quality.js'

const memory=()=>{const data={},s={data,getItem:k=>data[k]??null,setItem:(k,v)=>{data[k]=String(v)}};return Object.assign(()=>s,s)}
const lowest=.6
const floorOf=l=>Math.max(lowest*.8,1-(1-lowest)*levels[l].floor)

test('a settled step is kept per city and tier, for a while', () => {
  const s=memory(),now=Date.now()
  assert.equal(kept(s,'manhattan:high',now),null)
  store(s,'manhattan:high',{level:1,scale:.7234,effort:0},now)
  store(s,'sunset:high',{level:0,scale:1,effort:1},now)
  assert.deepEqual(kept(s,'manhattan:high',now+1000),{level:1,scale:.723,effort:0})
  assert.deepEqual(kept(s,'sunset:high',now),{level:0,scale:1,effort:1})
  assert.equal(kept(s,'manhattan:low',now),null)
  assert.equal(kept(s,'manhattan:high',now+(keep.days+1)*864e5),null)
  s.setItem(keep.key,'{"manhattan:high":{"level":9,"scale":1,"effort":0,"at":1}}')
  assert.equal(kept(s,'manhattan:high',2),null)
  s.setItem(keep.key,'not json')
  assert.equal(kept(s,'manhattan:high',now),null)
  // No storage at all: nothing kept, and nothing thrown.
  const none=()=>{throw new Error('no storage')}
  assert.equal(kept(none,'manhattan:high',now),null)
  store(none,'manhattan:high',{level:1,scale:.7,effort:0},now)
})

test('the start comes down the governor ladder to the first step that fits', () => {
  // Fast: full at full scale.
  assert.deepEqual(startFrom(8,{level:0,last:1,floorOf}),{level:0,scale:1})
  // A little slow: fewer pixels on full.
  const a=startFrom(20,{level:0,last:1,floorOf})
  assert.equal(a.level,0)
  assert.ok(a.scale<1&&a.scale>=floorOf(0))
  assert.ok(Math.abs(20*a.scale**2-16)<1e-9)
  // Slower: past full's floor to trim, never below the last level's floor.
  const b=startFrom(60,{level:0,last:1,floorOf})
  assert.equal(b.level,1)
  assert.ok(b.scale<=floorOf(0)&&b.scale>=floorOf(1))
  assert.deepEqual(startFrom(500,{level:0,last:1,floorOf}),{level:1,scale:floorOf(1)})
  // The main thread's part of the frame is not made smaller by fewer pixels.
  assert.ok(startFrom(8,{cpuMs:10,level:0,last:1,floorOf}).scale<1)
  assert.deepEqual(startFrom(8,{cpuMs:30,level:0,last:3,floorOf}),{level:3,scale:floorOf(3)})
  // The light tier between its own two levels.
  assert.deepEqual(startFrom(500,{level:2,last:3,floorOf}),{level:3,scale:floorOf(3)})
  assert.deepEqual(startFrom(10,{level:2,last:3,floorOf}),{level:2,scale:1})
})
