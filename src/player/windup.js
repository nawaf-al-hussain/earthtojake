import { Quaternion } from 'three'
import { X, Y, Z, PI, sin, cos, min, max, smooth, mix } from './atelier.js'

const turn=(axis,a)=>new Quaternion().setFromAxisAngle(axis,a)

// Let the eyes lead the inhale, then drop the hips while the wrists
// finish their backswing. Keep breathing through a long hold. Arriving
// `down`, pulled onto a perch, she is in the crouch already: there is no
// breath in and no rise before it. A perch takes one of two shapes,
// picked by the seeded variation the arrival drew: the gargoyle leans on
// its hands, the rest sits back on its heels and watches the street.
const DOWN=.46
export function windup() {
  let age=0, release=0, lead, take=0
  const pose={}
  return (dt,reset,held,running,front,down=false,vary=.5)=>{
    if(reset)age=release=0
    if(held) {
      if(!age) {
        lead=front
        if(down)age=DOWN
        take=down ? Math.floor(vary*1.999)%2 : 0
      }
      age+=dt
      release=max(0,release-dt/.19)
    } else if(age) {
      release=min(1,release+dt/(running ? .146 : .346))
    }
    if(!age)return null
    const weight=1-smooth(0,1,release)
    const lift=smooth(0,.145,age)-smooth(.145,.294,age)
    const dip=smooth(.104,.453,age)
    const settle=smooth(.462,.751,age)
    const pulse=.69*sin(4.06*age-1.34)+.31*sin(6.21*age+.55)
    // Held down on a perch the crouch keeps its depth and fold: only a
    // slow breath moves them. A wind-up lets the settle carry them back
    // up, ready to spend.
    const press=weight*(dip-(down ? .026+.009*pulse : settle*(.117-.036*pulse)))
    const fold=weight*(smooth(.139,.487,age)-(down ? 0 : settle*(.094-.04*pulse)))
    const focus=weight*smooth(.004,.217,age)
    Object.assign(pose,{age,weight,lead,lift:lift*weight,press,fold,focus,pulse,down,take})
    if(release===1)age=0
    return pose
  }
}

export function setWeight({lead,lift,press,fold,focus,pulse,down,take=0},center,hip,sight) {
  // A perch is square: no lead weight-shift while held down.
  const lean=down ? 0 : lead
  center.x=mix(center.x,lean*(.012+.012*pulse),press)
  // On a perch the gargoyle folds: the hips sink low over the heels and
  // the torso rolls forward over the solved plant — the pelvis folds with
  // the chest instead of kinking past it, and the eyes come down to the
  // street. The rest take holds the same depth in the hips under a
  // prouder torso, the weight back over the heels and the eyes partway up
  // along the street it watches.
  center.y+=.002*lift-.31*press-(down ? (take ? .3 : .355)*press : 0)
  center.z+=.016*lift-.177*press*(down ? .3 : 1)+.032*fold
    +(down ? (take ? .012 : .115)*press : 0)
  hip.slerp(turn(X,.449+(down ? (take ? .42 : .35) : 0)).multiply(turn(Y,-lean*.154)).multiply(turn(Z,-lean*.069)),press)
  sight.pitch=mix(sight.pitch,(down ? (take ? .34 : .1) : .156)+.014*pulse+.086*lift,focus)
  sight.yaw=mix(sight.yaw,lean*(.047-.021*pulse)+(down&&take ? .19 : 0),focus)
  sight.eyes[0]=mix(sight.eyes[0],-.043*lead,focus)
  sight.eyes[1]=mix(sight.eyes[1],.257+.163*lift,focus)
  sight.eyes[3]=mix(sight.eyes[3],-.71+.38*lift,focus)
}

// The arm on the same side as the forward knee opens high. The other
// elbow stays soft, ready to drive up past the ribcage on takeoff.
export function sweep(pose,side,chest,clavicle,upper,fore,wrist) {
  const {age,weight,lead,pulse}=pose
  const high=side===lead
  const t=age-(high ? 0 : .047)
  const raise=smooth(0,.172,t)-smooth(.172,.347,t)
  const pull=smooth(.16,.46,t)-.104*smooth(.49,.81,t)
  const flick=smooth(.22,.515,t)-smooth(.515,.704,t)
  const swing=-.151+.317*raise-(high ? .951 : .596)*pull+.043*pulse
  const width=.31+.08*raise+(high ? .305 : .563)*pull+.04*cos(4.8*t+side)
  const flex=.39+.32*raise-(high ? .19 : -.199)*pull+.134*flick
  const axis=chest.clone().multiply(turn(X,-swing)).multiply(turn(Z,side*width))
    .multiply(turn(Y,-side*(.154+.139*pull)))
  const elbow=axis.clone().multiply(turn(X,-flex))
  const hand=elbow.clone().multiply(turn(Y,-side*(.123+.39*pull)))
    .multiply(turn(X,.09+.166*flick+.094*raise)).multiply(turn(Z,-side*.187*pull))
  const level=turn(Z,-side*PI*.25)
  const rest=turn(X,.436).multiply(level)
  const reach=weight*smooth(.013,.194,t)
  clavicle.slerp(chest.clone().multiply(turn(Y,side*(.166*pull-.126*raise)))
    .multiply(turn(Z,side*(.11*pull-.033))),reach)
  upper.slerp(axis.multiply(level),reach)
  fore.slerp(elbow.multiply(rest),reach)
  wrist.slerp(hand.multiply(rest),reach)
  return weight*(smooth(.13,.481,t)-.23*smooth(.519,.755,t))
}
