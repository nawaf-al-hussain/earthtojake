import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import * as T from 'three'
import {readPlan} from '../src/island/plan.js'
import {TILE} from '../src/island/format.js'
import {traffic} from '../src/island/traffic/routes.js'
import {kerbBodies,islandTraffic} from '../src/island/traffic/index.js'
import {grid} from '../src/island/perf/grid.js'
import {kerb} from '../src/island/perf/kerb.js'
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
  sameKeys(keys,[...tiles.keys()])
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

// Two lists of keys, the same from end to end: where they differ, the first
// place only (a long list left to assert to compare costs all the memory there is).
function sameKeys(got,want) {
  for (let n = 0; n < Math.max(got.length,want.length); n++)
    if (got[n] !== want[n]) assert.fail('key '+n+' of '+want.length+': '+got[n]+' where '+want[n]+' is due')
}
// A map's traffic as the island makes it, in a scene that draws nothing:
// solids, what the fleet makes of its own; lends, what is lent the tiles.
function made({streamed}) {
  const solids = [], lends = []
  const ctx = {scene:new T.Scene(),u:{time:{value:0}},tick() {},material:() => new T.ShaderMaterial(),
    solid(x,y,z,w,h,d,options = {}) { solids.push(Object.assign([x,y,z,w,h,d,options.yaw ?? 0],{tag:options.tag,grip:options.grip ?? false})) }}
  if (streamed) ctx.streamed = {lend(keys,at) { lends.push({keys,at}) }}
  const traffic = islandTraffic(ctx,plan)
  assert.equal(ctx.mapTraffic,traffic)
  assert.equal(typeof ctx.movers,'function')
  return {traffic,solids,lends}
}

test('the island lends its tiles the parked cars\' bodies once, and the fleet makes none of them', () => {
  const {traffic:t,solids,lends} = made({streamed:true})
  assert.equal(t.lent,true)
  assert.equal(solids.length,0)
  assert.equal(lends.length,1)
  const {all,tiles} = atOnce(parked), {keys,at} = lends[0]
  assert.equal(t.parked.length,parked.length)
  sameKeys(keys,[...tiles.keys()])
  let total = 0
  for (const [key,list] of tiles) {
    sameList(at(key),list,'tile '+key)
    total += list.length
  }
  assert.equal(total,all.length)
})

test('a map whose tiles do not come and go has its parked cars\' bodies made by the fleet, as ever', () => {
  const {traffic:t,solids,lends} = made({streamed:false})
  assert.equal(t.lent,false)
  assert.equal(lends.length,0)
  sameList(solids.filter(c => c.tag === 'parked'),atOnce(parked).all,'the bodies made')
})

// The streets' colliders as the island kept them before they were lent:
// every body filed under its tile when it was given, and kept for good.
function kept(tiles,admit) {
  const bodies = new Map()
  return {
    curb(tile) {
      for (const c of bodies.get(tile.key) ?? []) admit(tile,c)
      tile.curbed = true
    },
    add(colliders) {
      const fresh = new Map()
      for (const c of colliders) {
        const key = Math.floor(c[0]/TILE)+','+Math.floor(c[2]/TILE)
        if (!bodies.has(key)) bodies.set(key,[])
        bodies.get(key).push(c)
        if (!fresh.has(key)) fresh.set(key,[])
        fresh.get(key).push(c)
      }
      for (const [key,list] of fresh) {
        const tile = tiles.get(key)
        if (tile?.curbed) for (const c of list) admit(tile,c)
      }
    }}
}
// Tiles that come and go over a grid of colliders, as the island moves
// them: asked for (here, nothing joined yet), come (its own colliders,
// then the kerb's), gone, or spoiled (all of it out, and here again
// waiting to come anew).
function streets(lending) {
  const solids = grid(), tiles = new Map(), asked = []
  const kerbs = lending ? kerb(tiles,solids.admit) : kept(tiles,solids.admit)
  return {solids,tiles,asked,
    ask(key) { tiles.set(key,{key,shapes:[],cells:[]}) },
    come(key) {
      const tile = tiles.get(key), [i,j] = key.split(',').map(Number)
      solids.admit(tile,[(i+.5)*TILE,4,(j+.5)*TILE,20,8,20,0])
      kerbs.curb(tile)
    },
    go(key) { solids.leave(tiles.get(key)); tiles.delete(key) },
    spoil(key) {
      const tile = tiles.get(key)
      solids.leave(tile)
      Object.assign(tile,{shapes:[],cells:[],curbed:false})
    },
    give(cars) {
      if (!lending) return kerbs.add(atOnce(cars).all)
      const {keys,at} = kerbBodies(cars)
      kerbs.lend(keys,key => { asked.push(key); return at(key) })
    }}
}
const FIELDS = ['id','x','y','z','w','h','d','yaw','r','tag','grip','minX','maxX','minY','maxY','minZ','maxZ']
const fields = s => FIELDS.map(f => String(s[f])).join(' ')

