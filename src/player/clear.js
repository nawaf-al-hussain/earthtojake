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
  const hips = bone('hip'), seat = ['hip','upperleg_l','upperleg_r'].map(bone)
  const {reachTo} = limbs()
  const ahead = new Vector3(), at = new Vector3(), mark = new Vector3(), bend = new Vector3()
  const end = new Vector3(), across = new Vector3(), rel = new Vector3(), held = new Quaternion(), parent = new Quaternion()

  return function step(action) {
    if (action?.mode !== 'ground') return false
    const room = action.room ?? 9, left = action.left ?? 9, right = action.right ?? 9
    if (!(room < 1.2 || left < .75 || right < .75)) return false
    root.updateMatrixWorld(true)
    ahead.set(0,0,1).applyQuaternion(root.quaternion)
    across.crossVectors(UP,ahead)
    const slant = action.slant || 0
    // How far a point stands past the face, which may slope across her.
    const past = p => { rel.copy(p).sub(root.position)
      return rel.dot(ahead)-slant*rel.dot(across)-room }
    let moved = false
    // Seated low against a slope, the pelvis itself can be in the brick.
    let sunk = 0
    for (const joint of seat) sunk = Math.max(sunk,past(joint.getWorldPosition(at))+.16)
    if (sunk > 0) {
      hips.getWorldPosition(at).addScaledVector(ahead,-sunk)
      hips.position.copy(hips.parent.worldToLocal(at))
      hips.updateMatrixWorld(true)
      moved = true
    }
    for (const {pad,side,joints:[top,mid,tip,last]} of limb) {
      last.getWorldPosition(at); tip.getWorldPosition(mark)
      // The knee or elbow counts too: it can lead while the end trails.
      const over = Math.max(past(at),past(mark),past(mid.getWorldPosition(end)))+pad
      if (over <= 0) continue
      // Keep the joint bending the way the pose had it.
      top.getWorldPosition(at)
      mid.getWorldPosition(bend).sub(end.copy(at).add(mark).multiplyScalar(.5))
      tip.getWorldQuaternion(held)
      mark.addScaledVector(ahead,-over)
      reachTo(top,mid,tip,mark,bend)
      // A folded knee or elbow must not go through in its place.
      if (past(mid.getWorldPosition(at))+.09 > 0)
        // Away from the nearer side of a slope, else out to its own side.
        reachTo(top,mid,tip,mark,bend.crossVectors(UP,ahead)
          .multiplyScalar(2*(Math.abs(slant) > .2 ? Math.sign(slant) : side)).add(UP))
      mid.getWorldQuaternion(parent)
      tip.quaternion.copy(parent.invert().multiply(held))
      tip.updateMatrixWorld(true)
      moved = true
    }
    // A face alongside: hips, legs and arms are all held inside it.
    for (const edge of [left,right]) {
      if (edge >= .75) continue
      const way = edge === left ? 1 : -1
      let deep = 0
      for (const joint of seat)
        deep = Math.max(deep,rel.copy(joint.getWorldPosition(at)).sub(root.position).dot(across)*way+.16-edge)
      if (deep <= 0) continue
      hips.getWorldPosition(at).addScaledVector(across,-way*deep)
      hips.position.copy(hips.parent.worldToLocal(at))
      hips.updateMatrixWorld(true)
      moved = true
    }
    for (const {pad,side,joints:[top,mid,tip,last]} of limb) {
      const edge = side > 0 ? left : right
      if (edge >= .75) continue
      const out = p => rel.copy(p).sub(root.position).dot(across)*side
      const over = Math.max(out(last.getWorldPosition(at)),out(tip.getWorldPosition(mark)),
        out(mid.getWorldPosition(end)))+pad-edge
      if (over <= 0) continue
      tip.getWorldQuaternion(held)
      mark.addScaledVector(across,-side*over)
      // The elbow drops in by her ribs; a knee folds up and away from the face.
      const leg = top.name.startsWith('upperleg')
      reachTo(top,mid,tip,mark,leg
        ? bend.copy(UP).addScaledVector(across,-side*.6).addScaledVector(ahead,.4)
        : bend.copy(UP).multiplyScalar(-1).addScaledVector(ahead,-.5))
      mid.getWorldQuaternion(parent)
      tip.quaternion.copy(parent.invert().multiply(held))
      tip.updateMatrixWorld(true)
      moved = true
    }
    return moved
  }
}
