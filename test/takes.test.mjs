// The takes: how many pose families the cast can offer, how the chooser
// offers them, and the flourishes a release can earn. The families are
// read through repertoire()'s own choices (its draw is seeded, so the
// stream is the same every run), and the flips through their spans and
// the room they need.
import test from 'node:test'
import assert from 'node:assert/strict'
import { repertoire } from '../src/player/performance.js'
import { flips, room, airLeft } from '../src/player/tricks.js'
import { hangShapes } from '../src/player/hang.js'

const flying = (extra={}) => ({mode:'air', dive:false, touchdown:Infinity, clearance:150,
  velocity:{x:0,y:-10,z:20}, ...extra})

// A swing cast: the hand takes a line out of the air.
const cast = (extra={}) => ({mode:'swing', age:.2, hand:1, anchor:{x:0,y:40,z:10},
  tension:.8, velocity:{x:0,y:-4,z:16}, ...extra})

test('every cast offers the verdict build\'s seven families, never the one just drawn',()=>{
  const beat=repertoire()
  let t=0, previous=-1
  const seen=new Set()
  for(let i=0;i<240;i++){
    t+=.3
    // A new cast each time: the hand alternates, so the take is redrawn.
    const b=beat(t,.016,8,false,cast({hand:i%2 ? 1 : -1}))
    assert.ok(Number.isInteger(b.style)&&b.style>=0&&b.style<=6,'the restored row\'s range, drew '+b.style)
    assert.notEqual(b.style,previous,'no immediate repeat')
    previous=b.style
    seen.add(b.style)
  }
  for(const family of [0,1,2,3,4,5,6])assert.ok(seen.has(family),`family ${family} offered`)
})

test('?ab=damaged still offers all fourteen families, never the one just drawn',async()=>{
  globalThis.__TEST__=true
  globalThis.location={search:'?ab=damaged'}
  try {
    const {repertoire:damaged}=await import('../src/player/performance.js?takes-damaged')
    const beat=damaged()
    let t=0, previous=-1
    const seen=new Set()
    for(let i=0;i<400;i++){
      t+=.3
      const b=beat(t,.016,8,false,cast({hand:i%2 ? 1 : -1}))
      assert.ok(Number.isInteger(b.style)&&b.style>=0&&b.style<=13,'style in range')
      assert.notEqual(b.style,previous,'no immediate repeat')
      previous=b.style
      seen.add(b.style)
    }
    for(const family of [0,1,2,3,4,5,6,7,8,9,10,11,12,13])assert.ok(seen.has(family),`family ${family} offered`)
  } finally {
    delete globalThis.__TEST__
    delete globalThis.location
  }
})

test('a run on the ground never offers the cast-only families',()=>{
  const beat=repertoire()
  let t=0
  for(let i=0;i<200;i++){
    t+=.1
    const b=beat(t,.016,3,false,{mode:'jump',age:.1,velocity:{x:0,y:8,z:4}})
    assert.ok(b.style<=4,'ground families only')
  }
})

test('the same actions draw the same takes, instance after instance',()=>{
  const stream=[]
  for(const run of [0,1]){
    const beat=repertoire()
    let t=0
    for(let i=0;i<80;i++){
      t+=.3
      const b=beat(t,.016,8,false,cast({hand:i%2 ? 1 : -1}))
      stream[run]=stream[run]||[]
      stream[run].push(b.style)
    }
  }
  assert.deepEqual(stream[0],stream[1],'deterministic')
})

test('each flip takes between half a second and eight tenths, the double between one and a half',()=>{
  for (const [name,{span}] of Object.entries(flips))
    assert(span >= (name==='double' ? 1 : name==='cork' ? .7 : .5) &&
      span <= (name==='double' ? 1.5 : name==='cork' ? 1.05 : .8), name)
})

test('the front flip and the back flip go round opposite ways',()=>{
  assert.equal(flips.front.side, -flips.back.side)
  assert.equal(Math.abs(flips.front.side), 1)
  assert.equal(flips.double.side, -1)
})

test('a flip starts only with the air to finish it',()=>{
  const {span} = flips.back
  assert(room(flying(),span))
  assert(!room(flying({touchdown:.4}),span),'contact forecast')
  // Two metres above a roof, falling: about a quarter second left.
  assert(!room(flying({clearance:2}),span))
  // Rising fast from close to a roof still gives the time.
  assert(room(flying({clearance:1, velocity:{x:0,y:12,z:10}}),span))
  assert(Math.abs(airLeft({clearance:0, velocity:{y:11.75}})-1) < 1e-9)
  // The double needs a longer fall than either single: a fall that
  // finishes a single does not finish it.
  assert(room(flying({velocity:{x:0,y:34,z:6}}),flips.double.span))
  assert(!room(flying({clearance:2, velocity:{x:0,y:12,z:10}}),flips.double.span))
})

// The crest of the arc between two lines: eleven shapes now, the reach and
// the coil added 2026-12-26, the pike after them, the needle after that,
// the hammock after that, the scroll after that, and the drop after that.
// Bump the count when a shape joins, and keep every shape pair a (crest,
// fall) pair of five rows — torso of six values, each leg six, each arm
// seven.
test('the crest cycles eleven shapes, each a well-formed pair of drawings',async()=>{
  assert.equal(hangShapes,11)
  // Walk every shape through the real draw(): the limb rows land as
  // spread arguments, the torso terms as pitch/roll/yaw values, so a
  // malformed row surfaces as a thrown error or a NaN, not a silent pose.
  const {hang} = await import('../src/player/hang.js')
  const Q=()=>{const o={};o.clone=()=>Q();o.multiply=()=>Q();return o}
  const finite=v=>assert.ok(Number.isFinite(v),'torso term finite')
  let spines=0
  const {draw}=hang({
    spine:()=>{spines++},
    pelvis:{set:(x,y,z)=>{assert.ok(Number.isFinite(x+y+z),'pelvis finite')}},
    leg:(side,base,...row)=>{assert.equal(row.length,6,'leg row arity');assert.ok(row.every(Number.isFinite),'leg row finite')},
    arm:(side,...row)=>{assert.equal(row.length,7,'arm row arity');assert.ok(row.every(Number.isFinite),'arm row finite')},
    pitch:v=>{finite(v);return Q()},roll:v=>{finite(v);return Q()},yaw:v=>{finite(v);return Q()}
  })
  // Drive every shape: the figure argument picks it directly, crest and
  // fall both, each hand — each draw must come out clean.
  for(let figure=0;figure<hangShapes;figure++)
    for(const hand of [1,-1])
      draw({hand,variation:.5,age:.4,vy:11},{x:8,y:-3,z:0},.2,figure)
  assert.ok(spines>=hangShapes*2,'each shape drew both drawings')
})
