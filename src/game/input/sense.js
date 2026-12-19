// The camera's two settings, on the Controls page (guide.js), kept in this
// browser as the camera assist is (assist.js): the vertical look the other
// way round, and how fast every look turns the view. One speed for all of
// them: the mouse, a finger dragged on the game or on the swing button,
// the arrow keys and a gamepad's right stick, since they all reach the view
// through the one look (controls.js). Untouched, they leave the look exactly
// as it is: not inverted, at a speed of 1.
const INVERT = 'swing-invert-y', SPEED = 'swing-look-speed'
export const SLOWEST = .25, FASTEST = 3, STEP = .05

// A speed as it is kept: within the slider's ends, on its steps, 1 for
// anything unreadable.
export const speedOf = value => {
  const n = Number(value)
  if (value === null || value === '' || !Number.isFinite(n)) return 1
  return Math.round(Math.min(FASTEST,Math.max(SLOWEST,n))/STEP)*STEP
}

export function lookSettings(storage=()=>localStorage) {
  let invert = false, speed = 1
  try {
    invert = storage().getItem(INVERT) === 'on'
    speed = speedOf(storage().getItem(SPEED))
  } catch { /* Storage unavailable. This page only. */ }
  const keep = (key,value) => {
    try {
      if (value === null) storage().removeItem(key)
      else storage().setItem(key,value)
    } catch { /* This page only. */ }
  }
  return {
    get invert() { return invert },
    get speed() { return speed },
    setInvert(value) {
      invert = !!value
      keep(INVERT,invert ? 'on' : null)
    },
    setSpeed(value) {
      speed = speedOf(value)
      keep(SPEED,speed === 1 ? null : String(speed))
    },
    // A look as controls.js gives it, turned by the settings in place:
    // {dx, dy, pointer: {dx, dy}}. At the defaults it is left as it came.
    apply(delta) {
      if (speed === 1 && !invert) return delta
      const y = invert ? -speed : speed
      delta.dx *= speed
      delta.dy *= y
      if (delta.pointer) delta.pointer = {dx:delta.pointer.dx*speed, dy:delta.pointer.dy*y}
      return delta
    }
  }
}
