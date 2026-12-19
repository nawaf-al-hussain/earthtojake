// The order solid things are drawn in. A pixel hidden by what was drawn
// before it is never painted, and one painted too early is painted twice.
// The renderer draws solid things by material, in the order the materials
// were made, so as to change program seldom: the ground under a street was
// painted whole just before the road that covers it, and the walls behind a
// landmark just before the landmark. A mesh's renderOrder goes before the
// material. The picture is the same: the nearest surface wins either way.
import {Box3} from 'three'

// What lies under everything else, after it: the land and the parks, then
// the rivers. Not the road: at a crossing it lies level with the walk, which
// shows there because it is drawn after the road.
export const UNDER = {land:1,water:2}
export function under(object,kind) {
  object?.traverse(o => { if (o.isMesh && !o.material.transparent && o.renderOrder === 0) o.renderOrder = UNDER[kind] })
  return object
}

// A landmark, before all else while the eye is within the box of one of its
// meshes or a few metres off it: from its own deck or plaza it hides the
// streets behind it. From anywhere else it keeps its place, as streets in
// between may hide it. It goes as a whole: where its meshes share a face,
// the one drawn last shows, as before. landmarks: a list of meshes or groups
// for each, standing where they will stay, their vertices still at hand.
// Returns a function of the eye's position, to be called each frame; what it
// moves as .list.
export const BESIDE = 8
export function foremost(landmarks,margin = BESIDE) {
  const list = []
  for (const objects of landmarks) {
    const meshes = [], boxes = []
    for (const object of objects) {
      object.updateWorldMatrix(true,true)
      object.traverse(o => {
        const p = o.isMesh && !Array.isArray(o.material) && o.geometry.attributes.position
        if (!p?.count || o.material.transparent || o.material.visible === false || o.renderOrder !== 0) return
        meshes.push(o)
        const g = o.geometry
        if (!g.boundingBox && p.array) g.computeBoundingBox()
        if (g.boundingBox) boxes.push(new Box3().copy(g.boundingBox).applyMatrix4(o.matrixWorld).expandByScalar(margin))
      })
    }
    if (boxes.length) list.push({meshes,boxes,first:false})
  }
  const order = eye => {
    for (const l of list) {
      const first = l.boxes.some(b => b.containsPoint(eye))
      if (first === l.first) continue
      l.first = first
      for (const o of l.meshes) o.renderOrder = first ? -1 : 0
    }
  }
  order.list = list
  return order
}
