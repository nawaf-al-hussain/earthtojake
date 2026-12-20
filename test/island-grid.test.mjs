import test from 'node:test'
import assert from 'node:assert/strict'
import {grid,CELL,PATCH} from '../src/island/perf/grid.js'
import {cell,hold,slot} from '../src/island/perf/cell.js'
import {geometry,prepare} from '../src/game/motion/geometry.js'

// The grid as it was kept in island/index.js: every collider joins on
// arrival, the far shores' boxes too.
function before(first = 1 << 26) {
  const cells = new Map()
  const cellKey = (i,j) => (i+32768)*65536+(j+32768)
  let id = first
  function admit(owner,c) {
    const raw = {x:c[0],y:c[1],z:c[2],w:c[3],h:c[4],d:c[5],yaw:c[6] || 0,r:c[7] || 0,slope:c[8] || 0,tag:c.tag ?? 'building',grip:c.grip ?? true,roof:true}
    const shape = prepare({},raw,id++,false)
    owner.shapes.push(shape)
    const i0 = Math.floor(shape.minX/CELL), i1 = Math.floor(shape.maxX/CELL)
    const j0 = Math.floor(shape.minZ/CELL), j1 = Math.floor(shape.maxZ/CELL)
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const key = cellKey(i,j)
      let bucket = cells.get(key)
      if (!bucket) cells.set(key,bucket = cell())
      hold(bucket,shape)
      owner.cells.push(key)
    }
  }
  function leave(tile) {
    const gone = new Set(tile.shapes)
    for (const key of new Set(tile.cells)) {
      const bucket = cells.get(key)
      if (!bucket) continue
      const kept = bucket.shapes.filter(s => !gone.has(s))
      if (!kept.length) { cells.delete(key); continue }
      bucket.shapes = []
      for (const shape of kept) hold(bucket,shape)
    }
  }
  const wait = (owner,shapes) => { for (let k = 0; k+6 < shapes.length; k += 7) admit(owner,shapes.subarray(k,k+7)) }
  const over = []
  function query(x0,z0,x1,z1,collect,y0 = -Infinity,y1 = Infinity) {
    const scan = bucket => {
      const {shapes,at} = bucket
      over.length = 0
      for (let k = 0, n = 0, end = shapes.length; n < end; n++, k += 6)
        if (at[k] <= x1 && at[k+1] >= x0 && at[k+2] <= z1 && at[k+3] >= z0 && at[k+4] <= y1 && at[k+5] >= y0) over.push(shapes[n])
      if (over.length) collect(over)
    }
    const i0 = Math.floor(x0/CELL), i1 = Math.floor(x1/CELL), j0 = Math.floor(z0/CELL), j1 = Math.floor(z1/CELL)
    if ((i1-i0+1)*(j1-j0+1) > cells.size) {
      for (const bucket of cells.values()) scan(bucket)
      return
    }
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const bucket = cells.get(cellKey(i,j))
      if (bucket) scan(bucket)
    }
  }
  return {cells,admit,leave,wait,query,waiting:0}
}

// A small deterministic random sequence.
function random(seed) {
  return () => (seed = (seed*1664525+1013904223)>>>0)/4294967296
}
const SIDE = CELL*PATCH
const owner = () => ({shapes:[],cells:[]})

