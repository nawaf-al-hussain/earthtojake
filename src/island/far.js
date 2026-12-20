// The far tier: every building on the island as a painted block, in the
// palette and window ink of the old map's deep skyline (see farLook.js).
// Runs in the workers: plain arrays in, BufferGeometry out, nothing from
// the page.
import {BufferAttribute,BufferGeometry,DataUtils,Float16BufferAttribute,ShapeUtils,Vector2} from 'three'
import {TILE} from './format.js'
import {heightAt} from './scale.js'
import {suppressor} from './seams.js'
import {area,grain,simplify} from './polygon.js'
import {WALKUP,PREWAR,SETBACK,MODERN,SUPERTALL,LOFT,CIVIC,HOUSING,SMALL} from './classify.js'

export const STREET = -19.2
const FOOT = STREET-.35

// Window plates of the skyline atlas (src/world/manhattan/glass.js) and
// their bay sizes in metres, [across, up].
const STONE=0, REEDS=1, LOFT_=2, MIRROR=3, RIBBON=4, PLAZA=5, SLATS=6, WAREHOUSE=7, CHECK=8, VENT=9, TINT=11
const BAY = [[2.8,3.7],[2.72,4.1],[3.2,4],[2.14,3.88],[2.8,3.82],[3.3,4.17],[2.2,4],[3.6,4.25],[2.4,3.72],[2.3,2.6],[2.65,5.9],[3.9,3.71]]
export const ROOF = -4

// Per family: the plates it may wear, a body colour, and whether it is glass.
const LOOKS = {
  [WALKUP]:{plates:[STONE,CHECK,STONE],tint:[[.74,.36,.3],[.62,.42,.36],[.8,.56,.42]]},
  [PREWAR]:{plates:[LOFT_,STONE,CHECK],tint:[[.78,.62,.48],[.7,.44,.36],[.84,.74,.6]]},
  [SETBACK]:{plates:[SLATS,REEDS,STONE],tint:[[.86,.76,.6],[.76,.66,.56],[.9,.8,.66]]},
  [MODERN]:{plates:[RIBBON,PLAZA,MIRROR],tint:[[.42,.54,.78],[.5,.56,.66],[.36,.46,.7]],glass:true},
  [SUPERTALL]:{plates:[MIRROR,TINT],tint:[[.4,.52,.82],[.56,.62,.8]],glass:true},
  [LOFT]:{plates:[WAREHOUSE,LOFT_],tint:[[.76,.4,.32],[.68,.5,.4],[.62,.36,.3]]},
  [CIVIC]:{plates:[STONE,REEDS],tint:[[.86,.8,.7],[.8,.7,.6]]},
  [HOUSING]:{plates:[CHECK,STONE],tint:[[.66,.38,.32],[.6,.46,.4]]},
  [SMALL]:{plates:[VENT,STONE],tint:[[.6,.5,.46],[.5,.46,.5]]}
}

function hash(n) {
  n = Math.imul(n ^ (n >>> 16),0x45d9f3b)
  n = Math.imul(n ^ (n >>> 16),0x45d9f3b)
  return ((n ^ (n >>> 16)) >>> 0)/4294967296
}

// One building's look: [plate, light, seed, intensity] and its pigment.
export function farLook(id,family,height) {
  const look = LOOKS[family] ?? LOOKS[WALKUP]
  const a = hash(id), b = hash(id ^ 0x9e3779b9), c = hash(id ^ 0x85ebca6b)
  const plate = look.plates[Math.floor(a*look.plates.length)]
  const tint = look.tint[Math.floor(b*look.tint.length)]
  // Masonry keeps its brick, brownstone and limestone; glass its blue.
  const base = look.glass ? [.1,.13,.24] : [.15,.1,.17]
  const weight = look.glass ? [.2,.22,.24] : [.44,.36,.34]
  const pigment = base.map((v,k) => Math.min(1,Math.max(0,v+tint[k]*weight[k]+.1*(c-.51))))
  // Tall towers keep more rooms lit; low streets fewer.
  const light = Math.min(1,b*.85+Math.min(.15,height/1200))
  return {plate,design:[plate,light,c,1],pigment}
}

