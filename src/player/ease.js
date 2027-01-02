import * as T from 'three'

// Ease the drawing over a jump.
//
// The solvers draw each state from nothing, and the motor turns her a quarter
// turn in one tick when she meets a wall. Either way a limb or the whole body
// arrives somewhere else between two frames. This watches the pose the solvers
// ask for. While a joint moves as it was already moving it is left alone; when
// it jumps, the drawing starts from where it was and closes on the new pose.
// Flips and strides are continuous, so they never trip it.
//
// Draw-only: restore() hands the solvers their own pose back before they run.

const BODY = /^(hip|spine|neck|head|clavicle|upperarm|lowerarm|hand|upperleg|lowerleg|foot|ball)/
const LEGS = /^(upperleg|lowerleg|foot|ball)/
const JUMP = .22          // rad in one tick, over what the joint was doing
const SHIFT = .09        // m in one tick, the hips
const SPAN = .15         // s to arrive
const PLANT = .09        // the legs arrive sooner: they have ground to meet

export function ease(root,bones) {
  const joints = bones.filter(b => BODY.test(b.name)).map(bone => ({
    bone, hips: bone.name === 'hip', span: LEGS.test(bone.name) ? PLANT : SPAN,
    want: new T.Quaternion(), last: new T.Quaternion(), shown: new T.Quaternion(),
    off: new T.Quaternion(), local: new T.Quaternion(), age: Infinity, rate: 0
  }))
  const hip = joints.find(j => j.hips)
  const at = new T.Vector3(), lastAt = new T.Vector3(), shownAt = new T.Vector3()
  const offAt = new T.Vector3(), localAt = new T.Vector3()
  const frame = new T.Quaternion(), still = new T.Quaternion()
  let ready = false, drawn = false, age = Infinity, state

  function restore() {
    if (!drawn) return
    for (const j of joints) j.bone.quaternion.copy(j.local)
    hip.bone.position.copy(localAt)
    drawn = false
  }

  // The hips are followed in the world, so a turn of the root is theirs too.
  function read(j) {
    if (j.hips) j.bone.getWorldQuaternion(j.want)
    else j.want.copy(j.bone.quaternion)
  }

  const fade = u => 1 - u*u*(3 - 2*u)

  // `key` names the state being drawn. A change of it is eased even when no
  // single joint moved far: along an arm the small steps add up at the hand.
  function apply(dt,reset,off,key,soft=false) {
    const turned = key !== state
    state = key
    root.updateMatrixWorld(true)
    if (reset || !(dt > 0) || !ready || (off && !soft)) {
      for (const j of joints) {
        read(j)
        j.last.copy(j.want); j.shown.copy(j.want); j.age = Infinity; j.rate = 0
      }
      lastAt.copy(hip.bone.position); shownAt.copy(lastAt); age = Infinity
      ready = true
      return false
    }
    // A longer tick moves further without having jumped.
    const beat = Math.max(1,dt*60)
    at.copy(hip.bone.position)
    // Switched off softly (the sprint's wall run): nothing new is eased,
    // but an ease already under way finishes its span instead of snapping
    // a held joint to the solver's pose in one tick — the walk below runs
    // with its two triggers closed. A dance or a vault is switched off
    // hard (the reset above): those take the solver's pose at once, exactly.
    if (!off && (turned || at.distanceTo(lastAt) > SHIFT*beat)) { offAt.copy(shownAt).sub(at); age = 0 }
    lastAt.copy(at)
    let any = false
    localAt.copy(at)
    age += dt
    if (age < SPAN) { at.addScaledVector(offAt,fade(age/SPAN)); any = true }
    shownAt.copy(at)

    // Hips first: the joints are in their own frames, the hips in the world's.
    for (const j of joints) {
      read(j)
      const step = j.want.angleTo(j.last)
      // The new offset is measured from the solver's own previous pose,
      // not from the shown one: a limb that trips the ease on every tick
      // (a crawl's hand at speed, a sprint's knee) would otherwise fold
      // its own lag into each new offset and fall tens of degrees behind
      // the drawing, to snap forward the moment the easing stops.
      if (!off && (turned || step > JUMP*beat && step - j.rate > JUMP*beat*.66)) {
        j.off.copy(j.last).multiply(still.copy(j.want).invert())
        j.age = 0
      } else j.rate = off ? 0 : step
      j.last.copy(j.want)
      j.age += dt
      j.local.copy(j.bone.quaternion)
      j.shown.copy(j.want)
      if (j.age < j.span) {
        still.identity().slerp(j.off,fade(j.age/j.span))
        j.shown.premultiply(still)
        any = true
      }
    }
    if (!any) return false
    hip.bone.position.copy(shownAt)
    for (const j of joints) {
      if (!(j.age < j.span)) continue
      if (j.hips) j.bone.quaternion.copy(j.bone.parent.getWorldQuaternion(frame).invert()).multiply(j.shown)
      else j.bone.quaternion.copy(j.shown)
    }
    drawn = true
    root.updateMatrixWorld(true)
    return true
  }

  return {apply,restore}
}