// Blocks as a far shore brings them, 7 numbers each: most a building's
// size, a few long ones over several patches, some square to the grid and
// some turned, and some with an edge on the line between two patches.
function shore(count,rand,x0,z0,x1,z1) {
  const boxes = new Float32Array(7*count)
  for (let k = 0; k < count; k++) {
    const kind = rand()
    let x = x0+rand()*(x1-x0), z = z0+rand()*(z1-z0)
    let w = 8+rand()*100, d = 8+rand()*60, yaw = rand() < .4 ? 0 : (rand()-.5)*7
    if (kind < .04) w = 300+rand()*700
    else if (kind < .12) {
      // An edge, or the middle, on a line of the patches.
      const line = Math.round(x/SIDE)*SIDE
      yaw = 0
      x = kind < .08 ? line+w/2 : line
      if (kind < .06) z = Math.round(z/SIDE)*SIDE-d/2
    }
    boxes.set([x,rand()*40,z,w,6+rand()*120,d,yaw],7*k)
  }
  return boxes
}
// A tile's colliders, as the island gives them: 7 to 9 numbers, some
// round, some sloped, some with a tag and grip of their own.
function tileOf(rand,x,z,size,count) {
  const list = []
  for (let k = 0; k < count; k++) {
    const c = [x+rand()*size,rand()*30,z+rand()*size,2+rand()*50,3+rand()*90,2+rand()*50,rand() < .5 ? 0 : rand()*6.3]
    const kind = rand()
    if (kind < .15) c.push(1+rand()*12)
    else if (kind < .25) c.push(0,(rand()-.5)*.6)
    else if (kind < .4) { c.tag = 'prop'; c.grip = false }
    list.push(kind > .8 ? Float32Array.from(c) : c)
  }
  return list
}
// What a box is handed by a grid: the shapes of each square it is called
// with, in order.
function ask(g,box) {
  const calls = []
  g.query(box[0],box[1],box[2],box[3],over => calls.push(over.slice()),box[4],box[5])
  return calls
}
const idsOf = calls => calls.map(call => call.map(s => s.id))
// Two lists of numbers, the same from end to end. A long list is not left
// to assert to compare: where two differ it writes out how they differ,
// and for lists of thousands that takes all the memory there is.
function alike(got,want,what) {
  if (got.length !== want.length) assert.fail(`${what}: ${got.length} where ${want.length} are due`)
  for (let n = 0; n < want.length; n++)
    if (!Object.is(got[n],want[n])) assert.fail(`${what}: at ${n} of ${want.length}, ${got[n]} where ${want[n]} is due`)
}
const idOf = s => s.id, rising = (m,n) => m-n