class Builder {
  constructor() { this.p = []; this.n = []; this.uv = []; this.bay = []; this.design = []; this.pig = []; this.cell = []; this.idx = [] }
  vertex(x,y,z,nx,ny,nz,u,v,bay,design,pig,cell) {
    this.p.push(x,y,z); this.n.push(nx*127,ny*127,nz*127); this.uv.push(u,v); this.bay.push(...bay)
    this.design.push(...design); this.pig.push(...pig); this.cell.push(cell)
    return this.p.length/3-1
  }
  geometry() {
    if (!this.idx.length) return null
    const g = new BufferGeometry(), n = this.p.length/3
    const half = (a,size) => {
      const out = new Float16BufferAttribute(a.length,size)
      for (let k = 0; k < a.length; k++) out.array[k] = DataUtils.toHalfFloat(a[k])
      return out
    }
    g.setAttribute('position',new BufferAttribute(new Float32Array(this.p),3))
    g.setAttribute('normal',new BufferAttribute(Int8Array.from(this.n,Math.round),3,true))
    g.setAttribute('uv',half(this.uv,2))
    g.setAttribute('bay',half(this.bay,2))
    g.setAttribute('design',half(this.design,4))
    g.setAttribute('pigment',new BufferAttribute(Uint8Array.from(this.pig,v => Math.round(v*255)),3,true))
    g.setAttribute('cell',half(this.cell,1))
    g.setIndex(new BufferAttribute(n < 65535 ? new Uint16Array(this.idx) : new Uint32Array(this.idx),1))
    g.computeBoundingSphere()
    return g
  }
}

