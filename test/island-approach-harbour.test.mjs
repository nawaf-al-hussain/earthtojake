import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {FASTEST,outline,ringOf,edgeOf} from '../src/island/approach.js'
import {make} from '../src/island/approach/makers.js'
import {CHUNK} from '../src/island/perf/chunks.js'
import {harbour,pieces,close,NEAR} from '../src/island/water/index.js'
import {LATE} from '../src/island/water/late.js'
import {liberty} from '../src/island/water/liberty.js'
import {page,crossed,differs,weigh,settle} from './approach.mjs'

const MB = n => Math.round(n/1e4)/100
const sum = list => list.reduce((a,b) => a+b,0)
// The harbour as the island builds it (its sea and its city bridge apart),
// on a page that registers parts (the island) or not.
const built = options => {
  const p = page(options)
  return {...p,harbour:harbour(p.ctx,{water:false,bridges:false})}
}
const late = h => h.harbour.shown.filter(s => s.part)
const eye = (s,d,a = 0,y = 30) => new T.Vector3(s.centre[0]+d*Math.cos(a),y,s.centre[2]+d*Math.sin(a))

test('the bridges up the river and the statue are the pieces that come late, by name',() => {
  const named = [...pieces(),liberty()]
  assert.deepEqual(named.map(p => p.name),Object.keys(LATE))
  for (const [name,builder] of Object.entries(LATE)) assert.equal(builder().name,name)
  const island = built()
  assert.deepEqual(island.driver.parts.map(p => p.make.piece),Object.keys(LATE))
  // The rest (the isles, the far shores, the park piers) show from
  // everywhere, and stay as they were.
  for (const s of island.harbour.shown.filter(s => !s.part)) assert.ok(s.reach > 1e5,s.near.name)
})

test('the harbour stands as it did: its meshes, colliders and ticks, and each full model to the byte',() => {
  const before = built({approach:false}), island = built()
  assert.deepEqual(island.added.map(o => o.name),before.added.map(o => o.name),'the same meshes in the scene')
  assert.deepEqual(island.solids,before.solids,'the same colliders, laid at the start')
  assert.equal(island.ticks.length,before.ticks.length+1,'the same ticks, and the driver\'s')
  for (const s of late(island)) {
    const {part,near} = s, whole = before.added[island.added.indexOf(near)]
    assert.equal(part.name,near.name)
    assert.equal(part.up,false,part.name+': out of reach of the start, so not held at first')
    // The island's wide shadow map is baked once, before the first frame:
    // the model casts in it from its outline, visible as it was.
    assert.equal(differs(near.geometry,outline(whole.geometry)),null)
    assert.equal(near.visible,true)
    assert.equal(near.castShadow,whole.castShadow)
    assert.equal(near.material.name,'Island crossings')
    assert.equal(near.material,s.far.material,'one material with its far blocks, as before')
    // What a worker makes of the message, crossed to the page, is what
    // the harbour builds at the start; and the same again a second time.
    const made = crossed(make(structuredClone(part.make)))
    assert.equal(differs(made,whole.geometry),null,part.name)
    assert.equal(differs(crossed(make(structuredClone(part.make))),made),null)
    assert.ok(whole.geometry.index.count/3 < CHUNK.triangles,part.name+': under the size the scenery is cut at, so drawn whole')
  }
})

test('a full model\'s ring lies beyond every place the harbour shows it from',() => {
  const island = built(), before = built({approach:false})
  // (The harbour's rule is its last tick; the others sail its boats.)
  const tick = h => p => h.ticks.at(-1)(0,0,{position:p},p)
  for (const [k,s] of island.harbour.shown.entries()) {
    if (!s.part) continue
    const {part} = s, old = before.harbour.shown[k]
    assert.equal(part.show,s.reach)
    assert.equal(s.reach,old.reach)
    assert.deepEqual(part.at,[s.centre[0],s.centre[2]])
    assert.ok(ringOf(part)-part.show >= 3*FASTEST)
    assert.ok(Math.hypot(...part.at) > edgeOf(part),'out of reach of the start')
    // The harbour's own rule as it was, from places all round and at any
    // height: the full model never shows from further than the part says.
    for (let a = 0; a < 12; a++) for (const y of [0,60,900]) for (const [d,may] of [[s.reach-1,true],[s.reach+1,false],[ringOf(part),false]]) {
      tick(before)(eye(s,d,a*Math.PI/6,y))
      assert.equal(old.near.visible,may,`${part.name} ${d} m off`)
      assert.equal(old.far.visible,!may)
    }
  }
})