// Both grids side by side, fed the same things, and every answer compared.
function pair(first) {
  const a = before(first), b = grid(first)
  const owners = new Map(), seen = new Map(), checked = new Set()
  const both = name => {
    if (!owners.has(name)) owners.set(name,[owner(),owner()])
    return owners.get(name)
  }
  let asked = 0, handed = 0
  return {a,b,both,
    admit(name,list) { const [p,q] = both(name); for (const c of list) { a.admit(p,c); b.admit(q,c) } },
    leave(name) { const [p,q] = both(name); a.leave(p); b.leave(q); owners.delete(name) },
    wait(name,boxes) { const [p,q] = both(name); a.wait(p,boxes); b.wait(q,boxes) },
    // The far patches go back to waiting in the one, and join again as
    // new shapes: the same ids and numbers, other objects.
    evict(x,z,far) { const n = b.evict(x,z,far); if (n) seen.clear(); return n },
    ask(box) {
      const want = ask(a,box), got = ask(b,box)
      assert.equal(got.length,want.length,`The box ${box} is handed shapes for as many squares`)
      want.forEach((call,n) => alike(got[n].map(idOf),call.map(idOf),`The shapes the box ${box} is handed, square ${n}`))
      asked++
      want.forEach((call,n) => call.forEach((s,k) => {
        const t = got[n][k]
        handed++
        // A shape is one object for as long as it is in the grid.
        if (seen.has(t.id)) assert.equal(t,seen.get(t.id))
        else seen.set(t.id,t)
        if (checked.has(t.id)) return
        checked.add(t.id)
        assert.deepEqual(t,s)
      }))
      return want
    },
    count: () => ({asked,handed}),
    // The whole of both grids: the same squares in the same order, each
    // with the same shapes and the same bounds.
    same() {
      assert.equal(b.waiting,0)
      alike([...b.cells.keys()],[...a.cells.keys()],'The squares, in the order they are walked')
      for (const [key,p] of a.cells) {
        const q = b.cells.get(key), n = p.shapes.length
        alike(q.shapes.map(idOf),p.shapes.map(idOf),'The shapes of the square '+key)
        alike(q.at.subarray(0,6*n),p.at.subarray(0,6*n),'Their bounds in the square '+key)
      }
      for (const [p,q] of owners.values()) {
        alike(q.shapes.map(idOf).sort(rising),p.shapes.map(idOf),"An owner's shapes")
        alike(q.cells.slice().sort(rising),p.cells.slice().sort(rising),"An owner's squares")
      }
    }}
}
// Boxes to ask about: small ones as a body's, ones on the lines between
// squares and between patches, ones over several patches, tall and flat
// ones by height, and ones that are no box at all.
function boxes(rand,count,x0,z0,x1,z1) {
  const list = []
  for (let n = 0; n < count; n++) {
    const kind = rand()
    let x = x0+rand()*(x1-x0), z = z0+rand()*(z1-z0), w = rand()*40, d = rand()*40
    if (kind < .15) { x = Math.round(x/SIDE)*SIDE; z = Math.round(z/SIDE)*SIDE; if (kind < .05) w = d = 0; else if (kind < .1) { x -= w; z -= d } }
    else if (kind < .25) { x = Math.round(x/CELL)*CELL-(kind < .2 ? 0 : 1e-9); w = kind < .22 ? CELL : rand()*4 }
    else if (kind < .35) { w = SIDE*(.3+rand()*1.7); d = SIDE*(.3+rand()*1.7) }
    else if (kind < .37) { w = 600+rand()*800; d = 40+rand()*160 }
    const box = [x,z,x+w,z+d]
    if (rand() < .5) { const y = rand()*150-20; box.push(y,y+rand()*60) }
    list.push(box)
  }
  return list
}
// Boxes that are none: these are handed nothing, or what the walk of a few
// squares gives, and bring nothing in.
const odd = [[NaN,0,10,10],[0,0,10,NaN],[50,50,-50,-50],[5000,0,-5000,10]]
// Boxes over everything.
const whole = [[-Infinity,-Infinity,Infinity,Infinity],[-Infinity,0,Infinity,10],[0,0,Infinity,10],[-1e7,-1e7,1e7,1e7],[-1e7,-1e7,1e7,1e7,10,20]]

test('a shape that comes late takes its place in a square, bounds and all',() => {
  const rand = random(5)
  for (const count of [1,2,3,5,8,9,17,64,200]) {
    const shapes = Array.from({length:count},(_,k) => prepare({},{x:rand()*60,y:rand()*40,z:rand()*60,w:2+rand()*30,h:3+rand()*80,d:2+rand()*30,
      yaw:k%2 ? rand()*6 : 0,r:0,slope:0,tag:'building',grip:true,roof:true},10+k,false))
    const want = cell()
    for (const s of shapes) hold(want,s)
    // In any order they come, the square is the one they make in theirs.
    const order = shapes.map((s,k) => [rand(),k]).sort((m,n) => m[0]-n[0]).map(e => shapes[e[1]]), got = cell()
    for (const s of order) slot(got,s)
    assert.equal(got.shapes.length,count)
    for (let n = 0; n < count; n++) assert.equal(got.shapes[n],shapes[n])
    alike(got.at.subarray(0,6*count),want.at.subarray(0,6*count),'The bounds of '+count)
  }
})

test('the shapes of a square are in the order of their ids, as tiles come and go',() => {
  const rand = random(3), a = before(), live = []
  a.wait(owner(),shore(400,rand,-600,-600,600,600))
  for (let round = 0; round < 60; round++) {
    const o = owner()
    for (const c of tileOf(rand,-700+rand()*1200,-700+rand()*1200,240,30)) a.admit(o,c)
    live.push(o)
    if (round%3 === 2) a.leave(live.splice(Math.floor(rand()*live.length),1)[0])
    if (round === 30) a.wait(owner(),shore(200,rand,-300,-300,900,300))
  }
  let squares = 0
  for (const bucket of a.cells.values()) {
    squares++
    for (let n = 1; n < bucket.shapes.length; n++) assert(bucket.shapes[n-1].id < bucket.shapes[n].id)
  }
  assert(squares > 1000)
})

