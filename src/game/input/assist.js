// The camera assist is one switch, the same for touch, keyboard and gamepad,
// off until turned on in this browser. With it the view comes round by
// itself behind the way the player moves (follow.js), and a hand on the view
// still has it at once.
const key = 'swing-assist'

export function cameraAssist(storage=()=>localStorage) {
  let on = false
  try { on = storage().getItem(key) === 'on' } catch { /* Storage unavailable. This page only. */ }
  return {
    get on() { return on },
    set(value) {
      on = !!value
      try {
        storage().setItem(key,on ? 'on' : 'off')
      } catch { /* This page only. */ }
    }
  }
}
