// A stride, an arm swing or a slide reaching at a face the body has not met
// yet: the foot or hand stops on the brick instead of passing through it. Drawn only.
import { Vector3, Quaternion } from 'three'
import { limbs } from './limbs.js'

// Each limb, and how far its flesh stands in front of the last two joints.
const LIMBS = [
  ...[['_l',1],['_r',-1]].map(([k,side]) => ({side,names:['upperleg','lowerleg','foot','ball'].map(n => n+k),pad:.09})),
  ...[['_l',1],['_r',-1]].map(([k,side]) => ({side,names:['upperarm','lowerarm','hand','middle_03'].map(n => n+k),pad:.04}))]
const UP = new Vector3(0,1,0)

export function clear(root,bones) {
  const bone = name => bones.find(b => b.name === name)
  const limb = LIMBS.map(({names,pad,side}) => ({pad,side,joints:names.map(n => bone(n))}))
  const {reachTo} = limbs()
  const ahead = new Vector3(), at = new Vector3(), mark = new Vector3(), bend = new Vector3()
  const end = new Vector3(), held = new Quaternion(), parent = new Quaternion()

  return function step(action) {
    const room = action?.mode === 'ground' ? action.room : undefined
    if (!(room < 1.2)) return false
    root.updateMatrixWorld(true)
    ahead.set(0,0,1).applyQuaternion(root.quaternion)
    let moved = false
    for (const {pad,side,joints:[top,mid,tip,last]} of limb) {
      last.getWorldPosition(at); tip.getWorldPosition(mark)
      const reach = Math.max(at.sub(root.position).dot(ahead),
        end.copy(mark).sub(root.position).dot(ahead))+pad
      if (reach <= room) continue
      // Keep the joint bending the way the pose had it.
      top.getWorldPosition(at)
      mid.getWorldPosition(bend).sub(end.copy(at).add(mark).multiplyScalar(.5))
      tip.getWorldQuaternion(held)
      mark.addScaledVector(ahead,room-reach)
      reachTo(top,mid,tip,mark,bend)
      // A folded knee or elbow must not go through in its place.
      if (mid.getWorldPosition(at).sub(root.position).dot(ahead)+.09 > room)
        // So it splays out to its own side instead, clear of the face.
        reachTo(top,mid,tip,mark,
          bend.crossVectors(UP,ahead).multiplyScalar(side*2).add(UP))
      mid.getWorldQuaternion(parent)
      tip.quaternion.copy(parent.invert().multiply(held))
      tip.updateMatrixWorld(true)
      moved = true
    }
    return moved
  }
}