test('boxes that wait are not in the grid until a box asked about touches their patch',() => {
  const rand = random(11), g = grid(), fixed = owner(), tile = owner()
  for (const c of tileOf(rand,0,0,240,40)) g.admit(tile,c)
  const squares = g.cells.size, last = tile.shapes.at(-1).id
  const far = shore(3000,rand,2000,-2000,6000,2000)
  g.wait(fixed,far)
  assert.equal(g.cells.size,squares,'No square is made')
  assert.equal(fixed.shapes.length,0,'No shape is made')
  assert.equal(g.waiting,3000)
  // A collider after them has the id after theirs.
  g.admit(tile,[10,0,10,4,4,4,0])
  assert.equal(tile.shapes.at(-1).id,last+3000+1)
  // Asking where they are not brings none in.
  for (let n = 0; n < 200; n++) { const x = rand()*200, z = rand()*200; g.query(x,z,x+rand()*40,z+rand()*40,() => {}) }
  assert.equal(g.waiting,3000)
  // Asking about one spot brings in that patch's, and only its.
  const got = ask(g,[3000,0,3001,1])
  assert(fixed.shapes.length > 0 && fixed.shapes.length < 60,`${fixed.shapes.length} boxes for one patch`)
  assert.equal(g.waiting,3000-fixed.shapes.length)
  for (const s of fixed.shapes) {
    const k = s.id-last-1
    assert(k >= 0 && k < 3000)
    assert.deepEqual([s.x,s.y,s.z,s.w,s.h,s.d,s.yaw],[...far.subarray(7*k,7*k+7)],'Box k has the id it would have had')
    const I0 = Math.floor(Math.floor(s.minX/CELL)/PATCH), I1 = Math.floor(Math.floor(s.maxX/CELL)/PATCH)
    const J0 = Math.floor(Math.floor(s.minZ/CELL)/PATCH), J1 = Math.floor(Math.floor(s.maxZ/CELL)/PATCH)
    const I = Math.floor(3000/SIDE), J = 0
    assert(I0 <= I && I <= I1 && J0 <= J && J <= J1,'It touches the patch asked about')
  }
  assert(got.flat().every(s => fixed.shapes.includes(s)))
  // The array given is not the one kept.
  far.fill(0)
  ask(g,[4000,500,4001,501])
  assert(fixed.shapes.every(s => s.w > 0))
})

test('a box over the line between two patches joins once, whole',() => {
  const g = grid(96), fixed = owner()
  // A grid of a few squares, far from the boxes.
  for (const x of [-880,-784,-688,-592]) g.admit(owner(),[x,0,-880,4,4,4,0])
  // 300 m long across x = 256, and one well inside each patch.
  g.wait(fixed,Float32Array.from([256,10,40,300,20,10,0, 112,10,112,10,20,10,0, 432,10,112,10,20,10,0]))
  assert.deepEqual(idsOf(ask(g,[110,110,114,114])),[[101]])
  assert.deepEqual(fixed.shapes.map(s => s.id),[100,101],'The long one came in with its first patch')
  const long = fixed.shapes[0]
  assert.equal(fixed.cells.length,10+1)
  assert.equal(g.cells.size,4+10+1)
  // All of it is in the grid, also the squares of the patch not asked about.
  for (let i = 3; i <= 12; i++) assert.equal(g.cells.get((i+32768)*65536+(1+32768)).shapes[0],long)
  assert.equal(g.waiting,1)
  assert.deepEqual(idsOf(ask(g,[400,30,434,114])),[[100],[102]])
  assert.deepEqual(fixed.shapes.map(s => s.id),[100,101,102],'And not again with its second')
  assert.equal(g.waiting,0)
  for (const bucket of g.cells.values()) assert.equal(new Set(bucket.shapes).size,bucket.shapes.length)
})

