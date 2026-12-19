import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import * as T from 'three'
import {FASTEST,outline,ringOf,edgeOf} from '../src/island/approach.js'
import {make} from '../src/island/approach/makers.js'
import {CHUNK} from '../src/island/perf/chunks.js'
import {Batch,rng} from '../src/world/batch.js'
import {wires} from '../src/world/bridge/wires.js'
import {tower,GALLERIES} from '../src/world/bridge/tower.js'
import {landing} from '../src/world/bridge/landing.js'
import {span,skew,walk} from '../src/world/bridge/measures.js'
import {placement} from '../src/world/bridge/crossing.js'
import {brooklynFrame} from '../src/island/water/index.js'
import {page,crossed,differs,weigh,settle} from './approach.mjs'

const MB = n => Math.round(n/1e4)/100
const sum = list => list.reduce((a,b) => a+b,0)
const source = readFileSync(new URL('../src/world/bridge.js',import.meta.url),'utf8')

// The Brooklyn Bridge's two towers as the bridge builds them where the
// island has it, on a page that registers parts (the island) or not.
const towers = options => {
  const p = page(options)
  p.ctx.crossing = true
  const frame = placement(brooklynFrame()), b = new Batch().push(frame), random = rng(1883), wire = wires(p.ctx,frame)
  tower(b,wire,0,skew,random,p.ctx,frame)
  tower(b,wire,span,0,random,p.ctx,frame)
  return {...p,structure:b}
}

// Its Manhattan landing, likewise: the walk ends at 975.75 m where the
// bridge is open, and the island leaves out the pavilion and the plaza.
const END = 975.75
const landings = options => {
  const p = page(options)
  p.ctx.crossing = true
  const frame = placement(brooklynFrame())
  landing(p.ctx,walk(frame,wires(p.ctx,frame),{end:END,civic:false}))
  return p
}

test('the towers and the landing are built here as the bridge builds them',() => {
  assert.match(source,/const random=rng\(1883\), b=new Batch\(\), wire=wires\(ctx,frame\)/)
  assert.match(source,/b\.push\(frame\)\n  tower\(b,wire,0,skew,random,ctx,frame\)\n  tower\(b,wire,span,0,random,ctx,frame\)\n/)
  assert.match(source,/const ends=options\.ends\?\?\[borough\?-443:-568,open\?975\.75:farEnd\]/)
  assert.match(source,/const path=open \? walk\(frame,wire,\{end:ends\[1\],civic:options\.civic!==false\}\) : null/)
  assert.match(source,/if \(open\) island\(ctx,path\)/)
  const harbour = readFileSync(new URL('../src/island/water/index.js',import.meta.url),'utf8')
  assert.match(harbour,/bridge\(ctx,\{frame:brooklynFrame\(\),borough:true,open:true,reaches:false,civic:false\}\)/)
})

test('a tower registers its tide walk and galleries, and nothing else of it moves',() => {
  const city = towers({approach:false}), island = towers()
  assert.equal(island.driver.parts.length,2)
  assert.deepEqual(island.added.map(o => o.name),city.added.map(o => o.name),'the same meshes in the scene')
  assert.deepEqual(island.solids,city.solids,'the same colliders, laid at the start')
  assert.ok(city.solids.length > 1000)
  assert.deepEqual(island.lights,city.lights)
  assert.equal(island.ticks.length,city.ticks.length+1,'the same ticks, and the driver\'s')
  assert.equal(differs(island.structure.geometry(),city.structure.geometry()),null,'the same masonry in the bridge\'s own batch')
  for (const part of island.driver.parts) {
    const whole = city.added[island.added.indexOf(part.mesh)]
    assert.equal(part.name,'East River · tide walk and crown galleries')
    assert.equal(part.up,false,'out of reach of the start: not held at first')
    assert.equal(differs(part.mesh.geometry,outline(whole.geometry)),null,'its outline casts in the wide shadow map, as the whole did')
    assert.equal(part.mesh.visible,true,'and is seen by that bake, as before')
    assert.equal(part.mesh.castShadow,whole.castShadow)
    // What a worker makes of the message, crossed to the page, is what
    // the tower builds at the start; and the same again a second time.
    const made = crossed(make(structuredClone(part.make)))
    assert.equal(differs(made,whole.geometry),null)
    assert.equal(differs(crossed(make(structuredClone(part.make))),made),null)
    assert.ok(whole.geometry.index.count/3 < CHUNK.triangles,'under the size the scenery is cut at, so drawn whole')
  }
})

