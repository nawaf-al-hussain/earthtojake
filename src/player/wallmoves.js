// Two things she does with a wall: a back tuck off it when she kicks away,
// and a lean against it, one sole up on the brick and arms folded, when she
// is left standing with it at her back. Drawn only, over the finished pose.
import { Vector3, Quaternion } from 'three'
import { limbs } from './limbs.js'

const up = new Vector3(0,1,0)
const TUCK = .56, SETTLE = 2.2
const smooth = (a,b,x) => { const t = Math.min(1,Math.max(0,(x-a)/(b-a))); return t*t*(3-2*t) }

export function wallMoves(root,bones) {
  const bone = name => bones.find(b => b.name === name)
  const hip = bone('hip'), waist = bone('spine_01'), head = bone('head')
  const chain = (names,k) => names.map(n => bone(n+k))
  const legs = [1,-1].map(s => chain(['upperleg','lowerleg','foot'],s > 0 ? '_l' : '_r'))
  const arms = [1,-1].map(s => chain(['upperarm','lowerarm','hand'],s > 0 ? '_l' : '_r'))
  const touched = [hip,waist,head,...legs.flat(),...arms.flat()]
  const was = touched.map(() => new Quaternion()), hipWas = new Vector3()
  const {turn,reachTo} = limbs()
  const ahead = new Vector3(), left = new Vector3(), mark = new Vector3(), bend = new Vector3()
  const origin = new Vector3(), spin = new Quaternion()
  let flip = 0, lean = 0, still = 0, depth = .4

  // A point from `origin`: metres ahead, to her left, and up.
  const at = (f,s,y) => mark.copy(origin)
    .addScaledVector(ahead,f).addScaledVector(left,s).addScaledVector(up,y)
  const way = (f,s,y) => bend.set(0,0,0)
    .addScaledVector(ahead,f).addScaledVector(left,s).addScaledVector(up,y)

  function place(point) {
    hip.position.copy(hip.parent.worldToLocal(point))
    hip.updateMatrixWorld(true)
  }

  return function step(dt,action,reset) {
    if (reset) flip = lean = still = 0
    const kicking = action?.kick != null && action.kick < TUCK
    const resting = action?.mode === 'ground' && !action.move && action.back < .99
    still = resting ? still+dt : 0
    const leaning = still > SETTLE
    if (leaning) depth = action.back
    flip = kicking ? 1 : flip*Math.exp(-16*dt)
    lean += ((leaning ? 1 : 0)-lean)*(1-Math.exp(-(leaning ? 5 : 14)*dt))
    const weight = kicking ? 1 : Math.max(lean,flip)
    if (weight < .002) { lean = flip = 0; return false }
    root.updateMatrixWorld(true)
    for (let i = 0; i < touched.length; i++) was[i].copy(touched[i].quaternion)
    hipWas.copy(hip.position)
    ahead.set(0,0,1).applyQuaternion(root.quaternion)
    left.crossVectors(up,ahead)

    if (kicking) {
      // Knees to the chest, then the whole figure over backwards once.
      const u = Math.min(1,action.kick/TUCK), curl = Math.sin(Math.PI*u)
      hip.getWorldPosition(origin)
      legs.forEach(([thigh,shin,foot],i) => {
        const side = i ? -1 : 1
        foot.getWorldPosition(at(0,0,0)).lerp(at(.14,side*.13,-.34),curl)
        reachTo(thigh,shin,foot,mark,way(1,side*.2,.4))
      })
      turn(hip,spin.setFromAxisAngle(left,-Math.PI*2*smooth(0,1,u)))
    } else if (lean > flip) {
      origin.copy(root.position)
      // The plane of the wall sits `depth` behind her centre.
      const wall = -depth
      place(at(wall+.19,0,.84))
      turn(waist,spin.setFromAxisAngle(left,-.09))
      turn(head,spin.setFromAxisAngle(left,.1))
      // Left sole flat on the brick, right foot planted out in front.
      const [a,b] = legs
      const soles = legs.map(([,,foot]) => foot.getWorldQuaternion(new Quaternion()))
      reachTo(...a,at(wall+.14,.11,.42),way(1,.1,.1))
      reachTo(...b,at(wall+.45,-.1,.09),way(1,-.1,0))
      legs.forEach(([,shin,foot],i) => {
        const world = i ? soles[i] : spin.setFromAxisAngle(left,1.1).multiply(soles[i])
        foot.quaternion.copy(shin.getWorldQuaternion(new Quaternion()).invert().multiply(world))
        foot.updateMatrixWorld(true)
      })
      // Arms folded across the chest.
      arms.forEach(([upper,fore,hand],i) => {
        const side = i ? -1 : 1
        upper.getWorldPosition(origin)
        const high = origin.y-root.position.y
        origin.copy(root.position)
        reachTo(upper,fore,hand,at(wall+.4,-side*.1,high-(i ? .24 : .19)),way(.1,side,-.8))
      })
    }
    if (weight < .999) {
      for (let i = 0; i < touched.length; i++) touched[i].quaternion.slerp(was[i],1-weight)
      hip.position.lerp(hipWas,1-weight)
    }
    root.updateMatrixWorld(true)
    return true
  }
}
