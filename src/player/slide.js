// The slide: hips to the deck, the left leg shot out ahead, the right folded
// under, her trailing hand skimming the ground. Drawn over the finished pose.
import { Vector3, Quaternion } from 'three'
import { limbs } from './limbs.js'

const up = new Vector3(0,1,0)

export function slide(root,bones) {
  const bone = name => bones.find(b => b.name === name)
  const hip = bone('hip'), waist = bone('spine_01'), head = bone('head')
  const chain = (names,k) => names.map(n => bone(n+k))
  const legL = chain(['upperleg','lowerleg','foot'],'_l'), legR = chain(['upperleg','lowerleg','foot'],'_r')
  const armL = chain(['upperarm','lowerarm','hand'],'_l'), armR = chain(['upperarm','lowerarm','hand'],'_r')
  const touched = [hip,waist,head,...legL,...legR,...armL,...armR]
  const was = touched.map(() => new Quaternion()), hipWas = new Vector3()
  const {turn,reachTo} = limbs()
  const ahead = new Vector3(), left = new Vector3(), mark = new Vector3(), bend = new Vector3()
  const spin = new Quaternion()
  // Slides take turns: the leg-out one, then down on both knees.
  let weight = 0, taken = 1, was_on = false

  // A point by her root: metres ahead, to her left, and up.
  const at = (f,s,y) => mark.copy(root.position)
    .addScaledVector(ahead,f).addScaledVector(left,s).addScaledVector(up,y)
  const way = (f,s,y) => bend.set(0,0,0)
    .addScaledVector(ahead,f).addScaledVector(left,s).addScaledVector(up,y)

  // Down on both knees, shins trailing, chest thrown back and arms wide.
  function knees() {
    at(-.02,0,.49)
    hip.position.copy(hip.parent.worldToLocal(mark))
    hip.updateMatrixWorld(true)
    // Tip the whole trunk from the pelvis, so the back stays long.
    turn(hip,spin.setFromAxisAngle(left,-.62))
    turn(waist,spin.setFromAxisAngle(left,-.16))
    turn(head,spin.setFromAxisAngle(left,.6))
    reachTo(...legL,at(-.36,.2,.21),way(1,.15,-.6))
    reachTo(...legR,at(-.36,-.2,.21),way(1,-.15,-.6))
    reachTo(...armL,at(-.34,.58,.4),way(-.6,.3,-1))
    reachTo(...armR,at(-.34,-.58,.4),way(-.6,-.3,-1))
  }

  return function step(dt,action,reset) {
    const on = action?.mode === 'ground' && action.move === 'slide'
    if (reset) { weight = 0; taken = 1; was_on = false }
    if (on && !was_on) taken = 1-taken
    was_on = on
    weight += ((on ? 1 : 0)-weight)*(1-Math.exp(-(on ? 22 : 14)*dt))
    if (weight < .002) { weight = 0; return false }
    root.updateMatrixWorld(true)
    for (let i = 0; i < touched.length; i++) was[i].copy(touched[i].quaternion)
    hipWas.copy(hip.position)
    ahead.set(0,0,1).applyQuaternion(root.quaternion)
    left.crossVectors(up,ahead)
    if (taken) knees()
    else {
      at(-.08,0,.3)
      hip.position.copy(hip.parent.worldToLocal(mark))
      hip.updateMatrixWorld(true)
      // Back off the knees, chin kept up to see where she is going.
      turn(waist,spin.setFromAxisAngle(left,-.72))
      turn(head,spin.setFromAxisAngle(left,.56))
      reachTo(...legL,at(.74,.1,.19),way(0,0,1))
      reachTo(...legR,at(.16,-.2,.17),way(.5,-1,.2))
      reachTo(...armR,at(-.36,-.34,.06),way(-1,-.4,.3))
      reachTo(...armL,at(.3,.38,.66),way(-.4,.6,-1))
    }
    if (weight < .999) {
      for (let i = 0; i < touched.length; i++) touched[i].quaternion.slerp(was[i],1-weight)
      hip.position.lerp(hipWas,1-weight)
    }
    root.updateMatrixWorld(true)
    return true
  }
}
