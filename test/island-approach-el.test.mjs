import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {FASTEST,across,beside,ringOf,edgeOf} from '../src/island/approach.js'
import {make} from '../src/island/approach/makers.js'
import {CHUNK} from '../src/island/perf/chunks.js'
import {LINES} from '../src/island/anchors/lines-data.js'
import {straighten} from '../src/island/anchors/median.js'
import {el,BODIES,OVERRUN} from '../src/world/el.js'
import {line,longest} from '../src/world/el/plan.js'
import {model} from '../src/world/rail/train.js'
import {levels,efforts} from '../src/quality.js'
import {page,crossed,differs,settle} from './approach.mjs'

const MB = n => Math.round(n/1e4)/100
// The island's three lines as its entry lays them (anchors/median.js), on
// a page that registers parts (the island) or not. The paint the trains
// wear is the page's picture: any stands for it here.
const lines = LINES.map(l => straighten(l.points))
const built = options => {
  const p = page(options)
  p.ctx.carriagePaint = new T.Texture()
  el(p.ctx,lines)
  return p
}
const bodies = p => p.added.filter(o => o.name === 'Inland El • carriage')
const stands = p => p.added.filter(o => o.name === 'Inland El • distant carriage')
// A frame at time t, the eye at `eye` and turned to `to`.
function play(p,t,eye,to) {
  const camera = new T.PerspectiveCamera(44,1.6,.1,7800)
  camera.position.copy(eye)
  camera.lookAt(to)
  camera.updateMatrixWorld()
  p.ctx.island = {ahead:eye}
  for (const fn of p.ticks) fn(t,1/60,camera,eye)
}
// Every buffer a page's trains hold between them, each once, in bytes.
function weight(p) {
  const seen = new Set()
  for (const b of bodies(p)) for (const a of [b.geometry.index,...Object.values(b.geometry.attributes)]) if (a) seen.add(a)
  return [...seen].reduce((n,a) => n+a.array.byteLength,0)
}
// A train's middle and its two ends, across the ground.
const along = train => [-.5,0,.5].map(f => ({x:train.x+train.ux*train.w*f,z:train.z+train.uz*train.w*f}))
const middle = train => new T.Vector3(train.x,line.floor+1.8,train.z)
// A train out on a line at time t: its number and its box.
const running = (p,t,service = 0) => p.ctx.inlandTrains(t).map((train,i) => ({train,i}))
  .find(({train}) => train.inside && train.line === service)

test('the elevated lines register each service\'s bodywork, and nothing else of them moves',() => {
  const before = built({approach:false}), island = built()
  assert.deepEqual(island.added.map(o => o.name),before.added.map(o => o.name),'the same meshes in the scene')
  assert.deepEqual(island.solids,before.solids,'the same colliders, laid at the start')
  assert.deepEqual(island.lights,before.lights)
  assert.equal(island.ticks.length,before.ticks.length+1,'the same ticks, and the driver\'s')
  assert.deepEqual(island.driver.parts.map(p => p.make),[{maker:'carriages',service:0},{maker:'carriages',service:1}])
  assert.equal(bodies(island).length,12)
  for (const [k,body] of bodies(island).entries()) {
    const whole = bodies(before)[k]
    assert.equal(body.material.name,whole.material.name)
    assert.equal(body.visible,false)
    assert.equal(body.userData.dynamic,true)
    assert.equal(body.castShadow,false,'no train casts in the baked maps: nothing of it is kept for them')
    // Far from every line, a train holds no vertices and no index list.
    assert.deepEqual(Object.keys(body.geometry.attributes),[])
    assert.equal(body.geometry.index,null)
    assert.equal(stands(island)[k].geometry.index.count,stands(before)[k].geometry.index.count,'the distant carriage is held as it was')
  }
  for (const part of island.driver.parts) {
    assert.equal(part.up,false,part.name+': out of reach of the start')
    assert.deepEqual(part.along,lines)
    // What a worker makes of the message, crossed to the page, is what
    // the trains shared at the start; and the same again a second time.
    const whole = bodies(before).find((b,k) => before.ctx.inlandTrains(0)[k].line === part.make.service).geometry
    const master = new T.BufferGeometry().setIndex(new T.BufferAttribute(whole.index.array,1))
    for (const [name,a] of Object.entries(whole.attributes)) master.setAttribute(name,a)
    const made = crossed(make(structuredClone(part.make)))
    assert.equal(differs(made,master),null,part.name)
    assert.equal(differs(crossed(make(structuredClone(part.make))),made),null)
    // Nothing a program is compiled by: the trains' is the same with
    // their vertices or without.
    assert.deepEqual(Object.keys(made.attributes).sort(),['color','normal','position','surface','uv'])
    assert.equal(made.attributes.color.itemSize,3)
  }
  // The longer service's bodywork is as wide as the scenery's cutting
  // takes, but it is rewritten as the game runs, which the cutting leaves.
  assert.ok(make({maker:'carriages',service:0}).index.count/3 >= CHUNK.triangles)
})

