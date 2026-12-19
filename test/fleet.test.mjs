import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import * as T from 'three'
import {traffic as cityTraffic,movingCars,fleet,kerbBody} from '../src/world/street/fleet.js'
import {optics} from '../src/world/street/light.js'
import {readPlan,onPhone} from '../src/island/plan.js'
import {traffic as islandTraffic} from '../src/island/traffic/routes.js'

const plan = readPlan(JSON.parse(readFileSync(new URL('../data/island/plan.json',import.meta.url),'utf8')))

// A runner's path: steps of a physics tick at up to 70 m/s, turning, now
// and then set down somewhere else (a restart, a teleport), over several
// signal cycles, with ticks on either side of each cycle's change.
function* run(places,seconds,seed=11) {
  let s = seed
  const random = () => (s = (s*16807)%2147483647)/2147483647
  const at = {x:0,y:0,z:0}
  let heading = 0, speed = 0, t = 29.9
  const goTo = () => { const [x,z] = places[Math.floor(random()*places.length)]; at.x = x+40*random(); at.z = z+40*random() }
  goTo()
  for (let k = 0; k < seconds*60; k++) {
    t += 1/60
    if (random() < .002) goTo()
    if (random() < .01) speed = 70*random()**2
    heading += (random()-.5)*.2
    at.x += Math.cos(heading)*speed/60
    at.z += Math.sin(heading)*speed/60
    yield [t,at]
  }
}

const bytes = a => Buffer.from(a.buffer,a.byteOffset,a.byteLength)

// The narrowed search keeps the same queues as the full one: the same cars,
// in the same order, in the same places at the same speeds.
function same(t,places,seconds,radius) {
  const n = t.cars.length
  const full = {out:new Float32Array(4*n),speed:new Float32Array(n),ids:[]}
  const narrow = {out:new Float32Array(4*n),speed:new Float32Array(n),ids:[]}
  const near = t.positions.narrow()
  let calls = 0, cars = 0
  for (const [time,at] of run(places,seconds)) {
    t.positions(full.out,time,null,full.speed,null,at,radius,full.ids)
    t.positions(narrow.out,time,null,narrow.speed,null,at,radius,narrow.ids,near)
    assert.deepEqual(narrow.ids,full.ids,'t '+time)
    // Every pose written, near or not: the same queues pass the search.
    assert.ok(bytes(narrow.out).equals(bytes(full.out)),'poses at t '+time)
    assert.ok(bytes(narrow.speed).equals(bytes(full.speed)),'speeds at t '+time)
    calls++
    cars += full.ids.length
  }
  return cars/calls
}

test('the island\'s colliders search near the runner and find the same cars as a search of the whole island', () => {
  const places = [[0,0],...plan.junctions.filter((j,k) => k%37 === 0).map(j => [j.x,j.z])]
  for (const p of [plan,onPhone(plan)]) {
    const cars = same(islandTraffic(p),places,25,100)
    assert.ok(cars > 3,'cars near the runner: '+cars.toFixed(1))
  }
  // A small radius, where a queue's own stretch and the next differ most.
  same(islandTraffic(plan),places,20,8)
})

test('so do Sunset City\'s, and its runner\'s bodies are the same', () => {
  const places = [[0,0],[94,294],[-200,-300],[300,-100],[12,-108],[-150,400]]
  for (const borough of [false,true]) {
    const cars = same(cityTraffic(borough),places,60,100)
    assert.ok(cars > 3,'cars near the runner: '+cars.toFixed(1))
    same(cityTraffic(borough),places,60,8)
  }
  // The colliders themselves: bodies, poses and velocities.
  const narrow = movingCars(), full = movingCars()
  for (const [t,at] of run(places,30,5)) {
    const a = narrow(t,at,100).map(b => ({...b}))
    const b = full(t,{x:at.x,y:at.y,z:at.z},100).map(b => ({...b}))
    assert.deepEqual(a,b)
  }
  // A place that is no place searches as the full search does.
  const t = cityTraffic(false), n = t.cars.length, near = t.positions.narrow(), ids = [], all = []
  for (const at of [{x:NaN,z:0},{x:0,z:Infinity}]) {
    t.positions(new Float32Array(4*n),40,null,null,null,at,100,ids,near)
    t.positions(new Float32Array(4*n),40,null,null,null,at,100,all)
    assert.deepEqual(ids,all)
  }
})