test('a square made late where two lots of waiting boxes reach is walked in the first lot\'s place',() => {
  const p = pair(100)
  // A grid of a few squares, far from the boxes.
  p.admit('ground',[-880,-784,-688,-592].map(x => [x,0,-880,4,4,4,0]))
  // A first lot waits over the square at 16,16. A tile then makes another
  // square and that one, in that order; a second lot reaches both.
  p.wait('shore',Float32Array.from([16,10,16,10,20,10,0, 1040,10,16,10,20,10,0]))
  p.admit('tile',[[80,0,16,4,4,4,0],[18,0,18,4,4,4,0]])
  p.wait('shore',Float32Array.from([14,10,14,10,20,10,0, 80,10,16,10,20,10,0, 2064,10,16,10,20,10,0]))
  assert.equal(p.b.waiting,5)
  // With all joined on arrival the first lot made the square at 16,16,
  // before the tile made the other.
  for (const box of whole) p.ask(box)
  p.same()
  // And with the tile gone before anything is asked.
  const q = pair(100)
  q.admit('ground',[-880,-784,-688,-592].map(x => [x,0,-880,4,4,4,0]))
  q.wait('shore',Float32Array.from([16,10,16,10,20,10,0, 1040,10,16,10,20,10,0]))
  q.admit('tile',[[80,0,16,4,4,4,0],[18,0,18,4,4,4,0]])
  q.wait('shore',Float32Array.from([14,10,14,10,20,10,0, 80,10,16,10,20,10,0, 2064,10,16,10,20,10,0]))
  q.leave('tile')
  q.admit('tile',[[144,0,16,4,4,4,0],[80,0,16,4,4,4,0],[18,0,18,4,4,4,0]])
  for (const box of whole) q.ask(box)
  q.same()
})

test('a waiting box that is nowhere reaches no square, and the others join as ever',() => {
  const p = pair(100)
  p.admit('ground',[-880,-784,-688,-592].map(x => [x,0,-880,4,4,4,0]))
  p.wait('shore',Float32Array.from([16,10,16,10,20,10,0, NaN,10,16,10,20,10,0, 80,10,NaN,10,20,10,0, 300,10,16,NaN,20,10,0, 1040,10,16,10,20,10,0]))
  assert.equal(p.b.waiting,5)
  // The grounds took the ids 100 to 103.
  assert.deepEqual(idsOf(p.ask([10,10,20,20])),[[104]])
  assert.deepEqual(idsOf(p.ask([70,10,90,20])),[])
  // Those three wait for good, or until everything joins: no box finds them.
  p.ask([1030,10,1050,20])
  assert.equal(p.b.waiting,3)
  for (const box of whole) p.ask(box)
  p.same()
})

test('a waiting box that is nowhere, coming after the others, takes no other box\'s place',() => {
  const p = pair(100)
  p.admit('ground',[-880,-784,-688,-592].map(x => [x,0,-880,4,4,4,0]))
  p.wait('shore',Float32Array.from([16,10,16,10,20,10,0, 1040,10,16,10,20,10,0, NaN,10,16,10,20,10,0, 80,10,NaN,10,20,10,0]))
  assert.equal(p.b.waiting,4)
  assert.deepEqual(idsOf(p.ask([10,10,20,20])),[[104]])
  assert.deepEqual(idsOf(p.ask([1030,10,1050,20])),[[105]])
  assert.equal(p.b.waiting,2)
  for (const box of whole) p.ask(box)
  p.same()
})

