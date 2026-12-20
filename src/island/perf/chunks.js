// Scenery that is drawn from everywhere (the far shores, the cables of
// every bridge) is one mesh kilometres wide: all of it is sent to the card
// in every frame, whichever way the camera looks. Here such a mesh is cut
// into squares of ground, each a mesh of its own that is left out when it
// is behind the camera. What is drawn is the same, triangle for triangle.
import {BufferAttribute,BufferGeometry,Matrix4,Mesh,MeshBasicMaterial,StaticDrawUsage} from 'three'
import {bufferOf,pad} from '../../render/pad.js'
import {free,sent,isAlone} from '../../render/free.js'
import {isKept} from '../../render/keep.js'

// Meshes with fewer triangles, or narrower than two squares, stay whole.
// A square is a draw of its own, worth about five thousand triangles.
// Where asked, a mesh is cut into squares that hold `each` triangles or
// more on average (twice that, as a wide view takes in about half of
// them), the square doubled until they do.
export const CHUNK = {size:2500,triangles:20000,each:10000}

// The square a triangle's centre lies in, as one number where its column
// and row allow (as most do), else as the text "column,row": a key either
// way, the same square always the same key.
function squareOf(position,a,b,c,size) {
  const i = Math.floor((position[a]+position[b]+position[c])/3/size), j = Math.floor((position[a+2]+position[b+2]+position[c+2])/3/size)
  return i > -32768 && i < 32767 && j > -32768 && j < 32767 ? (i+32768)*65536+j+32768 : i+','+j
}

// How many squares of `size` metres the geometry's triangles lie in.
export function spread(geometry,size = CHUNK.size) {
  const index = geometry.index?.array, position = geometry.attributes.position?.array
  if (!index || !position) return 0
  const cells = new Set()
  for (let t = 0; t < index.length; t += 3) cells.add(squareOf(position,3*index[t],3*index[t+1],3*index[t+2],size))
  return cells.size
}

// Vertex k of `to` is vertex order[k] of `from`, `width` words each;
// vertices that follow one another in both go over in one piece.
function gather(to,from,order,width) {
  for (let k = 0; k < order.length;) {
    let run = 1
    while (k+run < order.length && order[k+run] === order[k]+run) run++
    const at = k*width, start = order[k]*width, end = start+run*width
    if (run > 16) to.set(from.subarray(start,end),at)
    else for (let i = start, j = at; i < end; i++, j++) to[j] = from[i]
    k += run
  }
}

