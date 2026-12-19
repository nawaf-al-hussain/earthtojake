import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {setFlagsFromString} from 'node:v8'
import {runInNewContext} from 'node:vm'
import {readPlan} from '../src/island/plan.js'
import {traffic,circuits,fitted,roads,LANE} from '../src/island/traffic/routes.js'
import {crossed,kerbside} from '../src/island/traffic/routes.js'
import {sides} from '../src/island/road/page.js'
import {blocks,walkway} from '../src/island/traffic/people.js'
import {inPlaza} from '../src/island/dress/plaza.js'

const plan = readPlan(JSON.parse(readFileSync(new URL('../data/island/plan.json',import.meta.url),'utf8')))

test('every lane into a junction is handed one lane out, so the circuits close', () => {
  const {list,flow,loops} = circuits(plan)
  const into = new Map(), out = new Map()
  list.forEach((r,k) => {
    into.set(r.to,(into.get(r.to) ?? 0)+flow[k])
    out.set(r.from,(out.get(r.from) ?? 0)+flow[k])
    assert.ok(flow[k] >= 0 && flow[k] <= r.n)
  })
  for (const [n,c] of into) assert.equal(c,out.get(n) ?? 0,'junction '+n)
  assert.ok(loops.length > 0)
})

test('the highways carry traffic too, the riverside parkway end to end', () => {
  const {list,flow} = circuits(plan)
  let all = 0, moving = 0, riverside = 0, along = 0
  list.forEach((r,k) => {
    const s = plan.streets[r.street]
    if (s.cls !== 3) return
    const p = s.points
    let l = 0
    for (let q = 2; q < p.length; q += 2) l += Math.hypot(p[q]-p[q-2],p[q+1]-p[q-1])
    all += l
    if (flow[k]) moving += l
    const x = (p[0]+p.at(-2))/2
    if (s.name === 'HENRY HUDSON PKWY' && x > 3000 && x < 9800) { riverside += l; if (flow[k]) along += l }
  })
  assert.ok(moving > .8*all,Math.round(moving)+' of '+Math.round(all)+' m')
  assert.ok(riverside > 10000 && along === riverside,Math.round(along)+' of '+Math.round(riverside)+' m')
})

test('the parked cars line the kerbs, clear of the crossings, the plaza and every car that passes', () => {
  const t = traffic(plan), {parked} = t
  assert.ok(parked.length > 50000,String(parked.length))
  const cells = new Map()
  for (const c of parked) {
    assert.ok(!inPlaza(c.x,c.z,2),'off the plaza')
    const k = Math.floor(c.x/8)+','+Math.floor(c.z/8)
    if (!cells.has(k)) cells.set(k,[])
    cells.get(k).push(c)
  }
  for (const j of plan.junctions) {
    const ways = j.streets.filter(i => plan.streets[i].oneway !== 2)
    if (ways.length < 3) continue
    const clear = Math.max(...ways.map(i => plan.streets[i].width/2))+5.5
    for (let a = -3; a <= 3; a++) for (let b = -3; b <= 3; b++)
      for (const c of cells.get((Math.floor(j.x/8)+a)+','+(Math.floor(j.z/8)+b)) ?? [])
        assert.ok(Math.hypot(c.x-j.x,c.z-j.z) >= clear-.01,'clear of the crossing')
  }
  // Two cars' outlines (4.6 by 1.88 m) overlap: their sides' projections, both ways.
  const overlap = (p,q) => {
    for (const [ax,az] of [[p.dx,p.dz],[-p.dz,p.dx],[q.dx,q.dz],[-q.dz,q.dx]]) {
      const span = c => {
        const m = c.x*ax+c.z*az, r = Math.abs(c.dx*ax+c.dz*az)*2.3+Math.abs(-c.dz*ax+c.dx*az)*.94
        return [m-r,m+r]
      }
      const [a0,a1] = span(p), [b0,b1] = span(q)
      if (a1 < b0 || b1 < a0) return false
    }
    return true
  }
  const n = t.cars.length, pose = new Float32Array(4*n)
  let hits = 0
  for (let f = 0; f < 40; f++) {
    t.positions(pose,300+f*.75,null,null,null)
    for (let i = 0; i < n; i++) {
      const car = {x:pose[4*i],z:pose[4*i+1],dx:pose[4*i+2],dz:pose[4*i+3]}
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++)
        for (const c of cells.get((Math.floor(car.x/8)+a)+','+(Math.floor(car.z/8)+b)) ?? []) if (overlap(car,c)) hits++
    }
  }
  assert.equal(hits,0,'a moving car through a parked one')
})

