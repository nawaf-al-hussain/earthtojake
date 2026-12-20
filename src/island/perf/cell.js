// A square of the grid the island's colliders are found by. It keeps its
// shapes' bounds side by side (a touch wide, for the rounding), so a query
// reads a few numbers a shape and hands on only the shapes in the box it
// asks about: six numbers each, minX maxX minZ maxZ minY maxY, in the
// order the shapes came.
// Room for one shape, doubled as more come: the far shores bring a hundred
// thousand squares, and most of them hold one block or two.
// born: when the square was made, as the grid counts (perf/grid.js).
export const cell = (born = 0) => ({shapes:[],at:new Float32Array(6),born})

export function hold(bucket,shape) {
  const n = bucket.shapes.push(shape)-1
  if (6*n+6 > bucket.at.length) {
    const wider = new Float32Array(bucket.at.length*2)
    wider.set(bucket.at)
    bucket.at = wider
  }
  const at = bucket.at, k = 6*n
  at[k] = shape.minX-.01; at[k+1] = shape.maxX+.01
  at[k+2] = shape.minZ-.01; at[k+3] = shape.maxZ+.01
  at[k+4] = shape.minY-.01; at[k+5] = shape.maxY+.01
}

// A shape that comes late takes its id's place: the shapes of a square are
// in the order of their ids, and those after it move up one, bounds and all.
const own = new Float32Array(6)
export function slot(bucket,shape) {
  const {shapes} = bucket, n = shapes.length
  hold(bucket,shape)
  if (!n || shapes[n-1].id < shape.id) return
  let lo = 0, hi = n
  while (lo < hi) {
    const mid = (lo+hi) >> 1
    if (shapes[mid].id < shape.id) lo = mid+1
    else hi = mid
  }
  const at = bucket.at, k = 6*lo, end = 6*n
  for (let e = 0; e < 6; e++) own[e] = at[end+e]
  shapes.copyWithin(lo+1,lo,n)
  shapes[lo] = shape
  at.copyWithin(k+6,k,end)
  at.set(own,k)
}
