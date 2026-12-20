// How the figure flies in the course maker: no weight, through walls, along
// the view. Forward goes where the view looks, up and down included; back
// the other way; the sides stay level. Boost builds up while it is held,
// as a sprint does, and eases off when let go. Plain numbers and a few
// vectors, so it can be tested alone.
import { Vector3, MathUtils } from 'three'

const { smoothstep } = MathUtils

// Metres a second: at cruise an orb's width is half a second's flight, so
// placing stays precise; a held boost climbs to top speed, which crosses
// the island's width in about twenty seconds and its length in a minute and
// a half. Faster, the streamed city falls behind and the frames stall.
export const CRUISE = 40, TOP = 250
// Seconds for a held boost to reach top speed, and to fall away again.
export const RISE = 1.6, FALL = .45
// How fast the flight takes up a new speed, a second: sooner to stop than
// to start.
const SPEED_UP = 5, SLOW_DOWN = 8

// The way a view looks: yaw round the vertical, pitch down from level.
export function along(yaw,pitch,out = new Vector3()) {
  const c = Math.cos(pitch)
  return out.set(-Math.sin(yaw)*c,-Math.sin(pitch),-Math.cos(yaw)*c)
}

export function flight() {
  const velocity = new Vector3(), want = new Vector3(), forward = new Vector3()
  let boost = 0

  // The speed a boost held for a share `b` of its rise gives.
  const speedOf = b => CRUISE*Math.pow(TOP/CRUISE,smoothstep(b,0,1))

  // `hands`: {x: right, y: forward, z: up, each -1 to 1, boost: held}.
  // `yaw`, `pitch`: the view's. Returns the velocity, metres a second.
  function step(dt,hands,yaw,pitch) {
    boost = hands.boost ? Math.min(1,boost+dt/RISE) : Math.max(0,boost-dt/FALL)
    along(yaw,pitch,forward)
    const x = hands.x || 0, y = hands.y || 0, z = hands.z || 0
    want.copy(forward).multiplyScalar(y)
    want.x += Math.cos(yaw)*x
    want.z -= Math.sin(yaw)*x
    want.y += z
    // A stick part way over flies part speed; keys together, no faster
    // than one alone.
    if (want.lengthSq() > 1) want.normalize()
    want.multiplyScalar(speedOf(boost))
    const rate = want.lengthSq() > velocity.lengthSq() ? SPEED_UP : SLOW_DOWN
    velocity.lerp(want,1-Math.exp(-rate*dt))
    if (velocity.lengthSq() < 1e-4 && !want.lengthSq()) velocity.set(0,0,0)
    return velocity
  }
  function reset() {
    velocity.set(0,0,0)
    boost = 0
  }
  return {step,reset,velocity,get boost() { return boost },get speed() { return speedOf(boost) }}
}