// Where each wall of each building starts to be seen: a wall against a
// neighbour as tall is never seen and one against a lower neighbour only
// above its roof. Returns of(b): for a building, the height above the
// street each of its walls starts at (Infinity: no wall), or null where
// every wall stands free. Walls of buildings left out (skip) hide nothing.
//
// Every wall of the island is weighed against those near it, so the walls
// are kept in a few long tables and not as a list a square of ground and
// an array a building, which cost a worker many times these.
export function wallFeet(far,skip = null) {
  const CELL = 24, NEAR = 1.2, count = far.count
  // Every ring's points in one table: building b's are at[b] to at[b+1].
  const at = new Uint32Array(count+1), left = new Uint8Array(count)
  for (let b = 0; b < count; b++) {
    const r = far.ring(b)
    at[b+1] = at[b]+r.length/2
    if (skip?.(far.bin[b],r)) left[b] = 1
  }
  const walls = at[count], P = new Float64Array(2*walls), owner = new Uint32Array(walls), tall = new Float64Array(count)
  for (let b = 0; b < count; b++) {
    const r = far.ring(b)
    P.set(r,2*at[b])
    owner.fill(b,at[b],at[b+1])
    if (!left[b]) tall[b] = heightAt(far.height[b]/10,r[0],r[1],far.id[b])
  }
  // Wall g runs from point g to the one after it in its ring.
  const after = g => g+1 < at[owner[g]+1] ? g+1 : at[owner[g]]
  // The squares of ground the walls cross, and the walls in each square in
  // the order they come: by building, by wall.
  let i0 = Infinity, i1 = -Infinity, j0 = Infinity, j1 = -Infinity
  for (let g = 0; g < walls; g++) {
    if (left[owner[g]]) continue
    const i = Math.floor(P[2*g]/CELL), j = Math.floor(P[2*g+1]/CELL)
    i0 = Math.min(i0,i); i1 = Math.max(i1,i); j0 = Math.min(j0,j); j1 = Math.max(j1,j)
  }
  const rows = i1 >= i0 ? j1-j0+1 : 0, from = new Uint32Array((i1 >= i0 ? i1-i0+1 : 0)*rows+1)
  // fn(square) for each square under the wall from a to b.
  const squares = (ax,az,bx,bz,fn) => {
    const a0 = Math.floor(Math.min(ax,bx)/CELL), a1 = Math.floor(Math.max(ax,bx)/CELL)
    const b0 = Math.floor(Math.min(az,bz)/CELL), b1 = Math.floor(Math.max(az,bz)/CELL)
    for (let i = a0; i <= a1; i++) for (let j = b0; j <= b1; j++) fn((i-i0)*rows+j-j0)
  }
  const each = fn => {
    for (let g = 0; g < walls; g++) {
      if (left[owner[g]]) continue
      const q = after(g)
      squares(P[2*g],P[2*g+1],P[2*q],P[2*q+1],c => fn(c,g))
    }
  }
  each(c => { from[c+1]++ })
  for (let c = 1; c < from.length; c++) from[c] += from[c-1]
  const list = new Uint32Array(from[from.length-1]), fill = from.slice()
  each((c,g) => { list[fill[c]++] = g })

  const feet = new Float32Array(walls), any = new Uint8Array(count)
  // The stretches of a wall its neighbours stand against: from, to, height.
  const spans = []
  for (let b = 0; b < count; b++) {
    if (left[b]) continue
    const h = tall[b]
    for (let g = at[b]; g < at[b+1]; g++) {
      const q = after(g), ax = P[2*g], az = P[2*g+1], bx = P[2*q], bz = P[2*q+1]
      const len = Math.hypot(bx-ax,bz-az)
      if (len < .3) continue
      const ux = (bx-ax)/len, uz = (bz-az)/len
      let n = 0
      squares(ax,az,bx,bz,c => {
        for (let e = from[c]; e < from[c+1]; e++) {
          const w = list[e], o = owner[w]
          if (o === b) continue
          const v = after(w), px = P[2*w], pz = P[2*w+1], qx = P[2*v], qz = P[2*v+1]
          const l2 = Math.hypot(qx-px,qz-pz)
          // The neighbour's wall runs the other way along the same line.
          if (l2 < .3 || ((qx-px)*ux+(qz-pz)*uz)/l2 > -.97) continue
          if (Math.abs((px-ax)*uz-(pz-az)*ux) > NEAR || Math.abs((qx-ax)*uz-(qz-az)*ux) > NEAR) continue
          const a = (px-ax)*ux+(pz-az)*uz, c2 = (qx-ax)*ux+(qz-az)*uz
          const start = Math.max(0,Math.min(a,c2)), to = Math.min(len,Math.max(a,c2))
          if (!(to > start)) continue
          // Kept in order of where they start, the first found first among equals.
          let s = n++
          for (; s > 0 && spans[3*s-3] > start; s--) { spans[3*s] = spans[3*s-3]; spans[3*s+1] = spans[3*s-2]; spans[3*s+2] = spans[3*s-1] }
          spans[3*s] = start; spans[3*s+1] = to; spans[3*s+2] = tall[o]
        }
      })
      if (!n) continue
      let covered = 0, end = 0, low = Infinity
      for (let s = 0; s < n; s++) {
        const start = spans[3*s], to = spans[3*s+1]
        low = Math.min(low,spans[3*s+2])
        if (to <= end) continue
        covered += to-Math.max(start,end)
        end = to
      }
      if (covered < .92*len) continue
      any[b] = 1
      feet[g] = low >= h-1 ? Infinity : low
    }
  }
  return kept(feet,any,at)
}
// Made apart from the weighing, so its tables go when it is done.
const kept = (feet,any,at) => ({of:b => any[b] ? feet.subarray(at[b],at[b+1]) : null})

