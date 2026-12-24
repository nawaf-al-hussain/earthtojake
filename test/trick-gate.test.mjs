// The trick gate's manner is a setting: a tap toggles it and the gate
// stays until the next tap, or it rides the button — open while held,
// closed the moment it is let go. The setting is kept like the camera
// assist's, cycled on the pause card, and the motor itself never learns
// of it: controls.js answers for the button either way, and the motor
// just flips on the edge.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { trickGate } from '../src/game/input/tricks.js'

const source = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8')

function store() {
  const kept = new Map()
  return { getItem: k => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) }
}

test('the gate toggles by default and the cycle is kept', () => {
  const kept = store()
  const tricks = trickGate(() => kept)
  assert.equal(tricks.mode, 'toggle', 'a fresh browser toggles')
  tricks.cycle()
  assert.equal(tricks.mode, 'hold', 'the first cycle rides the button')
  assert.equal(kept.getItem('swing-tricks'), 'hold', 'the choice is kept')
  // A new page reads the kept choice back.
  assert.equal(trickGate(() => kept).mode, 'hold', 'the next page starts held')
  tricks.cycle()
  assert.equal(tricks.mode, 'toggle', 'the cycle runs both ways')
})

test('a browser without storage keeps the choice for the page only', () => {
  const tricks = trickGate(() => { throw new Error('refused') })
  assert.equal(tricks.mode, 'toggle')
  tricks.cycle()
  assert.equal(tricks.mode, 'hold', 'the page keeps its own choice')
})

test('controls answers for the button either way, the motor just flips', () => {
  const controls = source('src/game/controls.js')
  // The mode comes in with the config, names allowed like the graphics.
  assert.match(controls, /state\.tricks\s*=\s*config\.tricks\?\.mode\s*===\s*'hold'\s*\?\s*'hold'\s*:\s*'toggle'/,
    'the manner arrives from the saved setting')
  assert.match(controls, /key\s*===\s*'quality'\s*\|\|\s*key\s*===\s*'tricks'\s*\?\s*next\[key\]\s*:\s*!!next\[key\]/,
    'the manner passes sync as a name, not a switch')
  // Held, every edge speaks: the gate opens on the press and closes on
  // the release. Toggled, only the press does.
  assert.match(controls, /trickDown:ridesButton\s*\?\s*trick\.value\s*!==\s*tricked\s*:\s*trick\.value\s*&&\s*!tricked/,
    'the edges answer per the manner')
  // The motor's own contract is untouched: one flip per edge it receives.
  assert.match(source('src/game/motor.js'), /if \(input\.trickDown\) trickGate = !trickGate/,
    'the motor flips on the edge, either manner')
})

test('the pause card offers the choice and main wires it through', () => {
  const menu = source('src/game/input/menu.js')
  assert.match(menu, /do:'toggleTricks'.*Trick gate/, 'the card names the setting')
  assert.match(menu, /s\.tricks==='hold'\?'Hold':'Toggle'/, 'the card shows both manners')
  const main = source('src/main.js')
  assert.match(main, /toggleTricks\(\)\{tricks\.cycle\(\);sync\(\)\}/, 'the cycle is wired')
  assert.match(main, /tricks:tricks\.mode\}/, 'the mode reaches the card')
  assert.match(main, /trickGate\(\)/, 'the setting is kept across visits')
})