// Two bodies alike in every field, to the bit.
function alike(a,b,what) {
  const keys = Object.keys(a)
  assert.deepEqual(Object.keys(b),keys,what)
  for (const key of keys) if (!Object.is(a[key],b[key])) assert.fail(what+': '+key+' '+a[key]+' against '+b[key])
}

// How high a type of car's bodies stand and how tall they are, [y,h] of
// its hood and of its cabin if it has one: a parked car's, made apart.
const heights = new Map()
function heightsOf(type) {
  if (!heights.has(type)) {
    const made = []
    kerbBody({solid(x,y,z,w,h) { made.push([y,h]) }},{x:0,z:0,dx:0,dz:1,type})
    heights.set(type,made)
  }
  return heights.get(type)
}

// A fleet's moving bodies made both ways: every one at once, by a search of
// the whole map before any other, as they were once made at the start; and
// each as its car first comes near the runner. What physics is handed must
// be the same: it files a body under its id, so the ids above all. The
// runner is looked at every so many steps of its path.
function madeAlike(make,cars,places,seconds,seed,every) {
  const atOnce = make(), asNeared = make(), n = cars.length, mine = new Map()
  let step = 0, looks = 0, late = 0, handed = 0, time = 0
  for (const [t,at] of run(places,seconds,seed)) {
    if (step++%every) continue
    time = t
    const all = atOnce(t), near = asNeared(t,at,100), want = atOnce(t,{...at},100)
    assert.equal(near.length,want.length,'t '+t)
    for (let k = 0; k < near.length; k++) {
      const b = near[k]
      // The search of the whole map and the search near hand out one body.
      assert.ok(want[k] === all[want[k].id],'t '+t)
      alike(b,want[k],'t '+t+', body '+k)
      // Asked for again, a body is the one handed out before.
      if (mine.has(b.id)) assert.ok(mine.get(b.id) === b,'t '+t+', body '+b.id)
      else {
        mine.set(b.id,b)
        if (looks) late++
      }
    }
    looks++
    handed += near.length
  }
  // The rest are made when the whole map is asked for: each under its own
  // number, whatever was made before it, and those made before are kept.
  const all = atOnce(time), rest = asNeared(time)
  assert.equal(rest.length,all.length)
  for (let i = 0; i < all.length; i++) alike(rest[i],all[i],'body '+i)
  for (const [id,b] of mine) assert.ok(rest[id] === b,'body '+id)
  assert.ok(asNeared(time+1) === rest)
  // A hood has its car's number, and the cabins follow every hood in the
  // cars' order (a bus is one body): each cabin over its own car, and both
  // as high and as tall as the same car parked.
  let cabin = n
  for (let i = 0; i < n; i++) {
    const [low,high] = heightsOf(cars[i].type)
    assert.equal(all[i].id,i)
    assert.deepEqual([all[i].y,all[i].h],low,'car '+i)
    if (!high) continue
    const top = all[cabin]
    assert.equal(top.id,cabin++)
    assert.ok(Math.hypot(top.x-all[i].x,top.z-all[i].z) < 1,'the cabin of car '+i)
    assert.deepEqual([top.y,top.h],high,'the cabin of car '+i)
  }
  assert.equal(cabin,all.length)
  return {late,handed,looks}
}

test('the island\'s moving bodies, made as each car first comes near, are those made all at once', () => {
  const t = islandTraffic(plan)
  // The fleet over the island's own traffic, with nothing parked.
  const make = () => fleet({scene:new T.Scene(),u:{time:{value:0}},tick() {},material:() => new T.ShaderMaterial(),solid() {},
    mapTraffic:{cars:[...t.cars],positions:t.positions,parked:[]}},[],optics())
  const places = [[0,0],...plan.junctions.filter((j,k) => k%37 === 0).map(j => [j.x,j.z])]
  const {late,handed,looks} = madeAlike(make,t.cars,places,25,3,20)
  assert.ok(handed/looks > 6,'bodies near the runner: '+(handed/looks).toFixed(1))
  assert.ok(late > 20,'bodies first made on the way: '+late)
})

test('so are Sunset City\'s', () => {
  const places = [[0,0],[94,294],[-200,-300],[300,-100],[12,-108],[-150,400]]
  for (const borough of [false,true]) {
    const {late,handed,looks} = madeAlike(() => movingCars(borough),cityTraffic(borough).cars,places,60,5,10)
    assert.ok(handed/looks > 6,'bodies near the runner: '+(handed/looks).toFixed(1))
    assert.ok(late > 20,'bodies first made on the way: '+late)
  }
})
