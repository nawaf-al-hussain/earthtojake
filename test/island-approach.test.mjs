import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import * as T from 'three'
import {RING,FASTEST,across,beside,ringOf,edgeOf,wanted,loads,outline} from '../src/island/approach.js'
import {make} from '../src/island/approach/makers.js'
import {pack} from '../src/render/pack.js'
import {shed} from '../src/render/trickle.js'
import {LOOKAHEAD,AHEAD_MAX,SEND_BYTES} from '../src/island/index.js'
import {CHUNK} from '../src/island/perf/chunks.js'
import {tram} from '../src/world/tram.js'
import {IRONWORK} from '../src/world/tram/ironwork.js'
import {line} from '../src/world/tram/route.js'
import {ROOSEVELT} from '../src/island/water/index.js'
import {page,crossed,differs,weigh,settle} from './approach.mjs'

const MB = n => Math.round(n/1e4)/100
const spot = (x,z,show = 200) => ({name:'spot',at:[x,z],show,make:{maker:'ironwork',x,z,turn:0,terminal:false,index:0,y:64}})
const empty = g => !g.index && Object.keys(g.attributes).length === 0
// A part of a page, x, z: registered and its mesh built, as a builder does.
const held = (p,x,z) => {
  const part = p.ctx.approach(spot(x,z)), mesh = part.hold(new T.Mesh(make(part.make),p.ctx.material()))
  return {part,mesh}
}
// The island's tram, as its harbour builds it.
const islandTram = options => {
  const p = page(options)
  tram(p.ctx,line(ROOSEVELT))
  return p
}

test('a part is asked for inside its ring and kept a way past it',() => {
  const part = {at:[0,0],show:200,state:'down'}
  assert.equal(ringOf(part),200+RING.margin)
  assert.equal(edgeOf(part),200+RING.margin+RING.linger)
  assert.equal(wanted(ringOf(part)+1,part),null)
  assert.equal(wanted(ringOf(part)-1,part),'ask')
  for (const state of ['asked','rising','up']) {
    assert.equal(wanted(ringOf(part)+1,{...part,state}),null,state+': kept between the ring and the edge')
    assert.equal(wanted(edgeOf(part)+1,{...part,state}),'drop')
  }
  assert.equal(across(part,{x:3,y:900,z:4}),5,'across the ground: height does not count')
})

test('the ring leaves time for the build at any speed the player moves at',() => {
  // Three seconds at a speed above any the player reaches, before the
  // island's look ahead adds its own.
  assert.ok(RING.margin >= 3*FASTEST)
  assert.ok(FASTEST*LOOKAHEAD <= AHEAD_MAX,'heading straight for it, the look ahead is not cut short')
  // A part let go is not asked for again by turning round on the spot.
  assert.ok(RING.linger >= 200)
})

test('a geometry goes to the card in loads of about a frame\'s worth, each field once',() => {
  const g = make(spot(0,0).make), fields = Object.keys(g.attributes)
  const whole = loads(g,Infinity)
  assert.equal(whole.length,1)
  assert.deepEqual(Object.keys(whole[0].attributes),fields)
  const each = loads(g,1)
  assert.deepEqual(each.map(l => Object.keys(l.attributes)),fields.map(f => [f]))
  for (const [k,l] of each.entries()) assert.equal(l.attributes[fields[k]],g.attributes[fields[k]],'the same buffer, not a copy')
  for (const tier of ['high','low']) for (const l of loads(g,SEND_BYTES[tier])) {
    const most = Math.max(...Object.values(l.attributes).map(a => a.array.byteLength))
    assert.ok(weigh({index:{array:new Uint8Array(0)},attributes:l.attributes}) < SEND_BYTES[tier]+most,tier+': a load ends with the field that fills it')
  }
  // A field already let go (its array given to the card) is not sent again.
  g.attributes.uv.array = null
  assert.deepEqual(loads(g,Infinity).flatMap(l => Object.keys(l.attributes)),fields.filter(f => f !== 'uv'))
})