test('a train is never further from its line than the part allows for',() => {
  assert.equal(longest,6*18.6)
  assert.equal(OVERRUN,longest+line.tracks)
  const p = built({approach:false})
  let furthest = 0, out = 0
  for (let t = 0; t < 2400; t += .37) for (const train of p.ctx.inlandTrains(t)) {
    if (!train.inside) continue
    out++
    for (const point of along(train)) furthest = Math.max(furthest,Math.min(...lines.map(l => beside(l,point))))
  }
  assert.ok(out > 20000)
  assert.ok(furthest <= OVERRUN,`${furthest} m`)
  assert.ok(furthest > .9*longest,'a train does run its length past the end of its line: the allowance is needed')
})

test('the bodywork\'s ring lies beyond every place the line\'s own rule shows it from',() => {
  const island = built(), before = built({approach:false})
  // The crowd setting only ever shortens the distance.
  for (const level of levels) for (const effort of efforts) assert.ok(level.crowd*effort <= 1)
  for (const part of island.driver.parts) {
    assert.equal(part.show,BODIES+OVERRUN)
    assert.ok(ringOf(part)-part.show >= 3*FASTEST)
    assert.ok(across(part,{x:0,z:0}) > edgeOf(part),'out of reach of the start')
  }
  const [part] = island.driver.parts
  // The rule as it was, from places all round the trains, beside them and
  // past their ends, at any height: a body shows only within the part's
  // show distance of a line, and does show out past a line's end.
  let shown = 0, widest = 0
  for (let t = 0; t < 900; t += 13.3) for (const [i,train] of before.ctx.inlandTrains(t).entries()) {
    if (!train.inside) continue
    for (const point of along(train)) for (let a = 0; a < 8; a++) for (const d of [20,BODIES-2,BODIES+2,400]) for (const y of [line.floor,40]) {
      const eye = new T.Vector3(point.x+d*Math.cos(a*Math.PI/4),y,point.z+d*Math.sin(a*Math.PI/4))
      play(before,t,eye,middle(train))
      const far = across(part,eye)
      if (!bodies(before)[i].visible) continue
      shown++
      widest = Math.max(widest,far)
      assert.ok(far <= part.show,`${far} m from the lines`)
    }
  }
  assert.ok(shown > 500)
  assert.ok(widest > BODIES+.5*longest)
})

test('a line\'s trains take their bodywork as the player nears, and draw as they did',async () => {
  for (const low of [false,true]) {
    const island = built({low}), before = built({approach:false,low})
    const t = 31, {train,i} = running(before,t), [part] = island.driver.parts
    const off = (d,y = 30) => new T.Vector3(train.x-train.uz*d,y,train.z+train.ux*d)
    play(island,t,new T.Vector3(0,2,0),middle(train))
    assert.equal(island.jobs.length,0,'nothing is asked for at the start')
    // Inside the ring: both services run every line, and both are asked for.
    const from = off(BODIES+OVERRUN+200)
    assert.ok(across(part,from) < ringOf(part) && across(part,from) > part.show)
    play(island,t,from,middle(train))
    assert.deepEqual(island.jobs.map(j => j.message),[{kind:'part',maker:'carriages',service:0},{kind:'part',maker:'carriages',service:1}])
    assert.ok(island.jobs[0].priority() > 0,'the metres left before it shows')
    for (const job of island.jobs) job.answer()
    await settle()
    for (let k = 0; k < 12; k++) play(island,t,from,middle(train))
    assert.deepEqual(island.driver.parts.map(p => p.up),[true,true])
    // Each field went to the card once, in loads, before a train took it.
    const sent = island.sent.flatMap(g => Object.values(g.attributes))
    assert.equal(sent.length,10)
    assert.equal(new Set(sent).size,10)
    for (const [k,body] of bodies(island).entries()) {
      const whole = bodies(before)[k].geometry, g = body.geometry, service = before.ctx.inlandTrains(0)[k].line
      const mates = bodies(island).filter((b,j) => before.ctx.inlandTrains(0)[j].line === service)
      for (const [name,a] of Object.entries(g.attributes)) {
        assert.ok(sent.includes(a),name+' is the one sent')
        assert.equal(a,mates[0].geometry.attributes[name],'shared by the service\'s trains, as before')
        assert.equal(a.array.constructor,whole.attributes[name].array.constructor,'not packed: a train\'s body never was')
      }
      assert.equal(differs(g,whole),null,'its own index list, rewritten as the game runs, and the same vertices')
      assert.equal(g.index.usage,T.DynamicDrawUsage)
      assert.notEqual(g.index,mates.find(b => b !== body).geometry.index)
    }
    // Close by, turned to the train and away from it: every train draws
    // the same coaches from the same list as on a page that held them all
    // along, and the distant carriages show for the same trains.
    for (const [eye,to] of [[off(60),middle(train)],[off(20,4),middle(train)],[off(100),off(300)],[off(BODIES+40),middle(train)]]) {
      play(island,t,eye,to)
      play(before,t,eye,to)
      for (const [k,body] of bodies(island).entries()) {
        const old = bodies(before)[k]
        assert.equal(body.visible,old.visible)
        assert.equal(stands(island)[k].visible,stands(before)[k].visible)
        assert.deepEqual(body.position.toArray(),old.position.toArray())
        assert.equal(body.rotation.y,old.rotation.y)
        assert.deepEqual(body.geometry.drawRange,old.geometry.drawRange)
        const n = body.geometry.drawRange.count
        assert.deepEqual(body.geometry.index.array.subarray(0,n),old.geometry.index.array.subarray(0,n))
      }
    }
    play(island,t,off(60),middle(train))
    assert.equal(bodies(island)[i].visible,true)
    assert.ok(bodies(island)[i].geometry.drawRange.count > 0)
    // Kept a way past the ring, then let go: off the card, and the page.
    play(island,t,off(ringOf(part)+100),middle(train))
    assert.deepEqual(island.driver.parts.map(p => p.up),[true,true])
    let gone = 0
    for (const g of [...bodies(island).map(b => b.geometry),...island.sent]) g.addEventListener('dispose',() => gone++)
    play(island,t,off(edgeOf(part)+OVERRUN+100),middle(train))
    assert.deepEqual(island.driver.parts.map(p => p.up),[false,false])
    assert.equal(gone,12+island.sent.length)
    for (const body of bodies(island)) {
      assert.deepEqual(Object.keys(body.geometry.attributes),[])
      assert.equal(body.geometry.index,null)
      assert.equal(body.visible,false)
    }
  }
})

