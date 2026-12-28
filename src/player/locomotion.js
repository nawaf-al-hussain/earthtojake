// How she carries her weight when the ground run changes: banked into a
// turn, thrown forward off the mark, sat back to stop, and dropped low to
// plant a reversal. The motor snaps to a new heading in a tenth of a second,
// so these follow a slower memory of heading and pace: the body arrives
// after the feet have decided, and that lag is the whole read.
import { sat, smooth, abs, max, min } from './atelier.js'

const clamp = (x, a, b) => max(a, min(b, x))

const wrap = a => Math.atan2(Math.sin(a), Math.cos(a))

export function locomotion() {
  let heading = 0, pace = 0
  return function step(yaw, speed, dt, reset) {
    if (reset) { heading = yaw; pace = speed }
    heading = wrap(heading+wrap(yaw-heading)*(1-Math.exp(-4.5*dt)))
    pace += (speed-pace)*(1-Math.exp(-4.5*dt))
    const lag = wrap(yaw-heading), moving = smooth(.6, 6, Math.max(speed, pace))
    const surge = speed-pace
    const drive = sat(surge/3.2), brake = sat(-surge/3.2)
    const pivot = smooth(1.1, 2.4, abs(lag))*moving
    return {
      // roll: negative into a turn toward positive yaw, as `steer` leans
      bank: -clamp(lag*.6, -.42, .42)*moving*(1-.6*pivot),
      // the hips trail the new heading while the head already has it
      twist: -clamp(lag*.3, -.4, .4)*(.35+.65*moving),
      pitch: .27*drive - .38*brake + .2*pivot,
      dip: .05*drive + .09*brake + .13*pivot,
      flare: Math.max(.45*brake, .7*pivot),
      drive, brake, pivot,
      // Stopping or reversing out of a real run, one foot reaches out to
      // brace and the other trails. A walk never does.
      plant: Math.max(brake,pivot)*smooth(4,7,pace)*smooth(.3,.9,Math.max(brake,pivot))
    }
  }
}