// The geometry as one geometry a square of `size` metres (by where each
// triangle's centre lies), every attribute kept. An indexed geometry with
// plain (not interleaved) attributes; null if it does not span two squares.
export function split(geometry,size = CHUNK.size) {
  const index = geometry.index?.array, position = geometry.attributes.position?.array
  if (!index || !position || geometry.attributes.position.isInterleavedBufferAttribute) return null
  const cells = new Map()
  let most = 0
  for (let t = 0; t < index.length; t += 3) {
    const key = squareOf(position,3*index[t],3*index[t+1],3*index[t+2],size)
    let list = cells.get(key)
    if (!list) cells.set(key,list = [])
    list.push(t)
    most = Math.max(most,index[t],index[t+1],index[t+2])
  }
  if (cells.size < 2) return null
  const names = Object.keys(geometry.attributes)
  if (names.some(n => geometry.attributes[n].isInterleavedBufferAttribute || !geometry.attributes[n].array)) return null
  // Each attribute's bytes, a vertex's of them copied as they are, in
  // words as wide as the vertex's bytes and the array's place allow.
  const sources = names.map(name => {
    const src = geometry.attributes[name], a = src.array
    if (!ArrayBuffer.isView(a)) return {name,src,words:null,width:0}
    const bytes = src.itemSize*a.BYTES_PER_ELEMENT
    const Word = bytes%4 === 0 && a.byteOffset%4 === 0 ? Uint32Array : bytes%2 === 0 && a.byteOffset%2 === 0 ? Uint16Array : Uint8Array
    return {name,src,Word,words:new Word(a.buffer,a.byteOffset,a.byteLength/Word.BYTES_PER_ELEMENT),width:bytes/Word.BYTES_PER_ELEMENT}
  })
  // Where each old vertex went in the square being made (-1: not yet).
  const remap = new Int32Array(most+1).fill(-1)
  const out = []
  for (const list of cells.values()) {
    // The vertices this square uses, in the order they are met.
    const order = []
    const corners = new (list.length*3 > 65535 ? Uint32Array : Uint16Array)(list.length*3)
    for (let k = 0; k < list.length; k++) {
      const t = list[k]
      for (let v = 0; v < 3; v++) {
        const old = index[t+v]
        let at = remap[old]
        if (at < 0) { at = order.length; remap[old] = at; order.push(old) }
        corners[3*k+v] = at
      }
    }
    for (const old of order) remap[old] = -1
    const g = new BufferGeometry()
    for (const {name,src,Word,words,width} of sources) {
      const n = src.itemSize
      const array = new src.array.constructor(order.length*n)
      if (words) gather(new Word(array.buffer),words,order,width)
      else order.forEach((old,k) => { for (let c = 0; c < n; c++) array[k*n+c] = src.array[old*n+c] })
      const attribute = new src.constructor(array,n,src.normalized)
      attribute.gpuType = src.gpuType
      g.setAttribute(name,attribute)
    }
    g.setIndex(new BufferAttribute(corners,1))
    g.computeBoundingSphere()
    out.push(g)
  }
  return out
}

// A tile's layer sorted so it can be drawn by the square. A tile is 256 m
// across, but a view takes in only part of it, and a detail layer is seen
// within 50 to 400 m: drawn whole, most of its triangles are outside the
// view or past the distance they were made for. Here the triangles are put
// in order of the ground square their centre lies in (the index is
// rewritten in place; nothing else changes), squares in nested blocks
// (below), and the
// squares come back twelve numbers each: where the square's run starts in
// the index and how long it is, the centre and radius of a sphere round its
// triangles (for the view), the ground they stand on, x0 z0 x1 z1 (for the
// reach), and the square's column and row. The page draws the runs of the
// squares in reach and in the view in one draw where the browser can
// (perf/runs.js), so a square costs no draw of its own there. Null when one
// square holds everything, or the layer is small.
export const CELLS = {triangles:1500}
// The side of a square, metres: a sixteenth of a tile.
export const CELL = 64

// The ground by which a layer of so many triangles seen within `reach`
// metres is judged in or out of reach: squares of that side, or 0 for the
// tile as a whole. Within 120 m about a third of a tile's half-tile squares
// are in reach at a time; within 200 m about two thirds; within 320 m most.
export function cellFor(reach,triangles = Infinity) {
  if (reach <= 120) return triangles >= 140e3 ? 64 : triangles >= 6e3 ? 128 : 0
  if (reach <= 200) return triangles >= 20e3 ? 128 : 0
  if (reach <= 320) return triangles >= 50e3 ? 128 : 0
  return 0
}

// A square's place in nested blocks: the bits of its column and row,
// interleaved (columns and rows from -4096 to 4095).
function nest(column,row) {
  let at = 0
  for (let bit = 12; bit >= 0; bit--) at = at*4+((row+4096) >> bit & 1)*2+((column+4096) >> bit & 1)
  return at
}

// Numbers a square in what cells() returns.
export const SQUARE = 12
// The far tier's squares: wider, as its buildings are fewer and smaller on
// screen, so that a view keeps a few dozen runs of them.
export const FAR = 256

