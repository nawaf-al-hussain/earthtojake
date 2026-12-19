// The island's street plan as a tile worker keeps it: the plan file's own
// bytes and a few numbers a row, in place of every row read into a record
// (plan.js readPlan), which costs each worker several times the file. A
// tile's builders are handed the plan of that tile alone: the records
// readPlan makes, from the same rows, for the rows they read.
//
//   const file = planFile(await response.arrayBuffer())
//   buildTile(tile,bands,{plan:file.near(tile.i,tile.j)})
//   waterfront(file)                          // file.shore, file.piers
//
// near(i, j) is a plan as the builders read one: streets, junctions and
// blocks hold only the rows of that tile (the rest are holes, under their
// own numbers), edges the tile's own, and byTile, byStreet and index answer
// as those of the whole plan do (road/page.js, road/posts.js,
// facade/blocks.js). It serves the tile's own square: a builder that reads
// further afield wants the row it reads added here.
import {PLAN_VERSION,COLUMN,streetRow,junctionRow,blockRow} from './plan.js'
import {TILE} from './format.js'
import {inside} from './polygon.js'
import {middle} from './road/page.js'
import {GRID} from './facade/blocks.js'

const QUOTE = 34, COMMA = 44, COLON = 58, OPEN = 91, BACK = 92, CLOSE = 93, BRACE = 123, UNBRACE = 125
const broken = () => { throw new Error('Island plan: not JSON') }
const space = c => c === 32 || c === 10 || c === 13 || c === 9
const skip = (b,k) => { while (space(b[k])) k++; return k }
// Where the JSON value that starts at k ends. Strings are stepped over
// whole, so a bracket in a street's name closes nothing.
function past(b,k) {
  const n = b.length, first = b[k]
  const string = k => { for (k++; k < n && b[k] !== QUOTE; k++) if (b[k] === BACK) k++; return k }
  if (first === QUOTE) return string(k)+1
  if (first !== OPEN && first !== BRACE) {
    while (k < n && b[k] !== COMMA && b[k] !== CLOSE && b[k] !== UNBRACE && !space(b[k])) k++
    return k
  }
  for (let depth = 0; k < n; k++) {
    const c = b[k]
    if (c === QUOTE) k = string(k)
    else if (c === OPEN || c === BRACE) depth++
    else if ((c === CLOSE || c === UNBRACE) && !--depth) return k+1
  }
  return broken()
}
// Each value of the array or object that opens at k: fn(from, name), the
// name of an object's member, which answers where the value ends if it has
// walked it. Returns where the array or object ends.
function each(b,k,fn) {
  const object = b[k] === BRACE, close = object ? UNBRACE : CLOSE
  if (!object && b[k] !== OPEN) broken()
  k = skip(b,k+1)
  if (b[k] === close) return k+1
  for (;;) {
    let name = null
    if (object) {
      const to = past(b,k)
      name = JSON.parse(text(b,k,to))
      k = skip(b,to)
      if (b[k] !== COLON) broken()
      k = skip(b,k+1)
    }
    k = skip(b,fn(k,name) ?? past(b,k))
    if (b[k] === close) return k+1
    if (b[k] !== COMMA) broken()
    k = skip(b,k+1)
  }
}
const decoder = new TextDecoder()
const text = (b,from,to) => decoder.decode(b.subarray(from,to))

// What a worker reads of the file. The three long tables stay bytes, each
// row found by where it starts and ends; the short ones are read whole.
const LONG = ['streets','junctions','blocks'], SHORT = ['version','shore','piers']
function find(b) {
  const at = {}, short = {}
  each(b,skip(b,b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf ? 3 : 0),(from,name) => {
    if (LONG.includes(name)) return each(b,from,(from,part) => {
      if (part !== 'rows') return
      const ends = []
      const to = each(b,from,from => { const to = past(b,from); ends.push(from,to); return to })
      at[name] = Uint32Array.from(ends)
      return to
    })
    const to = past(b,from)
    if (SHORT.includes(name)) short[name] = JSON.parse(text(b,from,to))
    return to
  })
  return {at,short}
}

// Rows gathered by a small whole number each, below count (the square a row
// lies in, the street a face looks on): number k's rows are out[from[k]] to
// out[from[k+1]], in the order they came.
function gather(keys,count,rows = null) {
  const from = new Uint32Array(count+1), out = new Uint32Array(keys.length)
  for (const k of keys) from[k+1]++
  for (let k = 0; k < count; k++) from[k+1] += from[k]
  const fill = from.slice()
  for (let n = 0; n < keys.length; n++) out[fill[keys[n]]++] = rows ? rows[n] : n
  return {from,out}
}
const NONE = new Uint32Array(0)
const rowsOf = ({from,out},k) => k === undefined ? NONE : out.subarray(from[k],from[k+1])