test('the far blocks stand until the full model is on the card, then it shows as before',async () => {
  const island = built(), s = late(island)[0], {part} = s
  // (Down the river from it, away from the other pieces' rings.)
  const at = d => { const p = eye(s,d,-Math.PI/2); return [p.x,p.y,p.z] }
  // Far off: the far blocks, as ever, and nothing asked.
  island.frame(at(edgeOf(part)+50))
  assert.deepEqual([s.near.visible,s.far.visible],[false,true])
  assert.equal(island.jobs.length,0)
  // Inside the ring, still beyond the reach: asked for, built, sent, up.
  island.frame(at(ringOf(part)-5))
  assert.equal(island.jobs.length,1)
  assert.equal(island.jobs[0].message.piece,'Manhattan Bridge')
  assert.equal(island.jobs[0].priority(),ringOf(part)-5-part.show,'the metres left before it shows')
  // Carried inside the reach before it came: the far blocks stay.
  island.frame(at(s.reach-200))
  assert.equal(part.up,false)
  assert.deepEqual([s.near.visible,s.far.visible],[false,true],'never a gap where the bridge is')
  island.jobs[0].answer()
  await settle()
  for (let k = 0; k < 8 && !part.up; k++) island.frame(at(s.reach-200))
  assert.equal(part.up,true)
  island.frame(at(s.reach-200))
  assert.deepEqual([s.near.visible,s.far.visible],[true,false])
  assert.equal(close(s,eye(s,s.reach-1)),true)
  assert.equal(close(s,eye(s,s.reach+1)),false)
  // Out past the reach it is hidden, and kept; past the edge it goes.
  island.frame(at(s.reach+100))
  assert.deepEqual([s.near.visible,s.far.visible,part.up],[false,true,true])
  island.frame(at(edgeOf(part)+1))
  assert.equal(part.up,false)
  assert.equal(Object.keys(s.near.geometry.attributes).length,0)
  // A piece that does not come late shows by its reach alone.
  assert.equal(close({centre:[0,0,0],reach:NEAR},{x:NEAR-1,z:0}),true)
})

test('what the full models held from the first frame, and hold now',async () => {
  const island = built({low:true}), list = late(island), parts = list.map(s => s.part)
  island.ctx.pads = true
  const raw = parts.map(p => weigh(make(p.make)))
  // On the card of a phone: packed and padded.
  const phone = []
  for (const part of parts) {
    const at = [part.at[0],20,part.at[1]]
    island.frame(at)
    for (const job of island.jobs.splice(0)) job.answer()
    await settle()
    for (let k = 0; k < 8 && !part.up; k++) island.frame(at)
    phone.push(weigh(part.mesh.geometry))
  }
  assert.deepEqual(parts.map(p => [p.show,ringOf(p),edgeOf(p)].map(Math.round)),
    [[1605,1905,2165],[1672,1972,2232],[1529,1829,2089],[2200,2500,2760]])
  assert.deepEqual(raw.map(MB),[1.24,1.18,1.51,.12])
  assert.deepEqual(phone.map(MB),[1,.96,1.22,.1])
  assert.equal(MB(sum(raw)),4.04,'a computer held this much from the first frame, and holds none at the start')
  assert.equal(MB(sum(phone)),3.28,'and a phone this much')
  // From anywhere, at most what is within reach at once: the two bridges
  // down the river are a mile apart, the others out of each other's reach.
  const most = (sizes,x,z) => sum(sizes.filter((_,k) => Math.hypot(parts[k].at[0]-x,parts[k].at[1]-z) <= edgeOf(parts[k])))
  let worst = 0
  for (let x = -11000; x <= 16000; x += 50) for (let z = -4000; z <= 5200; z += 50) worst = Math.max(worst,most(phone,x,z))
  assert.equal(MB(worst),1.96,'the most a phone holds of them at any place')
  assert.equal(most(phone,0,0),0,'none at the start')
})