test('the galleries\' ring lies beyond every place the tower\'s own rule shows them from',() => {
  const {driver,ticks} = towers()
  for (const [k,part] of driver.parts.entries()) {
    assert.equal(part.show,GALLERIES)
    assert.ok(ringOf(part)-part.show >= 3*FASTEST)
    assert.ok(Math.hypot(...part.at) > edgeOf(part),'out of reach of the start')
    // The rule itself (the tower's own tick), from places all round and
    // at any height: never shown from further across the ground.
    const [x,z] = part.at, rule = ticks[1+k]
    let shown = 0
    for (let a = 0; a < 16; a++) for (const y of [-20,0,18,60,140]) for (const [d,may] of [[GALLERIES-2,true],[GALLERIES+.5,false],[ringOf(part),false]]) {
      const eye = new T.Vector3(x+d*Math.cos(a*Math.PI/8),y,z+d*Math.sin(a*Math.PI/8))
      rule(0,0,{position:eye},eye)
      if (!may) assert.equal(part.mesh.visible,false,`hidden ${d} m off at height ${y}`)
      else if (part.mesh.visible) shown++
    }
    assert.ok(shown > 0,'shown from beside it')
  }
})

test('what the towers\' galleries held from the first frame, and hold now',async () => {
  const island = towers({low:true}), parts = island.driver.parts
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
  assert.deepEqual(parts.map(p => [p.show,ringOf(p),edgeOf(p)]),[[128,428,688],[128,428,688]])
  assert.deepEqual(raw.map(MB),[2.1,2.06])
  assert.deepEqual(phone.map(MB),[1.7,1.67])
  assert.equal(MB(sum(raw)),4.16,'a computer held this much from the first frame, and holds none at the start')
  assert.equal(MB(sum(phone)),3.37,'and a phone this much')
  // The towers are 485 m apart: from the middle of the span both are in
  // reach, so the most held is what it was.
  const most = (sizes,x,z) => sum(sizes.filter((_,k) => Math.hypot(parts[k].at[0]-x,parts[k].at[1]-z) <= edgeOf(parts[k])))
  const middle = [0,1].map(k => (parts[0].at[k]+parts[1].at[k])/2)
  assert.equal(MB(most(phone,...middle)),MB(sum(phone)))
  assert.equal(most(phone,0,0),0,'none at the start')
})

