// The A/B switch and the feel restoration: the owner's ladder verdict —
// swing-t2 is the last build whose swing, fall and dive read like the
// original game's — makes the restored feel the default, so the pin flips
// the other way now: ?ab=damaged (debug builds only) draws the fork's
// fourteen-slot rows, three-envelope whip and round 17's dive row again;
// production never reads the URL. The older ?ab=catch/takes/original pins
// stay parsed and now agree with the default.
import test from 'node:test'
import assert from 'node:assert/strict'
import { smooth } from '../src/player/atelier.js'
import { catchEnvelopes } from '../src/player/acrobat.js'
import { repertoire, swingRow, diveRow, ORIGINAL_SWING, RESTORED_SWING, RESTORED_DIVE } from '../src/player/performance.js'

const SHIPPED_ROW=[4,4,4,4,4,3,2,1,1,1,1,1,1,1]   // round 15's row, as shipped
const SHIPPED_DIVE=[1.4,.8,1,1,.9,1.2,.7,1.3,.9,.4,.4,.4,1.2,1.2] // round 17's
const close=(a,b)=>Math.abs(a-b)<1e-9

// A swing cast: the hand takes a line out of the air (as test/takes.test.mjs drives it).
const cast = (extra={}) => ({mode:'swing', age:.2, hand:1, anchor:{x:0,y:40,z:10},
  tension:.8, velocity:{x:0,y:-4,z:16}, ...extra})

// A fresh module instance with the debug flag and URL given, so the pin is read
// the way a test or capture build reads it.
async function instance(url, flag='__TEST__') {
  globalThis[flag]=true
  globalThis.location={search:url}
  try {
    const perf=await import(`../src/player/performance.js?ab=${encodeURIComponent(url)}&${flag}`)
    return perf
  } finally {
    delete globalThis[flag]
    delete globalThis.location
  }
}

test('the shipped catch keeps the fork\'s three envelopes: shoulders spring first, legs trail',()=>{
  for(const arrest of [.4,1]) {
    for(const t of [.1,.2,.35,.5,.8]) {
      const {stretch,shoulder,trail}=catchEnvelopes(arrest,t)
      assert.ok(shoulder<=stretch+1e-9,`shoulder releases no later than the torso at ${t}`)
      assert.ok(stretch<=trail+1e-9,`the torso releases no later than the legs at ${t}`)
    }
    // Half a second in, the shoulders have sprung back while the legs still trail.
    const half=catchEnvelopes(arrest,.5)
    assert.ok(close(half.shoulder,0),'shoulders back by .5 s')
    assert.ok(half.trail>half.stretch && half.stretch>0,'torso and legs still unwinding at .5 s')
  }
})

test('?ab=catch hands the catch the original\'s one envelope: every limb shares the stretch',()=>{
  const arrest=.7
  for(const t of [0,.085,.19,.3,.5,.61,.8,.98,2,Infinity]) {
    const {stretch,shoulder,trail}=catchEnvelopes(arrest,t,true)
    assert.ok(close(shoulder,stretch) && close(trail,stretch),`one envelope at ${t}`)
    assert.ok(close(stretch,arrest*(1-smooth(.19,.61,t))),`the original's curve at ${t}`)
  }
  assert.ok(close(catchEnvelopes(arrest,0,true).stretch,arrest),'full arrest at the catch')
  assert.ok(close(catchEnvelopes(arrest,Infinity,true).trail,0),'released by the end')
})

test('without a pin the swing row is the verdict build\'s, exactly',()=>{
  assert.deepEqual(swingRow(),RESTORED_SWING)
  assert.deepEqual(RESTORED_SWING,[3,3,3,3,3,2,2])
  assert.equal(RESTORED_SWING.reduce((a,w)=>a+w,0),19)
})

test('without a pin the dive row is the verdict build\'s, exactly',()=>{
  assert.deepEqual(diveRow(),RESTORED_DIVE)
  assert.deepEqual(RESTORED_DIVE,[1,1,1.5,1,1,1,.8])
  assert.equal(RESTORED_DIVE.reduce((a,w)=>a+w,0),7.3)
})

test('the original\'s row is the five takes at even weight, and nothing else',()=>{
  assert.deepEqual(ORIGINAL_SWING,[4,4,4,4,4])
  assert.equal(ORIGINAL_SWING.reduce((a,w)=>a+w,0),20)
})

test('?ab=takes and ?ab=original draw only the five original families, all of them, no repeat',async()=>{
  for(const url of ['?ab=takes','?ab=original']) {
    const {repertoire: pinnedRepertoire, swingRow: pinnedRow}=await instance(url)
    assert.deepEqual(pinnedRow(),ORIGINAL_SWING,`${url}: the row is the original's`)
    const beat=pinnedRepertoire()
    let t=0, previous=-1
    const seen=new Set()
    for(let i=0;i<240;i++){
      t+=.3
      const b=beat(t,.016,8,false,cast({hand:i%2 ? 1 : -1}))
      assert.ok(b.style>=0 && b.style<=4,`${url}: only the five originals, drew ${b.style}`)
      assert.notEqual(b.style,previous,`${url}: no immediate repeat`)
      previous=b.style
      seen.add(b.style)
    }
    for(const family of [0,1,2,3,4])assert.ok(seen.has(family),`${url}: original ${family} offered`)
  }
})

test('an unrelated ?ab value leaves the restored row alone',async()=>{
  const {swingRow: other}=await instance('?ab=whatever')
  assert.deepEqual(other(),RESTORED_SWING)
})

test('?ab=damaged draws the shipped rows again, in the debug builds',async()=>{
  const {swingRow: damaged,diveRow: damagedDive}=await instance('?ab=damaged')
  assert.deepEqual(damaged(),SHIPPED_ROW,'round 15\'s row behind the pin')
  assert.deepEqual(damagedDive(),SHIPPED_DIVE,'round 17\'s row behind the pin')
})

test('production never reads the URL: without the debug flag ?ab=damaged is ignored',async()=>{
  globalThis.location={search:'?ab=damaged'}
  try {
    const {swingRow: prod,diveRow: prodDive}=await import(`../src/player/performance.js?ab=prod`)
    assert.deepEqual(prod(),RESTORED_SWING,'the restored row in a production build')
    assert.deepEqual(prodDive(),RESTORED_DIVE,'the restored dive row in a production build')
  } finally {
    delete globalThis.location
  }
})

test('the restored mix offers the verdict build\'s seven families, all of them, no repeat',()=>{
  const beat=repertoire()
  let t=0
  const seen=new Set(),styles=[]
  for(let i=0;i<240;i++){
    t+=.3
    const b=beat(t,.016,8,false,cast({hand:i%2 ? 1 : -1}))
    styles.push(b.style)
    seen.add(b.style)
  }
  for(const family of RESTORED_SWING.keys())assert.ok(seen.has(family),`family ${family} offered`)
  assert.ok(styles.every((s,i)=>!i||s!==styles[i-1]),'no immediate repeat')
})
