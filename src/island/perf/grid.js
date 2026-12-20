// The grid the island's colliders are found by: squares 32 m across, each
// with the shapes that reach into it (perf/cell.js) in the order of their
// ids, which is the order the shapes were given.
//
// Most colliders join at once (admit) and leave with their owner (leave).
// The far shores' do not: there are tens of thousands of blocks that the
// player is nowhere near, and in the grid each is a prepared shape in three
// or four squares, tens of megabytes in all for good. Those wait (wait) as
// the numbers they came as, filed by patches of the grid, and a patch's
// boxes join the first time a box asked about touches it, and go back to
// waiting once the player is far from it (evict). Whoever asks is handed
// the shapes it would have been handed had they all joined on arrival: the
// same ids, in the same squares, in the same order.
import {prepare} from '../../game/motion/geometry.js'
import {cell,hold,slot} from './cell.js'

// Metres along a square.
export const CELL = 32
// Squares along a patch, the unit waiting boxes join by. Smaller, less of
// a shore joins for one box asked about; larger, fewer patches to look up.
export const PATCH = 8

const keyOf = (i,j) => (i+32768)*65536+(j+32768)

// first: the id of the first shape.
export function grid(first = 1 << 26) {
  const cells = new Map(), over = []
  let unused = first
  // The squares are walked in the order they were made by a box too large
  // to go square by square (query). A square made late for a box that
  // waited would be out of its place in that walk, so each square has the
  // count at which it was made (born), each lot of waiting boxes the count
  // at which it came (stamp), and was has the squares a lot reached that
  // were there before it: with those the walk is put back in order (settle).
  let made = 0
  const waiting = [], lots = [], was = new Map()

  // The squares a shape reaches, each made if it is not there yet. keep:
  // whether the owner is told them (not again for a box that joins again).
  function place(owner,shape,put,keep = true) {
    const i0 = Math.floor(shape.minX/CELL), i1 = Math.floor(shape.maxX/CELL)
    const j0 = Math.floor(shape.minZ/CELL), j1 = Math.floor(shape.maxZ/CELL)
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const key = keyOf(i,j)
      let bucket = cells.get(key)
      if (!bucket) cells.set(key,bucket = cell(made++))
      put(bucket,shape)
      if (keep) owner.cells.push(key)
    }
  }
  // A collider joins: x,y,z,w,h,d,yaw,r,slope (a building's, unless it
  // names its own tag and grip). Its owner keeps the shape and its squares.
  function admit(owner,c) {
    const raw = {x:c[0],y:c[1],z:c[2],w:c[3],h:c[4],d:c[5],yaw:c[6] || 0,r:c[7] || 0,slope:c[8] || 0,tag:c.tag ?? 'building',grip:c.grip ?? true,roof:true}
    const shape = prepare({},raw,unused++,false)
    owner.shapes.push(shape)
    place(owner,shape,hold)
  }
  // An owner's colliders leave, and a square left empty with them.
  function leave(owner) {
    const gone = new Set(owner.shapes)
    for (const key of new Set(owner.cells)) {
      const bucket = cells.get(key)
      if (!bucket) continue
      const kept = bucket.shapes.filter(s => !gone.has(s))
      if (!kept.length) { cells.delete(key); continue }
      bucket.shapes = []
      for (const shape of kept) hold(bucket,shape)
    }
  }

  // One waiting box as prepare reads it: a building's, as admit makes it.
  const one = {x:0,y:0,z:0,w:0,h:0,d:0,yaw:0,r:0,slope:0,tag:'building',grip:true,roof:true}
  function read(boxes,k) {
    const o = 7*k
    one.x = boxes[o]; one.y = boxes[o+1]; one.z = boxes[o+2]
    one.w = boxes[o+3]; one.h = boxes[o+4]; one.d = boxes[o+5]
    one.yaw = boxes[o+6] || 0
    return one
  }
  // The squares a waiting box will reach, by the sums that prepare it: one
  // record is written over for every box, so none is kept.
  const probe = {}, span = [0,0,0,0]
  function reach(boxes,k) {
    prepare(probe,read(boxes,k),0,false)
    span[0] = Math.floor(probe.minX/CELL); span[1] = Math.floor(probe.maxX/CELL)
    span[2] = Math.floor(probe.minZ/CELL); span[3] = Math.floor(probe.maxZ/CELL)
    return span
  }
  const lotOf = id => {
    for (const lot of lots) if (id >= lot.base && id < lot.base+lot.count) return lot
  }
  // Whether a box of a lot that came before reaches this square, in the
  // grid by now or still waiting.
  function reached(bucket,i,j) {
    for (const s of bucket.shapes) if (lotOf(s.id)) return true
    const key = keyOf(Math.floor(i/PATCH),Math.floor(j/PATCH))
    for (const lot of waiting) {
      const p = lot.patches.get(key)
      if (p === undefined) continue
      for (let e = lot.from[p]; e < lot.from[p+1]; e++) {
        const k = lot.list[e]
        if (lot.inside[k]) continue
        const [i0,i1,j0,j1] = reach(lot.boxes,k)
        if (i >= i0 && i <= i1 && j >= j0 && j <= j1) return true
      }
    }
    return false
  }
  // Boxes (7 numbers each: x y z w h d yaw) that are solid for good, as
  // their owner's, but join the grid only when asked about. Their ids are
  // theirs from now: box k has the id it would have had joining at once.
  // The numbers are copied, so the array given is not kept.
  function wait(owner,boxes) {
    const count = Math.floor(boxes.length/7)
    if (!count) return
    // patches: those still waiting to be opened; all: every patch, opened
    // or not; been: the boxes that have joined at some time.
    const lot = {owner,base:unused,count,stamp:made++,boxes:boxes.slice(0,7*count),inside:new Uint8Array(count),been:new Uint8Array(count),left:count,
      patches:new Map(),all:null,from:null,list:null}
    unused += count
    // The patches each box touches: counted, then written side by side, a
    // patch's boxes in the order of their ids. Its squares are kept as
    // numbers of any kind: a box with no place (not a number) is in no
    // patch either time, where as an integer it would be in the first.
    const spans = new Float64Array(4*count), sizes = []
    const later = lots.length > 0
    for (let k = 0; k < count; k++) {
      const [i0,i1,j0,j1] = reach(lot.boxes,k)
      spans.set(span,4*k)
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
        const key = keyOf(i,j)
        if (was.has(key)) continue
        const bucket = cells.get(key)
        if (bucket && !(later && reached(bucket,i,j))) was.set(key,bucket.born)
      }
      const I1 = Math.floor(i1/PATCH), J1 = Math.floor(j1/PATCH)
      for (let I = Math.floor(i0/PATCH); I <= I1; I++) for (let J = Math.floor(j0/PATCH); J <= J1; J++) {
        const key = keyOf(I,J)
        let p = lot.patches.get(key)
        if (p === undefined) { lot.patches.set(key,p = sizes.length); sizes.push(0) }
        sizes[p]++
      }
    }
    const from = lot.from = new Int32Array(sizes.length+1)
    for (let p = 0; p < sizes.length; p++) from[p+1] = from[p]+sizes[p]
    const list = lot.list = new Int32Array(from[sizes.length]), at = from.slice()
    for (let k = 0; k < count; k++) {
      const I1 = Math.floor(spans[4*k+1]/PATCH), J1 = Math.floor(spans[4*k+3]/PATCH)
      for (let I = Math.floor(spans[4*k]/PATCH); I <= I1; I++) for (let J = Math.floor(spans[4*k+2]/PATCH); J <= J1; J++)
        list[at[lot.patches.get(keyOf(I,J))]++] = k
    }
    lot.all = new Map(lot.patches)
    lots.push(lot)
    waiting.push(lot)
  }
  // A waiting box joins, whole: every square it reaches, also those in
  // patches not asked about yet, and in each at its id's place.
  function enter(lot,k) {
    lot.inside[k] = 1
    lot.left--
    const shape = prepare({},read(lot.boxes,k),lot.base+k,false)
    lot.owner.shapes.push(shape)
    place(lot.owner,shape,slot,!lot.been[k])
    lot.been[k] = 1
  }
  // The patches a run of squares touches are opened: every box filed under
  // one joins, once.
  function open(i0,i1,j0,j1) {
    const I0 = Math.floor(i0/PATCH), I1 = Math.floor(i1/PATCH), J0 = Math.floor(j0/PATCH), J1 = Math.floor(j1/PATCH)
    let done = false
    for (const lot of waiting) {
      if (lot.patches.size) for (let I = I0; I <= I1; I++) for (let J = J0; J <= J1; J++) {
        const key = keyOf(I,J), p = lot.patches.get(key)
        if (p === undefined) continue
        lot.patches.delete(key)
        for (let e = lot.from[p]; e < lot.from[p+1]; e++) if (!lot.inside[lot.list[e]]) enter(lot,lot.list[e])
      }
      if (!lot.left) done = true
    }
    if (!done) return
    // A lot with every box in keeps nothing of them.
    for (let n = waiting.length-1; n >= 0; n--) if (!waiting[n].left) {
      waiting[n].boxes = waiting[n].inside = waiting[n].list = null
      waiting.splice(n,1)
    }
    if (!waiting.length) settle()
  }
  // Every waiting box joins, and the squares are put in the order they
  // would have been made in had each lot joined when it came: a square a
  // lot reached keeps the place it had then, or takes its place among the
  // squares that lot would have made, box by box; the rest are in theirs.
  function settle() {
    for (const lot of waiting) for (let k = 0; k < lot.count; k++) if (!lot.inside[k]) enter(lot,k)
    for (const lot of waiting) lot.boxes = lot.inside = lot.been = lot.list = lot.all = null
    const rows = []
    for (const [key,bucket] of cells) {
      let stamp = bucket.born, id = 0
      if (was.has(key)) stamp = was.get(key)
      else for (const s of bucket.shapes) {
        const lot = lotOf(s.id)
        if (!lot) continue
        stamp = lot.stamp
        id = s.id
        break
      }
      rows.push({key,bucket,stamp,id})
    }
    rows.sort((a,b) => a.stamp-b.stamp || a.id-b.id || a.key-b.key)
    cells.clear()
    for (const {key,bucket} of rows) {
      bucket.born = made++
      cells.set(key,bucket)
    }
    waiting.length = lots.length = 0
    was.clear()
  }

  // The patches of waiting lots that have joined and lie more than far
  // metres from x, z go back to waiting: their boxes leave the grid, but a
  // box that also lies in a patch still open, and a square left empty goes
  // with them. Asked about again, a patch joins again as it did the first
  // time, and the walk of the squares is put back in order (settle) before
  // it is ever needed. Returns how many boxes left.
  function evict(x,z,far) {
    let gone = 0
    for (const lot of waiting) {
      const closing = []
      for (const [key,p] of lot.all) {
        if (lot.patches.has(key)) continue
        const I = Math.floor(key/65536)-32768, J = key%65536-32768
        const dx = Math.max(I*SIDE-x,x-(I+1)*SIDE,0), dz = Math.max(J*SIDE-z,z-(J+1)*SIDE,0)
        if (dx*dx+dz*dz > far*far) closing.push([key,p])
      }
      if (!closing.length) continue
      for (const [key,p] of closing) lot.patches.set(key,p)
      // Each box of those patches that no open patch holds, by its squares.
      const leaving = new Map(), ids = new Set()
      for (const [,p] of closing) for (let e = lot.from[p]; e < lot.from[p+1]; e++) {
        const k = lot.list[e]
        if (!lot.inside[k]) continue
        const [i0,i1,j0,j1] = reach(lot.boxes,k)
        let open = false
        for (let I = Math.floor(i0/PATCH); I <= Math.floor(i1/PATCH) && !open; I++)
          for (let J = Math.floor(j0/PATCH); J <= Math.floor(j1/PATCH) && !open; J++) open = !lot.patches.has(keyOf(I,J))
        if (open) continue
        lot.inside[k] = 0
        lot.left++
        ids.add(lot.base+k)
        for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) leaving.set(keyOf(i,j),true)
      }
      if (!ids.size) continue
      gone += ids.size
      for (const key of leaving.keys()) {
        const bucket = cells.get(key)
        if (!bucket) continue
        const kept = bucket.shapes.filter(s => !ids.has(s.id))
        if (kept.length === bucket.shapes.length) continue
        if (!kept.length) { cells.delete(key); continue }
        bucket.shapes = []
        bucket.at = new Float32Array(6)
        for (const shape of kept) hold(bucket,shape)
      }
      const own = lot.owner.shapes
      let n = 0
      for (const shape of own) if (!ids.has(shape.id)) own[n++] = shape
      own.length = n
    }
    return gone
  }
  const SIDE = CELL*PATCH

  // The solids in a box (x0 <= x1, z0 <= z1; any height unless y0 and
  // y1 are given), a cell at a time: of each cell only the shapes in
  // the box, in the order they came.
  function query(x0,z0,x1,z1,collect,y0 = -Infinity,y1 = Infinity) {
    const scan = bucket => {
      const {shapes,at} = bucket
      over.length = 0
      for (let k = 0, n = 0, end = shapes.length; n < end; n++, k += 6)
        if (at[k] <= x1 && at[k+1] >= x0 && at[k+2] <= z1 && at[k+3] >= z0 && at[k+4] <= y1 && at[k+5] >= y0) over.push(shapes[n])
      if (over.length) collect(over)
    }
    const i0 = Math.floor(x0/CELL), i1 = Math.floor(x1/CELL), j0 = Math.floor(z0/CELL), j1 = Math.floor(z1/CELL)
    // What waits where the box is joins first. A box over more cells than
    // there are may be over more than there would be with nothing waiting,
    // so for that one everything joins.
    if (waiting.length) {
      if ((i1-i0+1)*(j1-j0+1) > cells.size) settle()
      else open(i0,i1,j0,j1)
    }
    // A box over more cells than there are: every cell there is.
    if ((i1-i0+1)*(j1-j0+1) > cells.size) {
      for (const bucket of cells.values()) scan(bucket)
      return
    }
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const bucket = cells.get(keyOf(i,j))
      if (bucket) scan(bucket)
    }
  }

  return {cells,admit,leave,wait,query,evict,
    // How many boxes wait outside the grid.
    get waiting() { let n = 0; for (const lot of waiting) n += lot.left; return n }}
}
