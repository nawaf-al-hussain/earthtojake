// The trick gate answers B (and its pad and touch buttons) two ways: a
// tap toggles it and the gate stays until the next tap, or the gate
// rides the button — open while it is held, closed the moment it is let
// go. One mode for this browser, cycled on the pause card, kept like the
// camera assist is (input/assist.js).
const key = 'swing-tricks'

export function trickGate(storage = () => localStorage) {
  let mode = 'toggle'
  try {
    const saved = storage().getItem(key)
    if (saved === 'hold' || saved === 'toggle') mode = saved
  } catch { /* Storage unavailable. This page only. */ }
  return {
    get mode() { return mode },
    cycle() {
      mode = mode === 'toggle' ? 'hold' : 'toggle'
      try { storage().setItem(key, mode) } catch { /* This page only. */ }
    }
  }
}
