// World-space posing for overlays drawn on a finished figure.
import { Vector3, Quaternion } from 'three'

export function limbs() {
  const a = new Vector3(), b = new Vector3(), c = new Vector3()
  const want = new Vector3(), have = new Vector3(), pole = new Vector3(), elbow = new Vector3()
  const spin = new Quaternion(), world = new Quaternion(), parent = new Quaternion()

  // Turn a bone by a rotation given in the world, and carry its children.
  function turn(bone,q) {
    bone.getWorldQuaternion(world).premultiply(q)
    bone.parent.getWorldQuaternion(parent)
    bone.quaternion.copy(parent.invert().multiply(world))
    bone.updateMatrixWorld(true)
  }
  function point(bone,child,target) {
    bone.getWorldPosition(a)
    child.getWorldPosition(have).sub(a).normalize()
    turn(bone,spin.setFromUnitVectors(have,want.copy(target).sub(a).normalize()))
  }
  // Put the end of a two-bone limb on a mark, the middle joint toward `bend`.
  function reachTo(top,mid,end,mark,bend) {
    top.getWorldPosition(a); mid.getWorldPosition(b); end.getWorldPosition(c)
    const l1 = a.distanceTo(b), l2 = b.distanceTo(c)
    const reach = Math.max(.1,Math.min(l1+l2-.004,mark.distanceTo(a)))
    want.copy(mark).sub(a).normalize()
    pole.copy(bend).addScaledVector(want,-bend.dot(want)).normalize()
    const along = (l1*l1-l2*l2+reach*reach)/(2*reach)
    elbow.copy(a).addScaledVector(want,along)
      .addScaledVector(pole,Math.sqrt(Math.max(0,l1*l1-along*along)))
    point(top,mid,elbow)
    point(mid,end,mark)
  }
  return {turn,reachTo}
}