// A city in little: grounds that stay, tiles that come and go over and
// beside two shores, the shores arriving part way, and boxes asked
// throughout.
function play(seed,{lots = 2,tiles = 40,each = 250} = {}) {
  const rand = random(seed), p = pair(1 << 26)
  const X0 = -1500, Z0 = -1200, X1 = 3500, Z1 = 1800
  const round = n => { for (const box of boxes(rand,n,X0-300,Z0-300,X1+300,Z1+300)) p.ask(box) }
  p.admit('grounds',tileOf(rand,-600,-600,2600,60))
  // A long deck from the island out over a shore, there before the shore is.
  p.admit('grounds',[[1400,30,100,1800,4,20,.2],[900,30,-700,1500,4,20,-.5]])
  const live = []
  let made = 0
  const tile = () => {
    const name = 'tile '+made++
    // Over the island, the water and the near edge of the shores.
    p.admit(name,tileOf(rand,-700+Math.floor(rand()*10)*240,-700+Math.floor(rand()*6)*240,240,40))
    live.push(name)
  }
  for (let n = 0; n < 6; n++) tile()
  round(each)
  // The shores go on past where any box is asked about.
  p.wait('grounds',shore(2500,rand,900,Z0,X1+1200,Z1))
  for (let n = 0; n < tiles; n++) {
    tile()
    if (n%3 === 1) p.leave(live.splice(Math.floor(rand()*live.length),1)[0])
    if (lots > 1 && n === (tiles >> 1)) p.wait('grounds',shore(1500,rand,X0,400,X1,Z1+900))
    round(each)
  }
  return {p,rand,round,tile,live,X0,Z0,X1,Z1}
}

test('with boxes waiting, a box asked about is handed what it was when all joined on arrival',() => {
  let asked = 0, handed = 0, left = 0
  for (const seed of [1,2,3,4,5,6]) {
    const {p} = play(seed)
    const n = p.count()
    asked += n.asked
    handed += n.handed
    left += p.b.waiting
    assert(p.b.cells.size <= p.a.cells.size)
  }
  assert(asked > 60000 && handed > 500000,`${asked} boxes, ${handed} shapes`)
  assert(left > 0,'Some of the shores still waits at the end')
})

test('a box larger than the grid is handed every square in the order it was made',() => {
  for (const seed of [7,8,9]) {
    const {p,rand,round,tile,live} = play(seed,{each:60})
    assert(p.b.waiting > 0)
    assert(p.b.cells.size < p.a.cells.size)
    for (const box of odd) p.ask(box)
    assert(p.b.waiting > 0)
    for (const box of whole) {
      p.ask(box)
      p.same()
    }
    // From here the two are one grid: tiles, boxes and another shore.
    for (let n = 0; n < 8; n++) { tile(); if (n%2) p.leave(live.shift()); round(40) }
    p.same()
    p.wait('grounds',shore(800,rand,-1500,-1200,600,-400))
    round(200)
    for (let n = 0; n < 4; n++) { tile(); p.leave(live.shift()) }
    p.ask(whole[0])
    p.same()
  }
})

test('a box over more squares than the grid has yet brings everything in, and no smaller one does',() => {
  const {p} = play(21,{each:20})
  const less = p.b.cells.size, all = p.a.cells.size
  assert(p.b.waiting > 0 && less < all)
  // As many squares as the grid has: only the patches under it.
  const side = Math.floor(Math.sqrt(less))
  p.ask([-704,-704,-704+side*CELL-1,-704+side*CELL-1])
  assert(p.b.waiting > 0)
  // More than it has, fewer than it would have: everything, then square by square.
  const more = Math.ceil(Math.sqrt(p.b.cells.size+1))
  assert(more*more <= all)
  p.ask([-704,-704,-704+more*CELL-1,-704+more*CELL-1])
  p.same()
})

test('the patches opened one by one leave the grid as it was with all joined on arrival',() => {
  const {p,X0,Z0,X1,Z1} = play(31,{each:10})
  for (let x = X0-900; x < X1+2400; x += SIDE) for (let z = Z0-900; z < Z1+1800; z += SIDE) p.ask([x,z,x+SIDE-1,z+SIDE-1])
  p.same()
  p.ask(whole[0])
})

