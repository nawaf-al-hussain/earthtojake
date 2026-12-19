// A square of the grid the island's colliders are found by. It keeps its
// shapes' bounds side by side (a touch wide, for the rounding), so a query
// reads a few numbers a shape and hands on only the shapes in the box it
// asks about: six numbers each, minX maxX minZ maxZ minY maxY, in the
// order the shapes came.
// Room for one shape, doubled as more come: the far shores bring a hundred
// thousand squares, and most of them hold one block or two.
export const cell = () => ({shapes:[],at:new Float32Array(6)})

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
