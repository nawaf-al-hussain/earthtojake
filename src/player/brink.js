// Standing at a drop. Arrive in a hurry and she fights for her balance, arms
// wheeling; then, or if she only strolled up, she sets a foot toward the lip
// and peers over with her weight kept back. Drawn only, over the finished
// pose, like the brace.
import { Vector3, Quaternion } from 'three'
import { limbs } from './limbs.js'

const up = new Vector3(0,1,0)
const HURRY = 5, TEETER = 1.15, SETTLE = .45
const smooth = (a,b,x) => { const k = Math.min(1,Math.max(0,(x-a)/(b-a))); return k*k*(3-2*k) }

export function brink(root,bones) {
  const bone = name => bones.find(b => b.name === name)
  const waist = bone('spine_01'), head = bone('head'), hip = bone('hip')
  const legs = [['_l',1],['_r',-1]].map(([k,side]) => ({side,
    thigh:bone('upperleg'+k), shin:bone('lowerleg'+k), foot:bone('foot'+k)}))
  const arms = [['_l',1],['_r',-1]].map(([k,side]) => ({side,
    upper:bone('upperarm'+k), fore:bone('lowerarm'+k), hand:bone('hand'+k)}))
  const touched = [hip,waist,head,...legs.flatMap(l => [l.thigh,l.shin,l.foot]),
    ...arms.flatMap(a => [a.upper,a.fore,a.hand])]
  const was = touched.map(() => new Quaternion())
  const hipWas = new Vector3(), ahead = new Vector3(), across = new Vector3()
  const a = new Vector3(), aim = new Vector3(), bent = new Vector3()
  const spin = new Quaternion(), parent = new Quaternion()
  const {turn,reachTo} = limbs()
  let weight = 0, age = 0, pace = 0, hurried = false, gap = 0

  return function step(dt,action,speed,reset) {
    const on = action?.mode === 'ground' && action.brink > 0
    if (reset) weight = age = pace = 0
    // What she was doing a moment ago: the motor stops her before the lip.
    pace = Math.max(speed,pace-dt*9)
    if (on && !weight) { hurried = pace > HURRY; age = 0; gap = action.brink }
    weight += ((on ? 1 : 0)-weight)*(1-Math.exp(-(on ? 11 : 20)*dt))
    if (weight < .002) { weight = age = 0; return false }
    age += dt
    root.updateMatrixWorld(true)
    for (let i = 0; i < touched.length; i++) was[i].copy(touched[i].quaternion)
    hipWas.copy(hip.position)
    root.getWorldQuaternion(spin)
    ahead.set(0,0,1).applyQuaternion(spin).setY(0).normalize()
    across.crossVectors(up,ahead)   // her left
    // 1 while she is catching her balance, easing to 0 as she has it.
    const flail = hurried ? 1-smooth(TEETER*.55,TEETER,age) : 0
    const peer = smooth(hurried ? TEETER*.7 : SETTLE,(hurried ? TEETER*.7 : SETTLE)+.7,age)
    const sway = Math.sin(age*10.5)*flail
    // One foot goes toward the lip only if there is deck to take it.
    const reach = Math.min(.26,Math.max(0,gap-.22))*peer
    const marks = legs.map(({side,foot}) => foot.getWorldPosition(new Vector3())
      .addScaledVector(ahead,side > 0 ? reach : -.1*peer))
    const soles = legs.map(({foot}) => foot.getWorldQuaternion(new Quaternion()))
    hip.getWorldPosition(a).addScaledVector(ahead,-.09*flail-.05*sway-.07*peer)
    a.y -= .05*flail+.09*peer
    hip.position.copy(hip.parent.worldToLocal(a))
    hip.updateMatrixWorld(true)
    // Positive about her left axis is forward and down.
    turn(waist,spin.setFromAxisAngle(across,.3*sway-.12*flail+.27*peer))
    turn(head,spin.setFromAxisAngle(across,-.14*sway+.2*flail+.3*peer))
    turn(head,spin.setFromAxisAngle(up,.22*Math.sin(age*1.3)*peer))
    legs.forEach(({side,thigh,shin,foot},i) => {
      bent.copy(ahead).addScaledVector(across,side*.14)
      reachTo(thigh,shin,foot,marks[i],bent)
      shin.getWorldQuaternion(parent)
      foot.quaternion.copy(parent.invert().multiply(soles[i]))
      foot.updateMatrixWorld(true)
    })
    for (const {side,upper,fore,hand} of arms) {
      upper.getWorldPosition(a)
      // Wheeling out to the sides, the two a half turn apart...
      const turnAt = age*11+(side > 0 ? 0 : Math.PI)
      aim.copy(a).addScaledVector(across,side*.43).addScaledVector(ahead,.24*Math.cos(turnAt))
      aim.y += .06+.24*Math.sin(turnAt)
      // ...and afterward held a little back and wide as a counterweight.
      bent.copy(a).addScaledVector(across,side*.24).addScaledVector(ahead,-.17)
      bent.y -= .4
      aim.lerp(bent,1-flail)
      bent.copy(ahead).multiplyScalar(-1).addScaledVector(up,-.5).addScaledVector(across,side*.4)
      reachTo(upper,fore,hand,aim,bent)
    }
    if (weight < .999) {
      for (let i = 0; i < touched.length; i++) touched[i].quaternion.slerp(was[i],1-weight)
      hip.position.lerp(hipWas,1-weight)
    }
    root.updateMatrixWorld(true)
    return true
  }
}
