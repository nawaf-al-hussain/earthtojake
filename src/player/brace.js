// Pushing on a face she cannot get up: she sets both palms on it and leans her
// weight in, instead of standing to attention against the brick. Drawn only,
// over the finished pose, so it shares nothing with the gait solvers.
import { Vector3, Quaternion } from 'three'

// The motor holds her centre this far off a face she walks into.
const STAND = .35
const up = new Vector3(0,1,0)

export function brace(root,bones) {
  const bone = name => bones.find(b => b.name === name)
  const waist = bone('spine_01'), head = bone('head'), hip = bone('hip')
  // The left foot leads; the right steps back to drive.
  const legs = [['_l',1,-.02],['_r',-1,.36]].map(([k,side,back]) => ({side,back,
    thigh:bone('upperleg'+k), shin:bone('lowerleg'+k), foot:bone('foot'+k)}))
  const arms = [['_l',1],['_r',-1]].map(([k,side]) => ({side,
    upper:bone('upperarm'+k), fore:bone('lowerarm'+k), hand:bone('hand'+k),
    middle:bone('middle_01'+k), index:bone('index_01'+k), pinky:bone('pinky_01'+k)}))
  const touched = [hip,waist,head,...legs.flatMap(l => [l.thigh,l.shin,l.foot]),
    ...arms.flatMap(a => [a.upper,a.fore,a.hand])]
  const was = touched.map(() => new Quaternion())
  const n = new Vector3(), across = new Vector3(), into = new Vector3(), axis = new Vector3()
  const a = new Vector3(), b = new Vector3(), c = new Vector3(), aim = new Vector3()
  const bent = new Vector3(), pole = new Vector3(), elbow = new Vector3(), want = new Vector3(), have = new Vector3()
  const hipWas = new Vector3()
  const spin = new Quaternion(), world = new Quaternion(), parent = new Quaternion()
  let weight = 0, age = 0

  // Turn a bone by a rotation given in the world, and carry its children.
  function turn(b,q) {
    b.getWorldQuaternion(world).premultiply(q)
    b.parent.getWorldQuaternion(parent)
    b.quaternion.copy(parent.invert().multiply(world))
    b.updateMatrixWorld(true)
  }
  function point(b,child,target) {
    b.getWorldPosition(a)
    child.getWorldPosition(have).sub(a).normalize()
    turn(b,spin.setFromUnitVectors(have,want.copy(target).sub(a).normalize()))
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

  return function step(dt,action,reset) {
    const face = action?.mode === 'ground' ? action.brace : null
    if (reset) weight = age = 0
    weight += ((face ? 1 : 0)-weight)*(1-Math.exp(-(face ? 9 : 18)*dt))
    if (face) n.set(face.x,0,face.z).normalize()
    if (weight < .002) { weight = age = 0; return false }
    age += dt
    root.updateMatrixWorld(true)
    for (let i = 0; i < touched.length; i++) was[i].copy(touched[i].quaternion)
    hipWas.copy(hip.position)
    into.copy(n).negate()
    across.crossVectors(up,into)   // her left, facing the face
    // A slow shove: the chest works toward the brick and eases off again.
    const shove = .5-.5*Math.cos(age*2.6)
    axis.crossVectors(up,into)
    // Feet first: read where they stand before the hips leave them.
    const marks = legs.map(({foot,back}) => foot.getWorldPosition(new Vector3()).addScaledVector(n,back))
    const soles = legs.map(({foot}) => foot.getWorldQuaternion(new Quaternion()))
    hip.getWorldPosition(a).addScaledVector(n,.15+.02*(1-shove))
    a.y -= .07
    hip.position.copy(hip.parent.worldToLocal(a))
    hip.updateMatrixWorld(true)
    turn(waist,spin.setFromAxisAngle(axis,.34+.07*shove))
    turn(head,spin.setFromAxisAngle(axis,-.27-.05*shove))
    legs.forEach(({side,thigh,shin,foot},i) => {
      bent.copy(into).addScaledVector(across,side*.12)
      reachTo(thigh,shin,foot,marks[i],bent)
      shin.getWorldQuaternion(parent)
      foot.quaternion.copy(parent.invert().multiply(soles[i]))
      foot.updateMatrixWorld(true)
    })
    // Distance from the face's plane to her centre, then out from it.
    const origin = root.position
    for (const {side,upper,fore,hand,middle,index,pinky} of arms) {
      // Wrists a palm's depth off the face, just under the shoulders.
      upper.getWorldPosition(aim).addScaledVector(across,side*.05)
      aim.y -= .06
      aim.addScaledVector(n,.05-STAND-b.copy(aim).sub(origin).dot(n))
      bent.copy(across).multiplyScalar(side*.8).addScaledVector(up,-1)
      reachTo(upper,fore,hand,aim,bent)
      // Fingers up the wall, then roll the palm flat with the thumb inward.
      hand.getWorldPosition(a)
      middle.getWorldPosition(have).sub(a).normalize()
      want.copy(up).addScaledVector(into,.06).normalize()
      turn(hand,spin.setFromUnitVectors(have,want))
      pinky.getWorldPosition(have); index.getWorldPosition(b)
      have.sub(b).addScaledVector(want,-have.dot(want)).normalize()
      b.copy(across).multiplyScalar(side)
      b.addScaledVector(want,-b.dot(want)).normalize()
      turn(hand,spin.setFromUnitVectors(have,b))
    }
    if (weight < .999) {
      for (let i = 0; i < touched.length; i++) touched[i].quaternion.slerp(was[i],1-weight)
      hip.position.lerp(hipWas,1-weight)
    }
    root.updateMatrixWorld(true)
    return true
  }
}