test('until its bodywork is on the card a train close by shows as its distant carriage',async () => {
  const island = built(), before = built({approach:false})
  const t = 31, {train,i} = running(before,t)
  const eye = new T.Vector3(train.x-train.uz*50,20,train.z+train.ux*50)
  // Set down beside a train, as no player comes by moving.
  play(before,t,eye,middle(train))
  play(island,t,eye,middle(train))
  assert.deepEqual([bodies(before)[i].visible,stands(before)[i].visible],[true,false])
  assert.deepEqual([bodies(island)[i].visible,stands(island)[i].visible],[false,true])
  for (const job of island.jobs) job.answer()
  await settle()
  for (let k = 0; k < 12; k++) play(island,t,eye,middle(train))
  assert.deepEqual([bodies(island)[i].visible,stands(island)[i].visible],[true,false])
})

test('a train given its bodywork again draws as one that never lost it',() => {
  const shape = model(0,false,line.floor), master = shape.body
  const kept = shape.select(), back = shape.select()
  const frustum = new T.Frustum(), box = new T.Box3(), camera = new T.PerspectiveCamera(44,1.6,.1,7800)
  const look = (picked,x,y,z) => {
    camera.position.set(x,y,z)
    camera.lookAt(0,line.floor,0)
    camera.updateMatrixWorld()
    frustum.setFromProjectionMatrix(new T.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse))
    return picked.cull(0,0,box,frustum,camera.position)
  }
  look(back,30,5,40)
  let gone = 0
  back.geometry.addEventListener('dispose',() => gone++)
  back.clear()
  assert.equal(gone,1)
  assert.deepEqual(Object.keys(back.geometry.attributes),[])
  assert.equal(back.geometry.index,null)
  assert.equal(back.geometry.drawRange.count,0)
  back.fill(master)
  assert.equal(back.geometry.index.usage,T.DynamicDrawUsage)
  for (const [x,y,z] of [[-70,3,25],[10,0,12],[60,30,90],[0,2,400],[-20,1,-30]]) {
    assert.equal(look(back,x,y,z),look(kept,x,y,z))
    const n = kept.geometry.drawRange.count
    assert.equal(back.geometry.drawRange.count,n)
    assert.deepEqual(back.geometry.index.array.subarray(0,n),kept.geometry.index.array.subarray(0,n))
    for (const name of Object.keys(kept.geometry.attributes)) assert.equal(back.geometry.attributes[name],kept.geometry.attributes[name])
  }
})

test('what the trains\' bodywork held from the first frame, and holds now',async () => {
  for (const low of [false,true]) {
    const before = built({approach:false,low}), island = built({low})
    // Both services' vertices, and an index list for each of twelve trains:
    // on the card from the first frame, wherever the player was.
    assert.equal(MB(weight(before)),4.99)
    assert.equal(weight(island),0)
    const {train} = running(before,31)
    const eye = new T.Vector3(train.x,30,train.z+300)
    play(island,31,eye,middle(train))
    for (const job of island.jobs) job.answer()
    await settle()
    for (let k = 0; k < 12; k++) play(island,31,eye,middle(train))
    // Near a line, the same again at most (an index list goes to the card
    // with its train's first draw).
    assert.equal(weight(island),weight(before))
  }
})