test('a part comes as the player nears it, is kept past its ring and leaves beyond',async () => {
  const p = page(), {part,mesh} = held(p,5000,0), material = mesh.material
  mesh.name = 'spot'
  assert.equal(part.up,false)
  p.frame([5000-ringOf(part)-1,30,0])
  assert.equal(p.jobs.length,0,'outside the ring: not asked for')
  assert.ok(empty(mesh.geometry),'no vertices on the card while it is out of reach')
  p.frame([5000-ringOf(part)+1,30,0])
  assert.equal(p.jobs.length,1)
  assert.deepEqual(p.jobs[0].message,{kind:'part',...part.make})
  assert.ok(Math.abs(p.jobs[0].priority()-(RING.margin-1)) < 1e-6,'its place in the workers\' queue: the metres left before it shows')
  p.frame([5000-ringOf(part)+1,30,0])
  assert.equal(p.jobs.length,1,'asked for once')
  p.jobs[0].answer()
  await settle()
  assert.ok(empty(mesh.geometry),'not drawn while it is on its way')
  p.frame([4800,30,0])
  assert.equal(p.sent.length,0,'finished in one frame')
  p.frame([4800,30,0])
  assert.equal(p.sent.length,1,'sent in the following ones')
  assert.ok(empty(mesh.geometry))
  p.frame([4800,30,0])
  assert.equal(part.up,true)
  assert.equal(differs(mesh.geometry,make(part.make)),null,'the mesh holds the part\'s vertices, as built at the start')
  assert.equal(mesh.material,material)
  assert.equal(mesh.name,'spot')
  // Let go: the vertices, and the loads that were sent and never drawn.
  let gone = 0
  for (const g of [mesh.geometry,...part.sent]) g.addEventListener('dispose',() => gone++)
  p.frame([5000-edgeOf(part)+1,30,0])
  assert.equal(part.up,true,'kept between the ring and the edge')
  p.frame([5000-edgeOf(part)-1,30,0])
  assert.equal(part.up,false)
  assert.equal(gone,2)
  assert.ok(empty(mesh.geometry))
  assert.equal(part.sent.length,0)
  // And asked for again on the way back.
  p.frame([5000-ringOf(part)+1,30,0])
  assert.equal(p.jobs.length,2)
})

test('where the player is heading counts, and so does the eye',() => {
  const p = page(), {part} = held(p,5000,0)
  p.frame([3000,0,0],[5000-ringOf(part)+1,0,0])
  assert.equal(p.jobs.length,1,'asked for from afar when the player is heading there')
  const q = page()
  held(q,5000,0)
  q.ctx.island = {ahead:new T.Vector3(0,0,0)}
  for (const fn of q.ticks) fn(0,1/60,{position:new T.Vector3(5000,0,0)},new T.Vector3(0,0,0))
  assert.equal(q.jobs.length,1,'asked for when only the eye is near')
})

test('nothing is asked for before play, and a part left before it came is dropped',async () => {
  const p = page(), {part,mesh} = held(p,5000,0)
  for (const fn of p.ticks) fn(0,1/60,{position:new T.Vector3(5000,0,0)},new T.Vector3(5000,0,0))
  assert.equal(p.jobs.length,0,'the island is still loading')
  assert.equal(part.outline,true,'and its outline stands for the light\'s bake')
  p.frame([5000,0,0])
  p.frame([0,0,0])
  assert.equal(part.state,'down')
  p.jobs[0].answer()
  await settle()
  for (let k = 0; k < 4; k++) p.frame([0,0,0])
  assert.equal(p.sent.length,0,'a reply for a part already let go is not sent to the card')
  assert.ok(empty(mesh.geometry))
  // Left while it was being sent: what was sent is taken back.
  p.frame([5000,0,0])
  p.jobs[1].answer()
  await settle()
  p.frame([5000,0,0])
  p.frame([5000,0,0])
  let gone = 0
  for (const g of [part.made,...part.sent]) g.addEventListener('dispose',() => gone++)
  p.frame([0,0,0])
  assert.equal(gone,2)
  assert.equal(part.state,'down')
  for (let k = 0; k < 4; k++) p.frame([0,0,0])
  assert.ok(empty(mesh.geometry))
})

