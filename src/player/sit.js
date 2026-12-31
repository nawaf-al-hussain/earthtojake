// Left standing at a drop she sits down on the edge of it: legs over the side,
// swinging by turns, palms on the deck behind her hips, watching the city.
// Drawn only, over the finished pose.
import { Vector3, Quaternion } from 'three'
import { limbs } from './limbs.js'

const up = new Vector3(0,1,0)
const WAIT = 3.5

export function ledgeSit(root,bones) {
  const bone = name => bones.find(b => b.name === name)
  const hip = bone('hip'), waist = bone('spine_01'), head = bone('head')
  const chain = (names,k) => names.map(n => bone(n+k))
  const legs = ['_l','_r'].map(k => chain(['upperleg','lowerleg','foot'],k))
  const arms = ['_l','_r'].map(k => chain(['upperarm','lowerarm','hand'],k))
  const touched = [hip,waist,head,...legs.flat(),...arms.flat()]
  const fingers = ['_l','_r'].map(k => bone('middle_01'+k)), from = new Vector3(), to = new Vector3()
  const was = touched.map(() => new Quaternion()), hipWas = new Vector3()
  const {turn,reachTo} = limbs()
  const ahead = new Vector3(), left = new Vector3(), mark = new Vector3(), bend = new Vector3()
  const spin = new Quaternion()
  let still = 0, weight = 0, age = 0, edge = .5

  const at = (f,s,y) => mark.copy(root.position)
    .addScaledVector(ahead,f).addScaledVector(left,s).addScaledVector(up,y)
  const way = (f,s,y) => bend.set(0,0,0)
    .addScaledVector(ahead,f).addScaledVector(left,s).addScaledVector(up,y)

  return function step(dt,action,reset) {
    if (reset) still = weight = age = 0
    // A wall to lean on wins; a held wind-up is its own crouch.
    const ready = action?.mode === 'ground' && !action.move && !action.windup &&
      action.ledge < .9 && !(action.back < .99)
    still = ready ? still+dt : 0
    const down = still > WAIT
    if (down) edge = action.ledge
    weight += ((down ? 1 : 0)-weight)*(1-Math.exp(-(down ? 4 : 12)*dt))
    if (weight < .002) { weight = age = 0; return false }
    age += dt
    root.updateMatrixWorld(true)
    for (let i = 0; i < touched.length; i++) was[i].copy(touched[i].quaternion)
    hipWas.copy(hip.position)
    ahead.set(0,0,1).applyQuaternion(root.quaternion)
    left.crossVectors(up,ahead)
    at(edge-.13,0,.21)
    hip.position.copy(hip.parent.worldToLocal(mark))
    hip.updateMatrixWorld(true)
    const gaze = .55*Math.sin(age*.55)*Math.min(1,age/3)
    turn(waist,spin.setFromAxisAngle(left,-.2+.012*Math.sin(age*1.7)))
    turn(head,spin.setFromAxisAngle(left,.08))
    turn(head,spin.setFromAxisAngle(up,gaze))
    legs.forEach(([thigh,shin,foot],i) => {
      const side = i ? -1 : 1
      const swing = Math.sin(age*2.1+i*Math.PI)
      reachTo(thigh,shin,foot,at(edge+.2+.09*swing,side*.13,-.27+.025*swing),way(1,side*.1,.6))
    })
    arms.forEach(([upper,fore,hand],i) => {
      const side = i ? -1 : 1
      reachTo(upper,fore,hand,at(edge-.22,side*.27,.06),way(-1,side*.35,.2))
      // Palm down and fingers out behind, not curled into the deck.
      hand.getWorldPosition(from)
      fingers[i].getWorldPosition(to).sub(from).normalize()
      turn(hand,spin.setFromUnitVectors(to,way(-1,side*.5,.12).normalize()))
    })
    if (weight < .999) {
      for (let i = 0; i < touched.length; i++) touched[i].quaternion.slerp(was[i],1-weight)
      hip.position.lerp(hipWas,1-weight)
    }
    root.updateMatrixWorld(true)
    return true
  }
}