test('the movement code is answered the same with boxes waiting',() => {
  const rand = random(41), {p,X0,Z0,X1,Z1} = play(41,{tiles:12,each:5})
  const one = geometry({shapes:[],streamed:{query:p.a.query}},{x:0,y:0,z:0})
  const two = geometry({shapes:[],streamed:{query:p.b.query}},{x:0,y:0,z:0})
  let hits = 0, found = 0
  for (let n = 0; n < 6000; n++) {
    const a = {x:X0+rand()*(X1-X0),y:rand()*120,z:Z0+rand()*(Z1-Z0)}, far = rand() < .1 ? 600 : 60
    const b = {x:a.x+(rand()-.5)*far,y:a.y+(rand()-.5)*60,z:a.z+(rand()-.5)*far}
    const want = one.cast(a,b,.2), got = two.cast(a,b,.2)
    assert.equal(got,want)
    if (want < Math.hypot(b.x-a.x,b.y-a.y,b.z-a.z)) hits++
    assert.equal(two.occluded(a,b),one.occluded(a,b))
    const r = 1+rand()*20
    const near = one.query(a.x-r,a.z-r,a.x+r,a.z+r,[],a.y-r,a.y+r).map(s => s.id)
    alike(two.query(a.x-r,a.z-r,a.x+r,a.z+r,[],a.y-r,a.y+r).map(idOf),near,'The solids round a point')
    found += near.length
  }
  assert(hits > 500 && found > 3000,`${hits} rays stopped, ${found} solids found`)
  assert(p.b.waiting > 0)
})

test('patches the player has left go back to waiting, and a box asked about is handed the same as ever',() => {
  let gone = 0, again = 0
  for (const seed of [51,52,53]) {
    const rand = random(seed), {p,round,tile,live,X0,Z0,X1,Z1} = play(seed,{each:40})
    // A walk over the shores and back, the far patches let go as it goes,
    // with boxes asked round the walker, a few anywhere, and tiles coming
    // and going.
    let x = X0, z = Z0
    for (let step = 0; step < 120; step++) {
      x = Math.min(X1+1200,Math.max(X0,x+(rand()-.3)*400)); z = Math.min(Z1,Math.max(Z0,z+(rand()-.5)*400))
      const left = p.b.waiting
      gone += p.evict(x,z,rand() < .5 ? 600 : 1100)
      for (const box of boxes(rand,30,x-300,z-300,x+300,z+300)) p.ask(box)
      if (step%10 === 3) round(15)
      if (step%15 === 7) { tile(); p.leave(live.shift()) }
      if (p.b.waiting < left) again++
    }
    for (const box of odd) p.ask(box)
    for (const box of whole) p.ask(box)
    p.same()
    assert.equal(p.b.evict(x,z,10),0,'nothing waits once everything has joined')
  }
  assert(gone > 2000 && again > 30,`${gone} boxes let go, ${again} walks brought some back`)
})

test('a box that also lies in an open patch stays, and a patch let go joins again whole',() => {
  const g = grid(96), fixed = owner()
  for (const x of [-880,-784,-688,-592]) g.admit(owner(),[x,0,-880,4,4,4,0])
  // 300 m long across x = 256, one well inside each patch, and one far off
  // that no box asks about.
  g.wait(fixed,Float32Array.from([256,10,40,300,20,10,0, 112,10,112,10,20,10,0, 432,10,112,10,20,10,0, 3000,10,112,10,20,10,0]))
  const squares = g.cells.size
  ask(g,[110,110,114,114])
  ask(g,[430,110,434,114])
  assert.equal(g.waiting,1)
  // Standing in the first patch: the second's own box goes, the long one stays.
  assert.equal(g.evict(112,112,100),1)
  assert.deepEqual(fixed.shapes.map(s => s.id),[100,101])
  assert.equal(g.waiting,2)
  assert.equal(g.cells.get((13+32768)*65536+(3+32768)),undefined,'its square goes with it')
  // Far from both: all of it.
  assert.equal(g.evict(-5000,0,200),2)
  assert.equal(fixed.shapes.length,0)
  assert.equal(g.cells.size,squares,'only the grounds\' squares are left')
  assert.equal(fixed.cells.length,10+1+1,'an owner is told a square once')
  assert.deepEqual(idsOf(ask(g,[430,110,434,114])),[[102]])
  assert.deepEqual(fixed.shapes.map(s => s.id),[100,102],'with the long one, which lies there too')
  assert.equal(fixed.cells.length,10+1+1)
})
