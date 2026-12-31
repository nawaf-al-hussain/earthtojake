// A sprint that ends in a wall: both palms hit the face, the knees take the
// weight and the chest rides in behind, then she springs off into whatever
// comes next. Against something lower than her shoulders (a car, a rail) the
// palms come down on top of it instead. Drawn only, over the finished pose. A
// stride that stops dead on the deck met something; the motor says how tall.
import { Vector3, Quaternion } from 'three'
import { limbs } from './limbs.js'

const up = new Vector3(0,1,0)
const STAND = .35                 // her centre to the face she stopped at
const FAST = 12, STOPPED = 3
const HOLD = .1, LENGTH = .28
const KERB = .7, SHOULDER = 1.35     // under these: nothing to hit, hands on top
const smooth = (a,b,x) => { const k = Math.min(1,Math.max(0,(x-a)/(b-a))); return k*k*(3-2*k) }

export function slam(root,bones) {
  const bone = name => bones.find(b => b.name === name)
  const waist = bone('spine_01'), head = bone('head'), hip = bone('hip')
  const legs = [['_l',1],['_r',-1]].map(([k,side]) => ({side,
    thigh:bone('upperleg'+k), shin:bone('lowerleg'+k), foot:bone('foot'+k)}))
  const arms = [['_l',1],['_r',-1]].map(([k,side]) => ({side,
    upper:bone('upperarm'+k), fore:bone('lowerarm'+k), hand:bone('hand'+k),
    middle:bone('middle_01'+k)}))
  const touched = [hip,waist,head,...legs.flatMap(l => [l.thigh,l.shin,l.foot]),
    ...arms.flatMap(a => [a.upper,a.fore,a.hand])]
  const was = touched.map(() => new Quaternion())
  const hipWas = new Vector3(), into = new Vector3(), across = new Vector3()
  const a = new Vector3(), aim = new Vector3(), bent = new Vector3(), have = new Vector3(), want = new Vector3()
  const spin = new Quaternion(), parent = new Quaternion()
  const {turn,reachTo} = limbs()
  let age = Infinity, pace = 0, ran = false, top = 9

  return function step(dt,action,speed,reset) {
    const mode = action?.mode
    if (reset) { age = Infinity; pace = 0; ran = false }
    if (ran && pace > FAST && speed < STOPPED && (mode === 'ground' || mode === 'wall') &&
        (action.met ?? 9) > KERB) { age = 0; top = action.met ?? 9 }
    const low = top < SHOULDER
    pace = speed
    ran = mode === 'ground' && !action.move
    // A vault or a jump out of it takes the figure at once.
    if (mode !== 'ground' && mode !== 'wall') age = Infinity
    if (age >= LENGTH) return false
    const weight = smooth(-.03,.03,age+dt)*(1-smooth(HOLD,LENGTH,age))
    age += dt
    root.updateMatrixWorld(true)
    for (let i = 0; i < touched.length; i++) was[i].copy(touched[i].quaternion)
    hipWas.copy(hip.position)
    root.getWorldQuaternion(spin)
    into.set(0,0,1).applyQuaternion(spin).setY(0).normalize()
    across.crossVectors(up,into)
    // The leading foot of the stride would stay in the face: both plant short.
    const marks = legs.map(({foot}) => {
      const mark = foot.getWorldPosition(new Vector3())
      const past = have.copy(mark).sub(root.position).dot(into)-(STAND-.24)
      return mark.addScaledVector(into,-Math.max(0,past))
    })
    const soles = legs.map(({foot}) => foot.getWorldQuaternion(new Quaternion()))
    hip.getWorldPosition(a).addScaledVector(into,-.09)
    a.y -= .16
    hip.position.copy(hip.parent.worldToLocal(a))
    hip.updateMatrixWorld(true)
    turn(waist,spin.setFromAxisAngle(across,.34))
    turn(head,spin.setFromAxisAngle(across,-.42))
    legs.forEach(({side,thigh,shin,foot},i) => {
      bent.copy(into).addScaledVector(across,side*.25)
      reachTo(thigh,shin,foot,marks[i],bent)
      shin.getWorldQuaternion(parent)
      foot.quaternion.copy(parent.invert().multiply(soles[i]))
      foot.updateMatrixWorld(true)
    })
    for (const {side,upper,fore,hand,middle} of arms) {
      upper.getWorldPosition(aim).addScaledVector(across,side*.1)
      aim.y = low ? root.position.y+top+.05 : aim.y+.08
      // Short of a face; a little past the near edge of a top.
      aim.addScaledVector(into,STAND+(low ? .08 : -.06)-have.copy(aim).sub(root.position).dot(into))
      bent.copy(across).multiplyScalar(side).addScaledVector(up,-.6)
      reachTo(upper,fore,hand,aim,bent)
      hand.getWorldPosition(a)
      middle.getWorldPosition(have).sub(a).normalize()
      want.copy(low ? into : up).addScaledVector(low ? up : into,.05).normalize()
      turn(hand,spin.setFromUnitVectors(have,want))
    }
    for (let i = 0; i < touched.length; i++) touched[i].quaternion.slerp(was[i],1-weight)
    hip.position.lerp(hipWas,1-weight)
    root.updateMatrixWorld(true)
    return true
  }
}