export function planFile(buffer) {
  const bytes = new Uint8Array(buffer)
  const {at:{streets:S,junctions:J,blocks:B},short} = find(bytes)
  if (short.version !== PLAN_VERSION) throw new Error('Island plan version '+short.version)
  if (!S || !J || !B) broken()
  const count = at => at.length/2
  const read = (at,n) => JSON.parse(text(bytes,at[2*n],at[2*n+1]))

  // Every row is read once here and let go, for the few numbers kept of it:
  // the square it lies in, a block's bounds and where its faces start among
  // the plan's edges, a face's street. Read off the rows as they are, no
  // records made, and in loops, so the lists made on the way go with this
  // call and not with the plan.
  const squares = new Map()
  const square = (i,j) => { const key = i*65536+j; let c = squares.get(key); if (c === undefined) squares.set(key,c = squares.size); return c }
  const squareAt = (x,z,size) => square(Math.floor(x/size),Math.floor(z/size))
  const streetSquare = [], junctionSquare = []
  for (let s = 0; s < count(S); s++) streetSquare.push(squareAt(...middle(read(S,s)[COLUMN.points]),TILE))
  for (let n = 0; n < count(J); n++) { const [x,z] = read(J,n); junctionSquare.push(squareAt(x,z,TILE)) }
  const box = new Float64Array(4*count(B)), firstEdge = new Uint32Array(count(B)+1)
  const blockSquare = [], blockOf = [], edgeSquare = [], edgeBlock = [], edgeStreet = [], fronting = []
  for (let k = 0; k < count(B); k++) {
    const row = read(B,k), o = row[COLUMN.outline]
    // The block's bounds and the squares they touch, as planIndex has them.
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity
    for (let i = 0; i < o.length; i += 2) { x0 = Math.min(x0,o[i]); x1 = Math.max(x1,o[i]); z0 = Math.min(z0,o[i+1]); z1 = Math.max(z1,o[i+1]) }
    box[4*k] = x0; box[4*k+1] = z0; box[4*k+2] = x1; box[4*k+3] = z1
    for (let i = Math.floor(x0/GRID); i <= Math.floor(x1/GRID); i++) for (let j = Math.floor(z0/GRID); j <= Math.floor(z1/GRID); j++) {
      blockSquare.push(square(i,j)); blockOf.push(k)
    }
    for (const face of row[COLUMN.faces]) {
      const n = edgeBlock.length, street = face[COLUMN.faceStreet]
      edgeSquare.push(squareAt(face[0],face[1],TILE)); edgeBlock.push(k)
      // A face on no street of the plan is no street's.
      if (Number.isInteger(street) && street >= 0 && street < count(S)) { edgeStreet.push(street); fronting.push(n) }
    }
    firstEdge[k+1] = edgeBlock.length
  }
  const streetsIn = gather(streetSquare,squares.size), junctionsIn = gather(junctionSquare,squares.size)
  const blocksIn = gather(blockSquare,squares.size,blockOf), edgesIn = gather(edgeSquare,squares.size)
  const edgesOn = gather(edgeStreet,count(S),fronting)
  const blockOfEdge = Uint32Array.from(edgeBlock)
  const squareOf = (i,j) => squares.get(i*65536+j)

  // The plan of tile i, j.
  function near(i,j) {
    const streets = [], junctions = [], blocks = [], edges = []
    // Row n of a table, read the first time it is wanted; a number that is
    // no row's stays a hole, as it is in the whole plan.
    const row = (list,at,n,make) => Number.isInteger(n) && n >= 0 && n < count(at) ? list[n] ??= make(read(at,n),n,[]) : undefined
    const street = s => row(streets,S,s,streetRow)
    // A junction with every street that meets at it (streetPlan's ways).
    const junction = n => {
      if (junctions[n]) return
      for (const s of row(junctions,J,n,junctionRow)?.streets ?? []) street(s)
    }
    const block = k => row(blocks,B,k,blockRow)
    const edge = e => { const k = blockOfEdge[e]; return block(k).faces[e-firstEdge[k]] }
    // The streets whose middles fall in the tile, with the junctions at
    // their ends; the junctions in it; its faces, each with its street.
    const here = squareOf(i,j)
    for (const s of rowsOf(streetsIn,here)) { const r = street(s); junction(r.a); junction(r.b) }
    for (const n of rowsOf(junctionsIn,here)) junction(n)
    for (const e of rowsOf(edgesIn,here)) { const face = edge(e); edges.push(face); street(face.street) }
    return {
      streets,junctions,blocks,edges,
      byTile:{get(key) { const [a,b] = key.split(','); return Array.from(rowsOf(streetsIn,squareOf(+a,+b))) }},
      byStreet:{get:s => Array.from(Number.isInteger(s) && s >= 0 && s < count(S) ? rowsOf(edgesOn,s) : NONE,edge)},
      // The block that holds a point (facade/blocks.js planIndex).
      index:{at(x,z) {
        const c = squareOf(Math.floor(x/GRID),Math.floor(z/GRID)), {from,out} = blocksIn
        if (c !== undefined) for (let e = from[c]; e < from[c+1]; e++) {
          const k = out[e]
          if (x >= box[4*k] && x <= box[4*k+2] && z >= box[4*k+1] && z <= box[4*k+3] && inside([block(k).outline],x,z)) return k
        }
        return -1
      }}
    }
  }
  return {near,shore:short.shore.rows,piers:short.piers.rows}
}