test('a part in reach of the start is built there, and one the scenery cuts stays',() => {
  const p = page(), near = p.ctx.approach(spot(400,0)), cut = p.ctx.approach(spot(-400,0)), big = p.ctx.approach(spot(5000,0))
  const built = make(near.make), mesh = near.hold(new T.Mesh(built,p.ctx.material()))
  assert.equal(near.up,true)
  assert.equal(mesh.geometry,built,'held from the start, as before')
  const whole = cut.hold(new T.Mesh(make(cut.make),p.ctx.material()))
  whole.add(new T.Mesh())
  // As many triangles as the scenery's cutting takes: it is the cutting's.
  const wide = make(big.make)
  wide.setIndex(new T.BufferAttribute(new Uint32Array(3*CHUNK.triangles),1))
  assert.equal(big.hold(new T.Mesh(wide,p.ctx.material())).geometry,wide)
  assert.equal(big.up,true)
  big.mesh.userData.runs = true
  p.frame([0,0,9000])
  assert.equal(near.up,false,'let go like any other once the player is far')
  assert.ok(empty(mesh.geometry))
  assert.equal(cut.up,true,'cut into squares at the start: left as it is')
  assert.equal(big.up,true,'drawn by its squares in view: left as it is')
  assert.equal(big.mesh.geometry,wide)
  p.frame([400,0,0])
  assert.equal(p.jobs.length,1)
  assert.equal(p.jobs[0].message.x,400)
})

test('a part that lies along lines is measured to the nearest of them',() => {
  const bend = [0,0,100,0,100,50]
  assert.equal(beside(bend,{x:50,z:30}),30)
  assert.equal(beside(bend,{x:-30,z:40}),50,'past an end, to the end')
  assert.equal(beside(bend,{x:130,z:50}),30)
  assert.equal(beside(bend,{x:100,z:20}),0)
  const part = {along:[bend,[0,1000,100,1000]],show:200}
  assert.equal(across(part,{x:50,z:900}),100)
  assert.equal(across(part,{x:50,z:-10}),10)
  // Asked for inside the ring of either line, from anywhere along it.
  const p = page(), long = p.ctx.approach({name:'along',along:[[5000,0,9000,0]],show:200,make:spot(5000,0).make})
  long.hold(new T.Mesh(make(long.make),p.ctx.material()))
  assert.equal(long.up,false)
  p.frame([7000,0,ringOf(long)+10])
  assert.equal(p.jobs.length,0)
  p.frame([7000,0,ringOf(long)-10])
  assert.equal(p.jobs.length,1)
})

test('a part whose vertices other meshes share tells them as they come and go',async () => {
  const p = page(), heard = []
  const part = p.ctx.approach({...spot(5000,0),raised:g => heard.push(g),lowered:() => heard.push('gone')})
  // A wide mesh that is rewritten as the game runs is not the cutting's
  // (perf/chunks.js leaves it): it comes and goes like any other.
  const wide = make(part.make)
  wide.setIndex(new T.BufferAttribute(new Uint32Array(3*CHUNK.triangles),1))
  const mesh = new T.Mesh(wide,p.ctx.material())
  mesh.userData.dynamic = true
  part.hold(mesh)
  assert.equal(part.up,false)
  p.frame([5000,0,0])
  p.jobs[0].answer()
  await settle()
  for (let k = 0; k < 6; k++) p.frame([5000,0,0])
  assert.equal(part.up,true)
  assert.deepEqual(heard,[mesh.geometry])
  p.frame([0,0,0])
  assert.deepEqual(heard.slice(1),['gone'])
  // Let go before it was up: nobody was given it, nobody is told.
  p.frame([5000,0,0])
  p.frame([0,0,0])
  assert.equal(heard.length,2)
})

