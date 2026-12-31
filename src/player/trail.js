// Strolling close beside a wall, the near hand goes out to it and drifts along,
// palm to the brick, fingers up and leading. Drawn only, over the finished
// pose: the motor already says how far the face on each side is.
import { Vector3, Quaternion } from 'three'
import { limbs } from './limbs.js'

const up = new Vector3(0,1,0)
const NEAR = .3, FAR = .68        // her centre to the face
const SLOW = .5, FAST = 4.5       // a walk, not a run

export function trail(root,bones) {
  const bone = name => bones.find(b => b.name === name)
  const arms = [['_l',1],['_r',-1]].map(([k,side]) => ({side, weight:0, reach:FAR,
    upper:bone('upperarm'+k), fore:bone('lowerarm'+k), hand:bone('hand'+k),
    middle:bone('middle_01'+k), was:[new Quaternion(),new Quaternion(),new Quaternion()]}))
  const ahead = new Vector3(), across = new Vector3(), out = new Vector3()
  const a = new Vector3(), aim = new Vector3(), bent = new Vector3(), have = new Vector3(), want = new Vector3()
  const spin = new Quaternion()
  const {turn,reachTo} = limbs()
  let age = 0, strolling = 0

  return function step(dt,action,speed,reset) {
    const walking = action?.mode === 'ground' && !action.move && speed > SLOW && speed < FAST
    // Held a moment: getting up to a run passes through a walk.
    strolling = walking && !reset ? strolling+dt : 0
    // One hand only: the nearer face.
    let pick = null, best = FAR
    if (strolling > .35) for (const arm of arms) {
      const d = (arm.side > 0 ? action.left : action.right) ?? 9
      if (d > NEAR && d < best) { best = d; pick = arm }
    }
    let drawn = false
    age += dt
    for (const arm of arms) {
      if (reset) arm.weight = 0
      const on = arm === pick
      if (on) arm.reach = best
      // Reaching out takes a moment; pulling in is quicker.
      arm.weight += ((on ? 1 : 0)-arm.weight)*(1-Math.exp(-(on ? 5 : 11)*dt))
      if (arm.weight < .004) { arm.weight = 0; continue }
      const {side,upper,fore,hand,middle,was,weight} = arm
      root.updateMatrixWorld(true)
      was[0].copy(upper.quaternion); was[1].copy(fore.quaternion); was[2].copy(hand.quaternion)
      root.getWorldQuaternion(spin)
      ahead.set(0,0,1).applyQuaternion(spin).setY(0).normalize()
      across.crossVectors(up,ahead)          // her left
      out.copy(across).multiplyScalar(side)  // toward that face
      // Wrist a palm short of the face, a little ahead of and below the shoulder.
      upper.getWorldPosition(aim)
      aim.y -= .16-.015*Math.sin(age*5)
      aim.addScaledVector(ahead,.14)
      aim.addScaledVector(out,arm.reach-.05-have.copy(aim).sub(root.position).dot(out))
      bent.copy(up).multiplyScalar(-1).addScaledVector(ahead,-.4)
      reachTo(upper,fore,hand,aim,bent)
      // Fingers up and forward along the brick.
      hand.getWorldPosition(a)
      middle.getWorldPosition(have).sub(a).normalize()
      want.copy(ahead).multiplyScalar(.6).addScaledVector(up,.8).normalize()
      turn(hand,spin.setFromUnitVectors(have,want))
      upper.quaternion.slerp(was[0],1-weight)
      fore.quaternion.slerp(was[1],1-weight)
      hand.quaternion.slerp(was[2],1-weight)
      root.updateMatrixWorld(true)
      drawn = true
    }
    return drawn
  }
}