test('the landing registers its fine work, and nothing else of it moves',() => {
  const city = landings({approach:false}), island = landings()
  assert.deepEqual(island.driver.parts.map(p => p.name),
    ['East River · clock face, arch rings and foundry details','East River · lanterns and flight mosaics'])
  assert.deepEqual(island.added.map(o => o.name),city.added.map(o => o.name),'the same meshes in the scene')
  assert.deepEqual(island.solids,city.solids,'the same colliders, laid at the start')
  assert.ok(city.solids.length > 300)
  assert.deepEqual(island.lights,city.lights)
  assert.equal(island.ticks.length,city.ticks.length+1,'the same ticks, and the driver\'s')
  assert.equal(differs(island.added.at(-1).geometry,city.added.at(-1).geometry),null,'the same approach and steps')
  for (const part of island.driver.parts) {
    const whole = city.added[island.added.indexOf(part.mesh)]
    assert.equal(part.up,false,'out of reach of the start: not held at first')
    assert.equal(differs(part.mesh.geometry,outline(whole.geometry)),null,'its outline casts in the wide shadow map, as the whole did')
    assert.equal(part.mesh.visible,true,'and is seen by that bake, as before')
    assert.equal(part.mesh.castShadow,whole.castShadow)
    // What a worker makes of the message, crossed to the page, is what
    // the landing builds at the start; and the same again a second time.
    const made = crossed(make(structuredClone(part.make)))
    assert.equal(differs(made,whole.geometry),null,part.name)
    assert.equal(differs(crossed(make(structuredClone(part.make))),made),null)
    assert.ok(whole.geometry.index.count/3 < CHUNK.triangles,'under the size the scenery is cut at, so drawn whole')
  }
  // With the pavilion and the plaza (the city's landing), as well.
  const p = page()
  p.ctx.crossing = true
  const frame = placement()
  landing(p.ctx,walk(frame,wires(p.ctx,frame),{end:END,civic:true}))
  const q = page({approach:false})
  q.ctx.crossing = true
  landing(q.ctx,walk(frame,wires(q.ctx,frame),{end:END,civic:true}))
  for (const part of p.driver.parts) {
    const whole = q.added[p.added.indexOf(part.mesh)].geometry
    assert.equal(differs(crossed(make(structuredClone(part.make))),whole),null,part.name+', civic')
  }
})

test('the landing\'s ring lies beyond every place its own rule shows the fine work from',() => {
  const {driver,ticks} = landings()
  for (const [k,part] of driver.parts.entries()) {
    assert.equal(part.show,[242,176][k])
    assert.ok(ringOf(part)-part.show >= 3*FASTEST)
    assert.ok(Math.hypot(...part.at) > edgeOf(part),'out of reach of the start')
    const [x,z] = part.at, rule = ticks[1+k]
    let shown = 0
    for (let a = 0; a < 16; a++) for (const y of [-20,-5,20,80,260]) for (const [d,may] of [[part.show-2,true],[part.show+.5,false],[ringOf(part),false]]) {
      const eye = new T.Vector3(x+d*Math.cos(a*Math.PI/8),y,z+d*Math.sin(a*Math.PI/8))
      rule(0,0,{position:eye},eye)
      if (!may) assert.equal(part.mesh.visible,false,`${part.name}: hidden ${d} m off at height ${y}`)
      else if (part.mesh.visible) shown++
    }
    assert.ok(shown > 0,part.name+': shown from beside it')
  }
})

test('what the landing\'s fine work held from the first frame, and holds now',async () => {
  const island = landings({low:true}), parts = island.driver.parts
  island.ctx.pads = true
  const raw = parts.map(p => weigh(make(p.make)))
  const phone = []
  for (const part of parts) {
    const at = [part.at[0],20,part.at[1]]
    island.frame(at)
    for (const job of island.jobs.splice(0)) job.answer()
    await settle()
    for (let k = 0; k < 8 && !part.up; k++) island.frame(at)
    phone.push(weigh(part.mesh.geometry))
  }
  assert.deepEqual(parts.map(p => [p.show,ringOf(p),edgeOf(p)]),[[242,542,802],[176,476,736]])
  assert.deepEqual(raw.map(MB),[1.89,.74])
  assert.deepEqual(phone.map(MB),[1.53,.6])
  assert.equal(MB(sum(raw)),2.63,'a computer held this much from the first frame, and holds none at the start')
  assert.equal(MB(sum(phone)),2.13,'and a phone this much')
  // The two are 153 m apart: at the landing both are held, as before.
  const most = (sizes,x,z) => sum(sizes.filter((_,k) => Math.hypot(parts[k].at[0]-x,parts[k].at[1]-z) <= edgeOf(parts[k])))
  assert.equal(MB(most(phone,...parts[0].at)),MB(sum(phone)))
  assert.equal(most(phone,0,0),0,'none at the start')
})