test('a part keeps its outline for the wide shadow map, and lets it go in the first frame',() => {
  const p = page(), part = p.ctx.approach(spot(5000,0)), full = make(part.make)
  const mesh = part.hold(new T.Mesh(full,p.ctx.material()))
  // What the bake draws: the same triangles, from the same buffers.
  assert.deepEqual(Object.keys(mesh.geometry.attributes),['position'])
  assert.equal(mesh.geometry.attributes.position,full.attributes.position)
  assert.equal(mesh.geometry.index,full.index)
  assert.ok(weigh(mesh.geometry) < .4*weigh(full),'a third of the part, and its index')
  assert.deepEqual(Object.keys(outline(full,true).attributes),['position','uv'],'with a picture that cuts it out, where the picture lies')
  let gone = 0
  mesh.geometry.addEventListener('dispose',() => gone++)
  p.frame([0,0,0])
  assert.equal(gone,1)
  assert.ok(empty(mesh.geometry))
  assert.equal(part.outline,false)
  // The island bakes that map once, as it finishes loading, from whatever
  // is visible in the scene then; frames, and so ticks, only follow.
  const island = readFileSync(new URL('../src/island/index.js',import.meta.url),'utf8')
  assert.match(island,/const city = wide \? \{[^}]*\} : null\n\s*wide = false/)
  assert.match(island,/await ctx\.step\('baked'\)\n\s*ctx\.finish\(\)\n\}/)
  const shadows = readFileSync(new URL('../src/render/shadows.js',import.meta.url),'utf8')
  assert.match(shadows,/const blocks=casters\(scene,material,true,/)
  assert.match(shadows,/root\.traverseVisible\(o=>\{\s*if \(!o\.isMesh \|\| !o\.castShadow/)
})

test('a worker that fails leaves the part down and is not asked again',async () => {
  const p = page(), {part} = held(p,5000,0)
  const warn = console.warn
  const said = []
  console.warn = text => said.push(text)
  try {
    p.frame([5000,0,0])
    p.jobs[0].fail(new Error('no worker'))
    await settle()
    for (let k = 0; k < 3; k++) p.frame([5000,0,0])
  } finally { console.warn = warn }
  assert.equal(p.jobs.length,1)
  assert.equal(part.up,false)
  assert.match(said[0],/Island part spot: no worker/)
})

test('on the light setting a late part is packed and shed as the scene was at the start',async () => {
  // At the start: the whole scene packed, then its arrays shed and padded.
  const first = page({low:true,approach:false}), scene = new T.Scene()
  const whole = new T.Mesh(make(spot(5000,0).make),first.ctx.material())
  scene.add(whole)
  pack({scene,material:first.ctx.material},{loose:true})
  shed(scene,{pads:true})
  // Late: the same from the driver.
  const p = page({low:true}), {part,mesh} = held(p,5000,0)
  p.ctx.pads = true
  p.frame([5000,0,0])
  p.jobs[0].answer()
  await settle()
  for (let k = 0; k < 8 && !part.up; k++) p.frame([5000,0,0])
  assert.equal(part.up,true)
  assert.equal(mesh.geometry.attributes.color.array.constructor,Uint8Array,'colours in bytes')
  assert.equal(mesh.geometry.attributes.color.isInterleavedBufferAttribute,true,'padded for the card')
  assert.equal(differs(mesh.geometry,whole.geometry),null)
  assert.ok(weigh(mesh.geometry) < .85*weigh(make(part.make)))
  // Its arrays go as they reach the card.
  const discards = Object.values(mesh.geometry.attributes).map(a => Object.hasOwn(a.data ?? a,'onUploadCallback'))
  assert.deepEqual(discards,discards.map(() => true))
})

test('the air tram registers its ironwork, and nothing else of it moves',() => {
  const city = islandTram({approach:false}), island = islandTram()
  assert.equal(island.driver.parts.length,4)
  assert.deepEqual(island.added.map(o => o.name),city.added.map(o => o.name),'the same meshes in the scene')
  assert.deepEqual(island.solids,city.solids,'the same colliders, laid at the start')
  assert.deepEqual(island.lights,city.lights)
  assert.equal(island.ticks.length,city.ticks.length+1,'the same ticks, and the driver\'s')
  for (const part of island.driver.parts) {
    const k = island.added.indexOf(part.mesh), whole = city.added[k]
    assert.match(part.name,/^Air tram · .* • ironwork$/)
    assert.equal(part.up,false,'out of reach of the start: none of them is held at first')
    assert.equal(differs(part.mesh.geometry,outline(whole.geometry)),null,'its outline casts in the wide shadow map, as the whole did')
    assert.equal(part.mesh.visible,true,'and is seen by that bake, as before')
    assert.equal(part.mesh.userData.noReflect,true)
    assert.equal(part.mesh.castShadow,whole.castShadow)
    assert.equal(part.mesh.material.fragmentShader,whole.material.fragmentShader)
    // What a worker makes of the message, crossed to the page, is what the
    // tram builds at the start in the city.
    assert.equal(differs(crossed(make(structuredClone(part.make))),whole.geometry),null,part.name)
    assert.ok(whole.geometry.index.count/3 < CHUNK.triangles,part.name+': under the size the scenery is cut at, so drawn whole')
  }
})

test('the ironwork\'s ring lies beyond every place its own rule shows it from',() => {
  const {driver,ticks} = islandTram({approach:true})
  for (const part of driver.parts) {
    const terminal = part.make.terminal
    assert.equal(part.show,terminal ? IRONWORK.station : IRONWORK.pylon)
    assert.ok(ringOf(part)-part.show >= 3*FASTEST)
    // The rule itself, run from places all round and above: it never shows
    // the ironwork from further across the ground than the part says.
    const [x,z] = part.at
    let shown = 0
    for (let a = 0; a < 16; a++) for (const y of [-30,0,20,60,120,400]) for (const [d,may] of [[part.show-2,true],[part.show+.5,false],[ringOf(part),false]]) {
      const eye = new T.Vector3(x+d*Math.cos(a*Math.PI/8),y,z+d*Math.sin(a*Math.PI/8))
      for (const fn of ticks) fn(0,0,{position:eye},eye)
      if (!may) assert.equal(part.mesh.visible,false,`${part.name}: hidden ${d} m off at height ${y}`)
      else if (part.mesh.visible) shown++
    }
    assert.ok(shown > 0,part.name+': shown from inside it')
  }
})

test('what the tram\'s ironwork held from the first frame, and holds now',async () => {
  const island = islandTram({low:true}), parts = island.driver.parts
  island.ctx.pads = true
  const raw = parts.map(p => weigh(make(p.make)))
  // On the card of a phone: packed and padded.
  const phone = []
  for (const part of parts) {
    island.frame([part.at[0],20,part.at[1]])
    for (const job of island.jobs.splice(0)) job.answer()
    await settle()
    for (let k = 0; k < 8 && !part.up; k++) island.frame([part.at[0],20,part.at[1]])
    phone.push(weigh(part.mesh.geometry))
  }
  const sum = list => list.reduce((a,b) => a+b,0)
  assert.deepEqual(raw.map(MB),[2.17,1.17,1.96,1.17])
  assert.deepEqual(phone.map(MB),[1.76,.95,1.59,.95])
  assert.equal(MB(sum(raw)),6.47,'a computer held this much from the first frame, and holds none at the start')
  assert.equal(MB(sum(phone)),5.25,'and a phone this much')
  // From anywhere, at most what is within reach at once: the far station
  // and the pylon beside it are 55 m apart, the others further.
  const most = (list,at) => sum(list.filter((_,k) => Math.hypot(parts[k].at[0]-at[0],parts[k].at[1]-at[1]) <= edgeOf(parts[k])))
  let worst = 0
  for (let z = 0; z <= 2800; z += 10) worst = Math.max(worst,most(phone,[2170,z]))
  assert.equal(MB(worst),5.25,'all four are held between the stations')
  assert.equal(most(phone,[0,0]),0,'none at the start')
})

test('the island sets the driver up before its scenery is built, and a worker makes the parts',() => {
  const source = readFileSync(new URL('../src/island/index.js',import.meta.url),'utf8')
  const hook = source.indexOf('approaching(ctx,{low,bytes:low ? SEND_BYTES.low : SEND_BYTES.high,')
  assert.ok(hook > 0)
  assert.ok(hook < source.indexOf('for (const [k,g] of grounds.entries())'),'before the grounds and the landmarks are built')
  assert.match(source,/build:\(message,priority\) => shop\.run\(message,\{priority\}\)\.then\(\(\{parcel\}\) => unpack\(parcel\)\)\}\)/)
  const worker = readFileSync(new URL('../src/island/worker.js',import.meta.url),'utf8')
  assert.match(worker,/import \{make\} from '\.\/approach\/makers\.js'/)
  assert.match(worker,/kind === 'part'\) \{[^}]*?send\(id,\{geometry:make\(data\)\}/)
  assert.throws(() => make({maker:'no-such-part'}),/No maker for no-such-part/)
})