// Whether a passing car reaches a point of a parked one, looked up the plain
// way: every line of the circuits a record of its own, by 16 m squares
// under a key of text.
function plainly(loops) {
  const squares = new Map(), SQUARE = 16
  for (const {points:p} of loops) for (let k = 0; k < p.length; k += 2) {
    const q = (k+2)%p.length, line = {x0:p[k],z0:p[k+1],x1:p[q],z1:p[q+1]}
    for (let i = Math.floor(Math.min(line.x0,line.x1)/SQUARE); i <= Math.floor(Math.max(line.x0,line.x1)/SQUARE); i++)
      for (let j = Math.floor(Math.min(line.z0,line.z1)/SQUARE); j <= Math.floor(Math.max(line.z0,line.z1)/SQUARE); j++) {
        if (!squares.has(i+','+j)) squares.set(i+','+j,[])
        squares.get(i+','+j).push(line)
      }
  }
  return (x,z,hx,hz) => {
    for (let i = Math.floor(x/SQUARE)-1; i <= Math.floor(x/SQUARE)+1; i++)
      for (let j = Math.floor(z/SQUARE)-1; j <= Math.floor(z/SQUARE)+1; j++)
        for (const {x0,z0,x1,z1} of squares.get(i+','+j) ?? []) {
          const dx = x1-x0, dz = z1-z0, l2 = dx*dx+dz*dz || 1
          const t = Math.max(0,Math.min(1,((x-x0)*dx+(z-z0)*dz)/l2))
          if (Math.hypot(x0+dx*t-x,z0+dz*t-z) < 2.15+5*Math.abs(dx*hz-dz*hx)/Math.sqrt(l2)) return true
        }
    return false
  }
}

test('the kerbs take the same cars whichever way the passing lines are looked up', () => {
  const made = circuits(plan), plain = plainly(made.loops)
  let asked = 0, turned = 0
  const passing = (x,z,hx,hz) => {
    const hit = plain(x,z,hx,hz)
    asked++
    if (hit) turned++
    return hit
  }
  const want = kerbside(plan,made,{passing}), cars = kerbside(plan,made)
  assert.ok(cars.length > 50000 && turned > 1000 && asked > 5*cars.length,cars.length+' cars, '+turned+' of '+asked+' turned away')
  assert.equal(cars.length,want.length)
  for (let i = 0; i < cars.length; i++) {
    const a = cars[i], b = want[i]
    assert.equal(Object.keys(a).join(),'x,z,dx,dz,type,paint')
    assert.equal(Object.keys(b).join(),'x,z,dx,dz,type,paint')
    for (const k of Object.keys(a)) if (!Object.is(a[k],b[k])) assert.fail('car '+i+' '+k+': '+a[k]+', '+b[k])
  }
})

test('every line of the circuits is found where a car on it is in the way, and about it the lookup answers as a plain one', () => {
  const {loops} = circuits(plan), own = crossed(loops), plain = plainly(loops)
  let u = 7
  const r = () => (u = (u*1103515245+12345) & 0x7fffffff)/0x80000000
  let lines = 0, reached = 0, clear = 0
  for (const {points:p} of loops) for (let k = 0; k < p.length; k += 2, lines++) {
    const q = (k+2)%p.length, dx = p[q]-p[k], dz = p[q+1]-p[k+1], l = Math.hypot(dx,dz) || 1
    // On the line, a car heading along it is in the way.
    for (const t of [0,.5,1]) assert.ok(own(p[k]+dx*t,p[k+1]+dz*t,dx/l,dz/l),'line '+lines+' at '+t)
    // Up to 9 m to either side, heading any way: as the plain lookup says.
    for (let n = 0; n < 3; n++) {
      const t = r(), side = 18*r()-9, yaw = 2*Math.PI*r()
      const x = p[k]+dx*t-dz/l*side, z = p[k+1]+dz*t+dx/l*side, hx = Math.sin(yaw), hz = Math.cos(yaw)
      const hit = plain(x,z,hx,hz)
      if (own(x,z,hx,hz) !== hit) assert.fail('line '+lines+' at '+x+', '+z+' heading '+yaw)
      if (hit) reached++; else clear++
    }
  }
  assert.ok(lines > 100000 && reached > 50000 && clear > 50000,lines+' lines, '+reached+' reached, '+clear+' clear')
  // With no circuits, nothing passes.
  assert.equal(crossed([])(3,4,0,1),false)
})

test('the island traffic moves every car smoothly, never jumping or vanishing', () => {
  const {cars,positions} = traffic(plan)
  assert.ok(cars.length > 15000,String(cars.length))
  const n = cars.length, a = new Float32Array(4*n), b = new Float32Array(4*n)
  let worst = 0
  positions(a,500,null,null,null)
  // Through a signal cycle and the turn of the next.
  for (let f = 1; f <= 36*30; f += 3) {
    positions(b,500+f/30,null,null,null)
    for (let i = 0; i < n; i++) {
      const d = Math.hypot(b[4*i]-a[4*i],b[4*i+1]-a[4*i+1])
      assert.ok(Number.isFinite(d),'car '+i)
      worst = Math.max(worst,d/3)
    }
    a.set(b)
  }
  // The fleet's cruising pace is under 8 m/s: a quarter metre a frame.
  assert.ok(worst < .3,String(worst))
})