// For an index written again as near tiles come and go (the far blocks
// round the player): its spans, five numbers a tile (the tile, then the
// start and end of its walls and of its roofs in the index), and at, 1 for
// the walls or 3 for the roofs. bounds() gives each span's box, six numbers,
// from the vertices it draws; written() the squares of the spans written in
// turn into the index, those of tiles held by near ones left out, in the
// form cells() returns, each tile a square.
export function bounds(index,position,spans,at) {
  const out = new Float32Array(6*spans.length/5).fill(NaN)
  for (let k = 0, s = 0; k < spans.length; k += 5, s += 6) {
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity
    for (let t = spans[k+at]; t < spans[k+at+1]; t++) {
      const i = 3*index[t], x = position[i], y = position[i+1], z = position[i+2]
      if (x < x0) x0 = x; if (x > x1) x1 = x
      if (y < y0) y0 = y; if (y > y1) y1 = y
      if (z < z0) z0 = z; if (z > z1) z1 = z
    }
    if (x1 >= x0) out.set([x0,y0,z0,x1,y1,z1],s)
  }
  return out
}
export function written(spans,at,boxes,held,columns) {
  const out = []
  let n = 0
  for (let k = 0, s = 0; k < spans.length; k += 5, s += 6) {
    if (held[spans[k]]) continue
    const count = spans[k+at+1]-spans[k+at]
    if (!count) continue
    const [x0,y0,z0,x1,y1,z1] = boxes.subarray(s,s+6)
    out.push(n,count,(x0+x1)/2,(y0+y1)/2,(z0+z1)/2,Math.hypot(x1-x0,y1-y0,z1-z0)/2,x0,z0,x1,z1,spans[k]%columns,Math.floor(spans[k]/columns))
    n += count
  }
  return new Float32Array(out)
}

// A layer of a tile sorted by square (cells, below) that has more vertices
// than a 16-bit index can name, as layers of fewer, each the squares of a
// run of the sorted ones, with an index of 16 bits: half the bytes of the
// one of 32, for a draw more each. A square keeps its triangles in their
// order, from the same values, and its numbers but where its run starts;
// the squares of each ground the layer is judged in reach by (judge) stay
// together. limit: vertices a piece may hold (65535 is no vertex: it ends
// a strip). Returns [layer] where it cannot be cut so.
export function pieces(layer,limit = 65535) {
  const g = layer.geometry, c = layer.cells, index = g?.index?.array
  if (!c || !index || g.attributes.position.count < limit || Object.values(g.attributes).some(a => !ArrayBuffer.isView(a.array) ||
    a.isInterleavedBufferAttribute)) return [layer]
  const judge = layer.judge ?? 0, count = c.length/SQUARE
  const ground = k => judge ? Math.floor(c[k*SQUARE+10]*CELL/judge)+','+Math.floor(c[k*SQUARE+11]*CELL/judge) : k
  // The squares in runs of whole grounds, each run's vertices under the limit.
  const seen = new Int32Array(g.attributes.position.count).fill(-1), runs = []
  let first = 0, used = 0
  for (let k = 0; k < count;) {
    // The ground that follows: its squares, and the vertices it adds to this run.
    let end = k+1
    while (end < count && ground(end) === ground(k)) end++
    let more = 0
    for (let t = c[k*SQUARE], last = c[(end-1)*SQUARE]+c[(end-1)*SQUARE+1]; t < last; t++)
      if (seen[index[t]] !== runs.length) { seen[index[t]] = runs.length; more++ }
    if (used+more >= limit) {
      if (k === first) return [layer]
      runs.push([first,k])
      first = k
      used = 0
      continue
    }
    used += more
    k = end
  }
  runs.push([first,count])
  if (runs.length < 2) return [layer]
  const names = Object.keys(g.attributes)
  return runs.map(([from,to]) => {
    const start = c[from*SQUARE], stop = c[(to-1)*SQUARE]+c[(to-1)*SQUARE+1]
    const remap = new Map(), order = [], corners = new Uint16Array(stop-start)
    for (let t = start; t < stop; t++) {
      let at = remap.get(index[t])
      if (at === undefined) { at = order.length; remap.set(index[t],at); order.push(index[t]) }
      corners[t-start] = at
    }
    const part = new BufferGeometry()
    for (const name of names) {
      const src = g.attributes[name], n = src.itemSize
      // A 16-bit float field copies what it is given: it is given a length.
      const attribute = src.isFloat16BufferAttribute ? new src.constructor(order.length*n,n,src.normalized) :
        new src.constructor(new src.array.constructor(order.length*n),n,src.normalized), array = attribute.array
      order.forEach((old,k) => { for (let i = 0; i < n; i++) array[k*n+i] = src.array[old*n+i] })
      attribute.gpuType = src.gpuType
      part.setAttribute(name,attribute)
    }
    part.setIndex(new BufferAttribute(corners,1))
    part.computeBoundingSphere()
    const squares = c.slice(from*SQUARE,to*SQUARE)
    for (let k = 0; k < squares.length; k += SQUARE) squares[k] -= start
    return {...layer,geometry:part,cells:squares}
  })
}

