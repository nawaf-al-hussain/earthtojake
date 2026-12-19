// How the figure carries itself as it flies in the course maker. The body
// leans into its travel, further the faster it goes, along a climb or a
// dive; it banks into a turn and a strafe, sits back to brake and to fly
// backwards, and comes upright as it slows. Hovering it floats, upright.
//
// The whole figure turns about its middle, on every frame. The pose drawn
// on it is play's own pose in the air (player/acrobat.js), given a
// velocity as it reads one in play: a gentle fall under the real travel,
// which is what sets its limbs trailing and its clothes and hair moving.
// That pose already leans the chest a little, so the turn here only adds
// what is missing.
//
// Plain numbers and a few vectors, so it can be tested alone. No flips or
// spins: the lean is bounded, and every change goes through a damped
// spring, the same at any frame rate.
import { Vector3, MathUtils } from 'three'

const { clamp, smoothstep } = MathUtils
const TAU = 2*Math.PI
const wrap = a => a-TAU*Math.floor((a+Math.PI)/TAU)

// Metres above the feet the body turns about: its middle.
export const PIVOT = .95
// The share of the way the body lines up with its travel: none at rest,
// half at 28 m/s, most of the way at a boost's top speed.
export const lineUp = speed => 2/Math.PI*Math.atan(speed/28)
// The pose drawn on the figure (see above) leans forward a little on its
// own, about a quarter of a right angle hovering and a little more in its
// fall at speed. So the figure itself turns this share of the lean it
// should show, from this pitch at rest, radians: back a little, so that
// hovering it floats upright.
const SHARE = .75
export const SETTLED = -.24
// Furthest it turns, radians: back, forward (head down in a steep dive),
// and to either side.
export const BACK = -.8, AHEAD = 1.9, SIDE = .9
// Flying backwards leans back this share of the way a flight forward leans in.
const REVERSE = .7
// A strafe leans this share of the way a flight forward does.
const ASIDE = .45
// Leaning into a change of speed or of course: radians per m/s², and the
// most it adds.
const SURGE = .0022, SURGE_MOST = .45, CURVE = 1/220
// How quickly the body follows, a second: its lean, and the way it faces.
const SETTLE = 7, TURN = 5
// How far the fall under the travel goes, m/s: at rest and at full speed.
// Below 17 m/s, so the pose never takes it for a dive.
const FALL_REST = 3, FALL_FULL = 15

// A critically damped spring from `x` going at `v` toward `to`, `dt`
// seconds on: exact, so the path is the same at any frame rate.
function spring(x,v,to,rate,dt) {
  const e = x-to, k = (v+rate*e)*dt, d = Math.exp(-rate*dt)
  return [to+(e+k)*d,(v-rate*k)*d]
}

export function poise() {
  const last = new Vector3(), push = new Vector3(), raw = new Vector3()
  const felt = new Vector3(), side = new Vector3()
  let heading = 0, turning = 0, pitch = 0, pitching = 0, roll = 0, rolling = 0, clock = 0, fresh = true, start = null
  const state = {heading:0, pitch:0, roll:0, lift:0, felt, target:{pitch:0, roll:0}}

  // `v`: the flight's velocity, m/s. `yaw`: the view's. Returns `state`:
  // the way the figure faces, its lean forward and to its right, radians,
  // the height its middle floats by, metres, and `felt`, the velocity its
  // pose is drawn from.
  function step(dt,v,yaw) {
    // The figure faces the way the view looks, so a strafe or a reversal
    // never spins it round.
    const facing = yaw+Math.PI
    if (fresh) {
      heading = wrap(start ?? facing)
      last.copy(v)
      push.set(0,0,0)
    } else if (dt > 0) {
      raw.subVectors(v,last).divideScalar(dt)
      last.copy(v)
      push.lerp(raw,1-Math.exp(-12*dt))
    }
    const fx = Math.sin(heading), fz = Math.cos(heading)
    const ahead = v.x*fx+v.z*fz, left = v.x*fz-v.z*fx, up = v.y
    const speed = v.length()

    // Forward and back, in the plane of the travel: the angle from straight
    // up the body leans through, by speed. Straight down it stays feet
    // first, and as the travel turns from that to forward it eases in.
    const sweep = Math.hypot(ahead,up)
    const angle = Math.atan2(Math.abs(ahead),up)
    const share = sweep > 1e-3 ? smoothstep(Math.abs(ahead)/sweep,0,.25) : 0
    let lean = (ahead < 0 ? -REVERSE : 1)*lineUp(sweep)*angle*share
    lean += clamp((push.x*fx+push.z*fz)*SURGE,-SURGE_MOST,SURGE_MOST)

    // To the side: a strafe, and a curve, the part of the push across the
    // way it goes, which is the turn's own pull.
    let bank = speed > 1e-3 ? -ASIDE*lineUp(speed)*(left/speed)*Math.PI/2 : 0
    const flat = Math.hypot(v.x,v.z)
    if (flat > 1) {
      const along = (push.x*v.x+push.z*v.z)/(flat*flat)
      side.set(push.x-along*v.x,0,push.z-along*v.z)
      bank -= Math.atan((side.x*fz-side.z*fx)*CURVE)*smoothstep(flat,2,10)
    }

    // The fall the pose is given, under the travel: more the faster it goes
    // forward, little flying back.
    const forward = speed > 1e-3 ? smoothstep(ahead/speed,-.25,.5) : 0
    const fall = FALL_REST+(FALL_FULL-FALL_REST)*lineUp(speed)*forward

    const toPitch = clamp(SETTLED+SHARE*lean,BACK,AHEAD), toRoll = clamp(bank,-SIDE,SIDE)
    state.target.pitch = toPitch
    state.target.roll = toRoll
    if (fresh) {
      pitch = toPitch
      roll = toRoll
      turning = pitching = rolling = 0
      clock = 0
      fresh = false
    } else {
      const off = wrap(heading-facing)
      ;[heading,turning] = spring(facing+off,turning,facing,TURN,dt)
      heading = wrap(heading)
      ;[pitch,pitching] = spring(pitch,pitching,toPitch,SETTLE,dt)
      ;[roll,rolling] = spring(roll,rolling,toRoll,SETTLE,dt)
      clock += dt
    }
    // At rest it bobs a little and sways, as a swimmer treads water.
    const rest = 1-lineUp(speed*2)
    state.lift = .035*rest*Math.sin(1.7*clock)
    state.heading = heading
    state.pitch = pitch+.03*rest*Math.sin(1.1*clock+.6)
    state.roll = roll+.025*rest*Math.sin(.8*clock+1.9)
    // In the figure's own frame: across, down, along; then back to the world.
    const ax = clamp(left,-150,150), az = clamp(ahead,-150,150)
    felt.set(ax*fz+az*fx,-fall,az*fz-ax*fx)
    return state
  }

  // Sets the figure's root: its feet at `feet`, turned about its middle.
  function place(root,feet) {
    const {heading:h,pitch:p,roll:r,lift} = state
    root.rotation.set(p,h,r,'YXZ')
    // Where the middle would go, turned, against where it stays.
    const cr = Math.cos(r), y = cr*Math.cos(p), z = cr*Math.sin(p), x = -Math.sin(r)
    const sh = Math.sin(h), ch = Math.cos(h)
    root.position.set(feet.x-PIVOT*(x*ch+z*sh),feet.y+lift+PIVOT*(1-y),feet.z-PIVOT*(z*ch-x*sh))
  }

  // Starts afresh, facing `from` if given (radians), else the view's way.
  function reset(from = null) {
    fresh = true
    start = from
  }
  return {step,place,reset,state}
}
