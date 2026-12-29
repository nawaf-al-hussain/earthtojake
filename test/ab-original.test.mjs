// The A/B switch for the original feel: a debug-build-only ?ab= pin so the
// owner can play the fork's catch and draw mix against the original's and
// name which one reads right. Two halves — the catch's envelopes and the
// swing's draw row — each restored to the original's when asked, and the
// shipped game untouched when not asked and in every production build.
import test from 'node:test'
import assert from 'node:assert/strict'
import { smooth } from '../src/player/atelier.js'
import { catchEnvelopes } from '../src/player/acrobat.js'
import { repertoire, swingRow, ORIGINAL_SWING } from '../src/player/performance.js'

const SHIPPED_ROW=[4,4,4,4,4,3,2,1,1,1,1,1,1,1]   // round 15's row, as shipped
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

test('without the pin the swing row is round 15\'s, exactly',()=>{
  assert.deepEqual(swingRow(),SHIPPED_ROW)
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

test('an unrelated ?ab value leaves the shipped row alone',async()=>{
  const {swingRow: other}=await instance('?ab=whatever')
  assert.deepEqual(other(),SHIPPED_ROW)
})

test('production never reads the URL: without the debug flag the pin is ignored',async()=>{
  globalThis.location={search:'?ab=original'}
  try {
    const {swingRow: prod}=await import(`../src/player/performance.js?ab=prod`)
    assert.deepEqual(prod(),SHIPPED_ROW,'the shipped row in a production build')
  } finally {
    delete globalThis.location
  }
})

test('the shipped mix still offers all fourteen families when the pin is off',()=>{
  const beat=repertoire()
  let t=0
  const seen=new Set()
  for(let i=0;i<240;i++){
    t+=.3
    seen.add(beat(t,.016,8,false,cast({hand:i%2 ? 1 : -1})).style)
  }
  for(const family of SHIPPED_ROW.keys())assert.ok(seen.has(family),`family ${family} offered`)
})
