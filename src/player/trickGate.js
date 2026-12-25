// The air-trick gate: how a release earns its flourish. The chooser in
// acrobat.js answers releases the way the release itself grades; the gate
// lets the player ask instead — the key held down (the hold mode), one
// tap arming the next flourish and spending itself on it (toggle · auto
// clear), or one tap keeping the flourishes coming until it is tapped
// again (toggle · maintain, the third way). The gate rides the local
// figure's action view, so the city's figures keep their own chooser
// whatever is set here, and the motor never learns of any of it: the gate
// draws and spends itself, it changes no flight.

const KEY = 'trick-mode'
const MODES = ['auto', 'hold', 'toggle-clear', 'toggle-maintain']

let mode = 'auto'
try {
  const saved = globalThis.localStorage?.getItem(KEY)
  if (MODES.includes(saved)) mode = saved
} catch { /* Storage can be refused. */ }
let held = false, latched = false

function save() {
  try { globalThis.localStorage?.setItem(KEY, mode) } catch { /* This page only. */ }
}

// One key event: a held key follows the finger (the hold mode), a fresh,
// unblocked press arms or toggles the latches. Typing, OS shortcuts and a
// paused game reach the gate as blocked, and a held key blocked is not
// held at all.
export function key(down, blocked = false, repeat = false) {
  held = down && !blocked
  if (down && !blocked && !repeat) {
    if (mode === 'toggle-clear') latched = true
    else if (mode === 'toggle-maintain') latched = !latched
  }
}

// The page lost the finger (blur, visibility, pad dropped): the hold ends.
// A latch is a setting, not a finger, and survives.
export function release() { held = false }

// The setting the pause menu cycles: auto, hold, toggle · auto clear,
// toggle · maintain. Leaving the answering modes clears the latch.
export function cycle() {
  mode = MODES[(MODES.indexOf(mode) + 1) % MODES.length]
  if (mode === 'auto' || mode === 'hold') latched = false
  save()
  return mode
}
export function get() { return mode }

// Whether the gate is in the answering business at all: auto answers
// releases by their own grading, exactly as before the gate existed.
export function auto() { return mode === 'auto' }

// Is the gate open this frame — is a flourish asked for? Hold answers by
// the finger, the toggles by the latch, auto never asks on its own.
export function open() {
  return mode === 'hold' ? held
    : mode === 'toggle-clear' || mode === 'toggle-maintain' ? latched
    : false
}

// Whether an open gate spends itself on the flourish it earned: the
// auto-clear latch does; the maintain latch keeps coming until it is
// tapped again.
export function spends() { return mode === 'toggle-clear' }
export function consume() { if (mode === 'toggle-clear') latched = false }