test('tiles take the bodies lent them as they come and go, as they took the ones once kept for the whole island', () => {
  const one = parked.filter((car,i) => i%9 === 0), two = parked.filter((car,i) => i%9 === 4)
  const keys = kerbBodies(one).keys
  assert.ok(keys.length > 20)
  const [a,b,c,d,e] = keys, f = keys.at(-1)
  const was = streets(false), now = streets(true)
  let compared = 0
  const both = (step,...args) => {
    was[step](...args)
    now.asked.length = 0
    now[step](...args)
    // Only a tile that is here and has come is made its bodies when they are lent.
    if (step === 'give') for (const key of now.asked) assert.equal(now.tiles.get(key)?.curbed,true,'made for '+key)
    sameKeys([...now.tiles.keys()],[...was.tiles.keys()])
    for (const [key,tile] of was.tiles) {
      const mine = now.tiles.get(key)
      assert.equal(mine.curbed,tile.curbed,key)
      assert.equal(mine.shapes.length,tile.shapes.length,step+' '+args+': the colliders of '+key)
      mine.shapes.forEach((s,n) => assert.equal(fields(s),fields(tile.shapes[n]),step+' '+args+': collider '+n+' of '+key))
      compared += tile.shapes.length
      // And the grid hands the same over the tile.
      const [i,j] = key.split(',').map(Number), handed = []
      for (const g of [was,now]) {
        const ids = []
        g.solids.query(i*TILE-5,j*TILE-5,(i+1)*TILE+5,(j+1)*TILE+5,over => { for (const s of over) ids.push(s.id) })
        handed.push(ids.join())
      }
      assert.equal(handed[1],handed[0],'the grid over '+key)
    }
  }
  for (const key of [a,b,c]) both('ask',key)
  both('come',a); both('come',b)
  // c is on its way when the bodies are lent: it takes them as it comes.
  both('give',one)
  assert.ok(now.tiles.get(a).shapes.length > 1 && now.tiles.get(c).shapes.length === 0)
  both('come',c)
  assert.ok(now.tiles.get(c).shapes.length > 1)
  both('ask',d); both('come',d)
  // A tile let go and asked again takes its bodies again, the same ones.
  const first = now.tiles.get(a).shapes.slice(1)
  both('go',a); both('ask',a); both('come',a)
  const again = now.tiles.get(a).shapes.slice(1)
  assert.equal(again.length,first.length)
  for (let n = 0; n < first.length; n++) {
    assert.notEqual(again[n].id,first[n].id)
    assert.equal(again[n].x,first[n].x)
    assert.equal(again[n].z,first[n].z)
  }
  // More is lent, over tiles here and not here.
  both('give',two)
  both('spoil',b); both('come',b)
  both('ask',e); both('come',e); both('ask',f); both('come',f)
  both('go',d); both('go',c)
  assert.ok(compared > 2000,String(compared))
})

test('the island hands its tiles what is lent through the kerb, and counts it a change', () => {
  const source = readFileSync(new URL('../src/island/index.js',import.meta.url),'utf8')
  assert.match(source,/const kerbs = kerb\(tiles,admit\)/)
  assert.match(source,/function curb\(tile\) \{ kerbs\.curb\(tile\) \}/)
  assert.match(source,/lend\(keys,at\) \{\n\s+kerbs\.lend\(keys,at\)\n\s+version\+\+/)
  // A tile spoiled is curbed anew as it comes again.
  assert.match(source,/evict\(tile\)\n\s+Object\.assign\(tile,\{[^\n]*shapes:\[\],cells:\[\],[^\n]*curbed:false\}\)/)
})