export function cells(geometry,size,least = CELLS.triangles) {
  const index = geometry.index?.array, position = geometry.attributes.position?.array
  if (!index || !position || !(size > 0) || index.length/3 < least) return null
  const n = index.length/3, runs = new Map()
  for (let t = 0; t < n; t++) {
    const a = 3*index[3*t], b = 3*index[3*t+1], c = 3*index[3*t+2]
    const key = Math.floor((position[a]+position[b]+position[c])/3/size)+','+Math.floor((position[a+2]+position[b+2]+position[c+2])/3/size)
    let list = runs.get(key)
    if (!list) runs.set(key,list = [])
    list.push(t)
  }
  if (runs.size < 2) return null
  const sorted = new index.constructor(index.length), out = new Float32Array(SQUARE*runs.size)
  // In nested blocks: each two by two block of squares, aligned on even
  // columns and rows, then each two by two block of those, and so on, so
  // the squares of any larger ground a layer is judged by lie in one run.
  const place = key => key.split(',').map(Number)
  const order = [...runs.keys()].map(key => [key,...place(key)]).sort((a,b) => nest(a[1],a[2])-nest(b[1],b[2]))
  let at = 0, k = 0
  for (const [key,column,row] of order) {
    const list = runs.get(key)
    const start = at
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity
    for (const t of list) for (let v = 0; v < 3; v++) {
      const i = index[3*t+v], x = position[3*i], y = position[3*i+1], z = position[3*i+2]
      sorted[at++] = i
      if (x < x0) x0 = x; if (x > x1) x1 = x
      if (y < y0) y0 = y; if (y > y1) y1 = y
      if (z < z0) z0 = z; if (z > z1) z1 = z
    }
    out.set([start,at-start,(x0+x1)/2,(y0+y1)/2,(z0+z1)/2,Math.hypot(x1-x0,y1-y0,z1-z0)/2,x0,z0,x1,z1,column,row],SQUARE*k++)
  }
  index.set(sorted)
  free(sorted)
  return out
}

const unseen = new MeshBasicMaterial({visible:false}), still = new Matrix4()
function discard() { this.array = null }
// An array nothing reads again (chunk's own option is named free).
const spent = array => { free(array) }