// feet: where each wall starts above the street (see wallFeet).
function block(walls,roofs,ring,top,look,cell,feet = null) {
  const n = ring.length/2, h = top-FOOT
  const [bw,bh] = BAY[look.plate] ?? BAY[0]
  const rows = Math.max(1,Math.round(h/bh))
  for (let k = 0; k < n; k++) {
    const ax = ring[2*k], az = ring[2*k+1], bx = ring[2*((k+1)%n)], bz = ring[2*((k+1)%n)+1]
    const len = Math.hypot(bx-ax,bz-az)
    if (len < .3) continue
    // Outward normal of a counter-clockwise ring (positive area).
    const nx = (bz-az)/len, nz = -(bx-ax)/len
    const bay = [Math.max(1,Math.round(len/bw)),rows]
    const design = h > 7 && len > 3 ? look.design : [-1,look.design[1],look.design[2],1]
    // A wall behind a neighbour starts at the neighbour's roof, its
    // window rows where they would be on the whole wall.
    const lift = feet ? feet[k] : 0
    if (lift === Infinity) continue
    const y0 = lift ? Math.min(top,STREET+lift) : FOOT, v0 = (y0-FOOT)/h
    const i = walls.vertex(ax,y0,az,nx,0,nz,1,v0,bay,design,look.pigment,cell)
    walls.vertex(bx,y0,bz,nx,0,nz,0,v0,bay,design,look.pigment,cell)
    walls.vertex(bx,top,bz,nx,0,nz,0,1,bay,design,look.pigment,cell)
    walls.vertex(ax,top,az,nx,0,nz,1,1,bay,design,look.pigment,cell)
    walls.idx.push(i,i+2,i+1,i,i+3,i+2)
  }
  const points = []
  for (let k = 0; k < n; k++) points.push(new Vector2(ring[2*k],ring[2*k+1]))
  const tris = ShapeUtils.triangulateShape(points,[])
  const base = roofs.p.length/3
  const roof = [ROOF,look.design[1],look.design[2],1]
  for (let k = 0; k < n; k++) roofs.vertex(ring[2*k],top,ring[2*k+1],0,1,0,0,0,[1,1],roof,look.pigment,cell)
  for (const [a,b,c] of tris) roofs.idx.push(base+a,base+c,base+b)
}

// A building as it is drawn from kilometres off: its own box, colour and
// height, without the bends of its outline (a footprint that does not fill
// its box keeps a simplified outline instead). A side of the box that runs
// along walls no eye can reach is left out.
function distant(walls,ring,top,look,cell,feet) {
  const a = grain(ring), c = Math.cos(a), s = Math.sin(a), n = ring.length/2
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity
  for (let k = 0; k < n; k++) {
    const u = ring[2*k]*c+ring[2*k+1]*s, v = -ring[2*k]*s+ring[2*k+1]*c
    if (u < u0) u0 = u
    if (u > u1) u1 = u
    if (v < v0) v0 = v
    if (v > v1) v1 = v
  }
  const box = (u1-u0)*(v1-v0)
  if (n < 4 || box < 1 || Math.abs(area(ring)) < .72*box) {
    const plain = Float32Array.from(simplify(ring,2.5))
    if (plain.length >= 6) return block(walls,walls,plain,top,look,cell,plain.length === ring.length ? feet : null)
    return block(walls,walls,ring,top,look,cell,feet)
  }
  const at = (u,v) => [u*c-v*s,u*s+v*c]
  // Counter-clockwise as the rings are, so the sides face out.
  const corners = [at(u0,v0),at(u1,v0),at(u1,v1),at(u0,v1)]
  const outline = corners.flat()
  if (area(outline) < 0) corners.reverse()
  const h = top-FOOT
  const [bw,bh] = BAY[look.plate] ?? BAY[0]
  const rows = Math.max(1,Math.round(h/bh))
  for (let k = 0; k < 4; k++) {
    const [ax,az] = corners[k], [bx,bz] = corners[(k+1)%4]
    const len = Math.hypot(bx-ax,bz-az)
    if (len < .3) continue
    const ux = (bx-ax)/len, uz = (bz-az)/len
    if (feet) {
      // The hidden walls that lie along this side.
      let hidden = 0
      for (let e = 0; e < n; e++) {
        if (feet[e] !== Infinity) continue
        const q = (e+1)%n, ex = ring[2*q]-ring[2*e], ez = ring[2*q+1]-ring[2*e+1], el = Math.hypot(ex,ez)
        if (el < .3 || (ex*ux+ez*uz)/el < .95) continue
        const mx = (ring[2*e]+ring[2*q])/2-ax, mz = (ring[2*e+1]+ring[2*q+1])/2-az
        if (Math.abs(mx*uz-mz*ux) < 1.5) hidden += el
      }
      if (hidden > .7*len) continue
    }
    const nx = uz, nz = -ux
    const bay = [Math.max(1,Math.round(len/bw)),rows]
    const design = h > 7 && len > 3 ? look.design : [-1,look.design[1],look.design[2],1]
    const i = walls.vertex(ax,FOOT,az,nx,0,nz,1,0,bay,design,look.pigment,cell)
    walls.vertex(bx,FOOT,bz,nx,0,nz,0,0,bay,design,look.pigment,cell)
    walls.vertex(bx,top,bz,nx,0,nz,0,1,bay,design,look.pigment,cell)
    walls.vertex(ax,top,az,nx,0,nz,1,1,bay,design,look.pigment,cell)
    walls.idx.push(i,i+2,i+1,i,i+3,i+2)
  }
  const roof = [ROOF,look.design[1],look.design[2],1]
  const base = walls.p.length/3
  for (const [x,z] of corners) walls.vertex(x,top,z,0,1,0,0,0,[1,1],roof,look.pigment,cell)
  walls.idx.push(base,base+2,base+1,base,base+3,base+2)
}