test('the island blocks walk round closed, with faces in order', () => {
  const map = blocks(plan)
  assert.ok(map.list.length > 2500)
  for (const g of [...map.list,walkway(100,-40,.6,.8,30,6)]) {
    const e = g.edges
    for (let i = 0; i < e.length; i++) {
      const a = e[i], b = e[(i+1)%e.length]
      // The end of a face is the start of the next.
      const ex = a.x+Math.cos(a.yaw)*a.length/2, ez = a.z-Math.sin(a.yaw)*a.length/2
      const sx = b.x-Math.cos(b.yaw)*b.length/2, sz = b.z+Math.sin(b.yaw)*b.length/2
      assert.ok(Math.hypot(ex-sx,ez-sz) < 1.5,JSON.stringify([g.S.k,i,ex,ez,sx,sz]))
    }
  }
  assert.ok(map.near(130,90,150).length > 3)
})

test('the blocks keep the faces their people walk, and none of the plan\'s streets and junctions',async () => {
  // A collection, asked for outright.
  setFlagsFromString('--expose-gc')
  const collect = runInNewContext('gc')
  let own = readPlan(JSON.parse(readFileSync(new URL('../data/island/plan.json',import.meta.url),'utf8')))
  const map = blocks(own), streets = new WeakRef(own.streets), junctions = new WeakRef(own.junctions)
  own = null
  // (What a weak reference is made of is held to the end of its turn.)
  await new Promise(resolve => setTimeout(resolve))
  collect()
  assert.ok(!streets.deref(),'the streets are held')
  assert.ok(!junctions.deref(),'the junctions are held')
  assert.ok(map.near(0,0,200).every(g => g.edges.length >= 3 && g.S === g.edges[0]))
})

test('a zone in the plan packs its streets with more cars, more cabs and a bigger crowd, and leaves the rest as they were', () => {
  const box = [650,-600,1150,-600,1150,-400,650,-400]
  const inside = (x,z) => x > 650 && x < 1150 && z > -600 && z < -400
  const spot = new Float64Array(4)
  // What a city's traffic comes to, kept small so only one is held at a time.
  const sum = t => {
    const all = {cars:t.cars.length,zone:0,cabs:0,kerb:0,outside:''}
    for (const p of t.paths) for (const {n,line} of p.groups) {
      p.at(spot,0,(p.stops[n][0]+p.stops[n+1][0])/2)
      if (inside(spot[0],spot[1])) for (const car of line) { all.zone++; if (car.type === 'taxi') all.cabs++ }
    }
    let h = 0
    for (const c of t.parked) if (inside(c.x,c.z)) all.kerb++; else h = (h*31+Math.round(c.x*100)+c.paint) | 0
    all.outside = h
    return all
  }
  // Against the plan without its own zones.
  const bare = {...plan,zones:[]}
  const city = sum(traffic(bare))
  const busy = {...plan,zones:[{name:'test',ring:box,cars:3,taxis:.7,parked:1.4,people:3}]}
  const packed = sum(traffic(busy))
  // The kerbs outside the zone keep every car.
  assert.equal(packed.outside,city.outside)
  assert.ok(packed.zone >= city.zone*1.6,city.zone+' -> '+packed.zone)
  assert.ok(packed.cabs/packed.zone > .55,'cabs '+packed.cabs+' of '+packed.zone)
  assert.ok(packed.kerb > city.kerb)
  const near = p => blocks(p).list.filter(g => inside(g.center[0],g.center[1])).map(g => g.edges[0].crowd)
  const was = near(bare), now = near(busy)
  assert.ok(was.length > 0 && now.every((c,k) => c >= Math.min(was[k]*3,180)-1),was+' -> '+now)
})

test('every lane in use fits its roadway at a travel lane each, the narrowest streets down to one', () => {
  let narrowed = 0
  for (const s of plan.streets) {
    if (s.cls === 3) continue
    const lanes = fitted(s), [right,left] = sides(s)
    assert.ok((lanes[0]+lanes[1])*LANE <= right+left+1e-9 || lanes[0]+lanes[1] === 0)
    if (lanes !== s.lanes) { narrowed++; assert.ok(lanes[0]+lanes[1] <= 1) }
  }
  assert.ok(narrowed > 0 && narrowed < 100,narrowed+' narrowed')
  for (const r of roads(plan)) assert.ok(r.n <= fitted(plan.streets[r.street])[0]+fitted(plan.streets[r.street])[1])
})