// Cut every wide, heavy mesh under `root` into squares. The mesh itself
// stays where it is, drawing nothing, with the squares as its children:
// whoever shows or hides it still does. margin: metres the mesh's
// material may move a vertex by, added to each square's bounds.
// only(mesh): which meshes may be cut (default: all).
// free: let the squares' arrays go once uploaded (default: keep them).
// pads: the fields of those are padded too (render/pad.js), once cut.
// each: triangles a square holds on average, at least (0: any).
// runs: perf/runs.js's runner. Where it draws several runs at once, a mesh
// that stands where its vertices are and has no hook of its own before it
// is drawn is not cut but sorted by FAR squares (or comes sorted, as
// userData.sorted, in the form cells() returns), drawn in one draw of those
// in view, each square its own ground.
export function chunk(root,{size = CHUNK.size,triangles = CHUNK.triangles,each = 0,margin = 0,only = null,free = false,pads = false,runs = null} = {}) {
  const wide = [], padded = new Map()
  // Never read again: their arrays go once they are on the card. A padded
  // copy is made here and nothing else holds it (a field that came padded
  // is left alone): its bytes go back at that moment (render/free.js). So
  // do all the arrays of a geometry that nothing else holds (own: a square
  // made here, or one its builder says is alone), and those a padded copy
  // replaces go back at once. Any other array may be read by whoever made
  // it, and is the collector's.
  const letGo = (g,own = isAlone(g)) => {
    const came = new Set(Object.values(g.attributes))
    if (pads) pad(g,padded,null,own ? spent : null)
    for (const a of [g.index,...Object.values(g.attributes)]) bufferOf(a).onUpload(own || a.isInterleavedBufferAttribute && !came.has(a) ? sent : discard)
  }
  root.traverse(o => {
    if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh || o.isBatchedMesh || Array.isArray(o.material) || o.children.length) return
    // A mesh drawn by its squares in view (runs.js) is cut already.
    if (o.userData.dynamic === true || o.userData.runs || only && !only(o)) return
    const g = o.geometry
    if (!g?.index || g.index.count/3 < triangles || g.groups.length || Object.keys(g.morphAttributes).length) return
    // A geometry that is written again as the game runs is left alone.
    if ([g.index,...Object.values(g.attributes)].some(a => a.usage !== StaticDrawUsage)) return
    wide.push(o)
  })
  let made = 0
  for (const o of wide) {
    o.updateWorldMatrix(true,false)
    // Not a mesh whose buffers are kept to be written again (render/keep.js):
    // its arrays must stay, and its order is its owner's.
    const kept = [o.geometry.index,...Object.values(o.geometry.attributes)].some(isKept)
    if (runs?.multi && !kept && !Object.hasOwn(o,'onBeforeRender') && o.matrixWorld.equals(still)) {
      // Sorted by square already where it was made (userData.sorted).
      const c = o.userData.sorted?.slice() ?? cells(o.geometry,FAR,0)
      delete o.userData.sorted
      if (c) {
        for (let k = 0; k < c.length; k += SQUARE) c[k+5] += margin
        o.geometry.index.needsUpdate = true
        // Its bounds while its vertices are at hand: the shadow bake asks for
        // them once the arrays have gone to the card.
        if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere()
        o.geometry.boundingSphere.radius += margin
        if (free) letGo(o.geometry)
        runs.attach(o,c,null,Array.from({length:c.length/SQUARE},(_,k) => ({sphere:Array.from(c.subarray(k*SQUARE+2,k*SQUARE+6)),members:[k]})))
        o.frustumCulled = false
        made += c.length/SQUARE
        continue
      }
    }
    let square = size
    if (each > 0) for (const n = o.geometry.index.count/3; spread(o.geometry,square) > Math.max(1,n/each);) square *= 2
    const parts = split(o.geometry,square)
    if (!parts) continue
    // Cut from a geometry that nothing else holds: its arrays are copied
    // from and not drawn, and go back now.
    if (isAlone(o.geometry)) for (const a of [o.geometry.index,...Object.values(o.geometry.attributes)]) spent(bufferOf(a).array)
    for (const g of parts) {
      g.boundingSphere.radius += margin
      if (free) letGo(g,true)
      const m = new Mesh(g,o.material)
      m.name = o.name
      m.castShadow = o.castShadow
      m.receiveShadow = o.receiveShadow
      m.renderOrder = o.renderOrder
      m.layers.mask = o.layers.mask
      m.matrixAutoUpdate = false
      m.userData = {...o.userData}
      m.onBeforeRender = o.onBeforeRender
      m.customDepthMaterial = o.customDepthMaterial
      o.add(m)
      made++
    }
    o.geometry.dispose()
    o.geometry = new BufferGeometry()
    o.material = unseen
    o.castShadow = false
    o.frustumCulled = false
  }
  return made
}