// Far outlines of the buildings whose tiles fall in [i0,i1) x [j0,j1), as
// one geometry: the walls and the roofs wear the same paint. feet: where
// each wall starts (wallFeet), worked out once for the whole island.
// simple: the lighter drawing for regions kilometres from the eye.
// The buildings are drawn tile by tile; spans lists, a tile, its cell in
// the grid and where its triangles start and end in the index, so that a
// tile's blocks can be left out while its near tile stands.
export function buildFarTier(far,grid,[i0,i1,j0,j1],feet = null,simple = false) {
  const walls = new Builder(), roofs = walls
  const skip = suppressor()
  const byCell = new Map()
  for (let b = 0; b < far.count; b++) {
    const cell = far.tile[b], i = grid.i0+cell%grid.cols, j = grid.j0+Math.floor(cell/grid.cols)
    if (i < i0 || i >= i1 || j < j0 || j >= j1) continue
    if (skip?.(far.bin[b],far.ring(b))) continue
    if (!byCell.has(cell)) byCell.set(cell,[])
    byCell.get(cell).push(b)
  }
  const spans = []
  for (const [cell,list] of byCell) {
    const from = walls.idx.length
    for (const b of list) {
      const ring = far.ring(b), height = heightAt(far.height[b]/10,ring[0],ring[1],far.id[b])
      const look = farLook(far.id[b],far.family[b],height)
      if (simple) distant(walls,ring,STREET+height,look,cell,feet?.of(b))
      else block(walls,roofs,ring,STREET+height,look,cell,feet?.of(b))
    }
    if (walls.idx.length > from) spans.push(cell,from,walls.idx.length)
  }
  return {blocks:walls.geometry(),spans:Int32Array.from(spans)}
}

// Land with no buildings in the data (across the rivers, past the drawn
// shores) filled with plain city blocks in the far tier's paint, so the
// city runs on to the horizon instead of stopping at a grey plain.
// rings: the land, [x,z,...] counter-clockwise; skip(x,z): true where the
// land already has its own buildings. Lots of `lot` metres (along, across)
// on a grid turned by `bearing`, split by streets of `street` metres;
// heights from `heights`, a few towers among them. Seeded: the same input
// always fills the same way.
export function fillTier(rings,options = {}) {
  const walls = new Builder(), roofs = new Builder()
  for (const l of fillLots(rings,options)) block(walls,roofs,l.ring,STREET+l.height,farLook(l.id,l.family,l.real),0)
  return {walls:walls.geometry(),decks:roofs.geometry()}
}

