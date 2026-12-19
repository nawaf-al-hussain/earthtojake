import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import * as T from 'three'
import {readPlan} from '../src/island/plan.js'
import {TILE} from '../src/island/format.js'
import {traffic} from '../src/island/traffic/routes.js'
import {kerbBodies} from '../src/island/traffic/index.js'
import {fleet,kerbBody} from '../src/world/street/fleet.js'
import {optics} from '../src/world/street/light.js'

const plan = readPlan(JSON.parse(readFileSync(new URL('../data/island/plan.json',import.meta.url),'utf8')))
const parked = traffic(plan).parked

// Every body at once, as the island kept them before: each car's in the
// cars' order, filed under the tile its own centre is in.
function atOnce(cars) {
  const all = [], tiles = new Map()
  const ctx = {solid(x,y,z,w,h,d,options = {}) {
    assert.equal(options.tag,'parked')
    all.push(Object.assign([x,y,z,w,h,d,options.yaw ?? 0],{tag:'parked',grip:options.grip ?? false}))
  }}
  for (const car of cars) kerbBody(ctx,car)
  for (const c of all) {
    const key = Math.floor(c[0]/TILE)+','+Math.floor(c[2]/TILE)
    if (!tiles.has(key)) tiles.set(key,[])
    tiles.get(key).push(c)
  }
  return {all,tiles}
}
// Two bodies alike to the last bit: seven numbers, a tag and grip.
function alike(a,b) {
  if (a.length !== 7 || b.length !== 7 || a.tag !== b.tag || a.grip !== b.grip) return false
  for (let i = 0; i < 7; i++) if (!Object.is(a[i],b[i])) return false
  return true
}
function sameList(a,b,what) {
  assert.equal(a.length,b.length,what)
  for (let i = 0; i < a.length; i++) if (!alike(a[i],b[i])) assert.fail(what+', body '+i+': '+[...a[i]]+' against '+[...b[i]])
}

test('a tile\'s parked bodies, made as the tile comes, are the ones once made for the whole island', () => {
  const {all,tiles} = atOnce(parked), {keys,at} = kerbBodies(parked)
  assert.ok(parked.length > 100000 && all.length > parked.length)
  assert.deepEqual(keys,[...tiles.keys()])
  let total = 0
  for (const [key,list] of tiles) {
    const made = at(key)
    sameList(made,list,'tile '+key)
    for (const c of made) assert.deepEqual(Object.keys(c),Object.keys(list[0]))
    total += made.length
  }
  assert.equal(total,all.length)
})

test('a tile that comes again is given its bodies again, the same, and a tile with none is given none', () => {
  const {keys,at} = kerbBodies(parked)
  for (const key of keys) {
    const first = at(key), again = at(key)
    sameList(again,first,'tile '+key)
    // Each asking makes its own: nothing of the first is handed out twice.
    for (let i = 0; i < first.length; i++) assert.notEqual(again[i],first[i])
  }
  assert.deepEqual(at('4000,4000'),[])
  assert.deepEqual(kerbBodies([]).keys,[])
  assert.deepEqual(kerbBodies([]).at('0,0'),[])
})

test('a car whose hood and cabin lie in two tiles gives each tile its own of the two', () => {
  // A van's cabin sits behind its middle: across the line from its hood here.
  const cars = [
    {x:TILE+.2,z:40,dx:1,dz:0,type:'van'},
    {x:90,z:-.1,dx:0,dz:-1,type:'truck'},
    {x:60,z:60,dx:0,dz:1,type:'bus'},
    {x:TILE+30,z:-30,dx:.6,dz:.8,type:'sedan'},
  ]
  const {all,tiles} = atOnce(cars), {keys,at} = kerbBodies(cars)
  assert.equal(all.length,7)
  assert.deepEqual(keys,['1,0','0,0','0,-1','1,-1'])
  assert.deepEqual(keys,[...tiles.keys()])
  for (const key of keys) sameList(at(key),tiles.get(key),'tile '+key)
  // The van's hood, then its cabin; the truck's the other way about.
  sameList(at('1,0'),[all[0]],'the van\'s hood')
  sameList(at('0,0'),[all[1],all[3],all[4]],'the van\'s cabin, the truck\'s, the bus')
  sameList(at('0,-1'),[all[2]],'the truck\'s hood')
  sameList(at('1,-1'),[all[5],all[6]],'the sedan, whole')
  // The island has such cars of its own.
  let split = 0
  const real = atOnce(parked).all
  for (let i = 1; i < real.length; i++) {
    const a = real[i-1], b = real[i]
    if (b[1] > a[1] && Math.hypot(b[0]-a[0],b[2]-a[2]) < 1 &&
      (Math.floor(a[0]/TILE) !== Math.floor(b[0]/TILE) || Math.floor(a[2]/TILE) !== Math.floor(b[2]/TILE))) split++
  }
  assert.ok(split > 0)
})

// The fleet, built over a map's own traffic with nothing on the move.
function built(cars,lent) {
  const solids = []
  const ctx = {scene:new T.Scene(),u:{time:{value:0}},tick() {},material:() => new T.ShaderMaterial(),
    solid(x,y,z,w,h,d,options = {}) { solids.push(Object.assign([x,y,z,w,h,d,options.yaw ?? 0],{tag:options.tag,grip:options.grip ?? false})) },
    mapTraffic:{cars:[],positions(out,t,meters,speed,motion,around,radius,active) { if (active) active.length = 0 },parked:cars,lent}}
  fleet(ctx,[],optics())
  return solids
}

test('the fleet makes a kerbside car\'s bodies itself unless its map lends them', () => {
  const cars = parked.filter((car,i) => i%997 === 0)
  assert.ok(new Set(cars.map(car => car.type)).size >= 4)
  const {all} = atOnce(cars)
  for (const lent of [undefined,false]) sameList(built(cars,lent),all,'lent '+lent)
  assert.deepEqual(built(cars,true),[])
})

test('a tile takes what was lent as it comes, and a tile already here takes it at once', () => {
  const source = readFileSync(new URL('../src/island/index.js',import.meta.url),'utf8')
  const curb = source.slice(source.indexOf('function curb(tile) {'),source.indexOf('ctx.streamed = {'))
  assert.match(curb,/for \(const at of lent\) for \(const c of at\(tile\.key\)\) admit\(tile,c\)\n\s+tile\.curbed = true/)
  const lend = source.slice(source.indexOf('lend(keys,at) {'),source.indexOf('query(x0,z0,x1,z1'))
  assert.match(lend,/lent\.push\(at\)/)
  assert.match(lend,/if \(tile\?\.curbed\) for \(const c of at\(key\)\) admit\(tile,c\)/)
  // A tile that goes loses its colliders and its place, so one that comes
  // back is curbed anew: nothing of the lent bodies outlives its tile.
  assert.match(source,/evict\(tile\)\n\s+Object\.assign\(tile,\{[^\n]*shapes:\[\],cells:\[\],[^\n]*curbed:false\}\)/)
  assert.doesNotMatch(source,/kerb\.(get|set)\(/)
})