// The lots fillTier draws, as buildings: [{id, ring (counter-clockwise),
// height (as built), real (from the data's scale), family}].
export function fillLots(rings,{bearing = 0,lot = [96,40],street = 18,heights = [8,26],tall = .01,skip = null,seed = 1,step = 1} = {}) {
  const out = []
  const c = Math.cos(bearing), s = Math.sin(bearing)
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity
  for (const r of rings) for (let k = 0; k < r.length; k += 2) {
    const u = r[k]*c+r[k+1]*s, v = -r[k]*s+r[k+1]*c
    x0 = Math.min(x0,u); x1 = Math.max(x1,u); z0 = Math.min(z0,v); z1 = Math.max(z1,v)
  }
  // The land rasterised in the grid's frame (8 m cells, by scanline), so a
  // lot's corners are looked up rather than tested against every edge.
  const CELL = 8, cols = Math.ceil((x1-x0)/CELL)+1, rowsN = Math.ceil((z1-z0)/CELL)+1
  const land = new Uint8Array(cols*rowsN)
  const turned = rings.map(r => { const out = []; for (let k = 0; k < r.length; k += 2) out.push(r[k]*c+r[k+1]*s,-r[k]*s+r[k+1]*c); return out })
  for (let row = 0; row < rowsN; row++) {
    const v = z0+row*CELL, cross = []
    for (const r of turned) for (let k = 0, n = r.length; k < n; k += 2) {
      const ua = r[k], va = r[k+1], ub = r[(k+2)%n], vb = r[(k+3)%n]
      if ((va > v) !== (vb > v)) cross.push(ua+(v-va)*(ub-ua)/(vb-va))
    }
    cross.sort((p,q) => p-q)
    for (let k = 0; k+1 < cross.length; k += 2)
      for (let col = Math.max(0,Math.ceil((cross[k]-x0)/CELL)); col <= Math.min(cols-1,Math.floor((cross[k+1]-x0)/CELL)); col++) land[row*cols+col] = 1
  }
  // On land only if the four cells around the point are, so no lot pokes out.
  const at = (col,row) => col >= 0 && row >= 0 && col < cols && row < rowsN && land[row*cols+col] === 1
  const onLand = (u,v) => {
    const col = Math.floor((u-x0)/CELL), row = Math.floor((v-z0)/CELL)
    return at(col,row) && at(col+1,row) && at(col,row+1) && at(col+1,row+1)
  }
  const pitchU = lot[0]+street, pitchV = 2*lot[1]+street
  const families = [WALKUP,WALKUP,PREWAR,LOFT,HOUSING,WALKUP,LOFT]
  let id = Math.imul(seed,0x9e3779b1) >>> 0
  for (let u = x0; u < x1; u += pitchU*step) for (let v = z0; v < z1; v += pitchV) for (let half = 0; half < 2; half++) {
    id = (id+0x6d2b79f5) >>> 0
    // Lots vary: some stand back, some are narrower, a few are yards.
    const j1 = hash(id ^ 0x1b873593), j2 = hash(id ^ 0xcc9e2d51)
    if (j1 < .08) continue
    const a = u+street/2+j2*lot[0]*.25, b = v+street/2+half*lot[1]+(half ? 0 : j1*6)
    const w = (lot[0]*step-(step-1)*street)*(.7+.3*j1)-j2*lot[0]*.25, d = lot[1]-j1*6
    if (![[a,b],[a+w,b],[a+w,b+d],[a,b+d]].every(([p,q]) => onLand(p,q))) continue
    const corners = [[a,b],[a+w,b],[a+w,b+d],[a,b+d]].map(([p,q]) => [p*c-q*s,p*s+q*c])
    const mx = corners.reduce((t,p) => t+p[0],0)/4, mz = corners.reduce((t,p) => t+p[1],0)/4
    if (skip?.(mx,mz)) continue
    const r = hash(id), q = hash(id ^ 0x5bd1e995)
    const real = r < tall ? 50+70*q : heights[0]+(heights[1]-heights[0])*q*q
    const family = r < tall ? (q < .5 ? MODERN : SETBACK) : families[Math.floor(hash(id ^ 0x27d4eb2f)*families.length)]
    const ring = Float32Array.from(corners.flat())
    out.push({id,ring:area(ring) > 0 ? ring : Float32Array.from(corners.reverse().flat()),height:heightAt(real,ring[0],ring[1]),real,family})
  }
  return out
}

