// The friend locator's decisions (src/crowd/locator.js), from plain facts —
// the same pattern as crowd-card: the DOM wiring is overlays.js; everything
// that can be wrong on its own is decided here, pure.
import test from 'node:test'
import assert from 'node:assert/strict'
import { pick, keep, stale, chipLabel, STALE_MS } from '../src/crowd/locator.js'

const slot = (id, x = 10, y = 0, z = 0, last = 1000, fading = 0) => ({ id, x, y, z, last, fading })

test('a roster click picks a player in the room, never you, never a ghost', () => {
  const live = [slot(7), slot(9)]
  assert.equal(pick(9, 3, live), 9)
  assert.equal(pick(3, 3, live), null)        // yourself
  assert.equal(pick(12, 3, live), null)       // not in the room
  assert.equal(pick('7', 3, live), null)      // not an id
  assert.equal(pick(NaN, 3, live), null)
})

test('the chip says who and how far, and the metres move with them', () => {
  const s = slot(7, 30, 40, 0)                // 50 m out
  const t0 = s.last + 100
  assert.equal(chipLabel('Nina', s, t0, 0, 0, 0), 'Nina  50 m')
  s.x = 300
  s.y = 0
  s.z = 400                                  // 500 m out
  assert.equal(chipLabel('Nina', s, t0, 0, 0, 0), 'Nina  500 m')
})

test('a quiet or fading player keeps their chip, loses their metres', () => {
  const quiet = slot(7, 10, 0, 0, 1000)
  assert.equal(stale(quiet, 1000 + STALE_MS), false)      // held, not yet fading
  assert.equal(stale(quiet, 1000 + STALE_MS + 1), true)   // past SILENT: fading begins
  assert.equal(chipLabel('Nina', quiet, 1000 + STALE_MS + 1, 0, 0, 0), 'Nina  …')
  const fading = slot(8, 10, 0, 0, 1000 + STALE_MS - 1, 1)
  assert.equal(stale(fading, 2000), true)
  assert.equal(chipLabel('Nina', fading, 2000, 0, 0, 0), 'Nina  …')
})

test('a player who leaves drops the pick the same frame', () => {
  assert.equal(keep(7, [slot(8), slot(9)]), null)
  assert.equal(keep(7, [slot(7), slot(9)]), 7)
})

test('your own reconnect never resurrects the pick', () => {
  let friend = keep(7, [slot(7)])             // picked and followed
  friend = keep(friend, [])                   // socket closed: the room emptied
  assert.equal(friend, null)
  friend = keep(friend, [slot(11)])           // reconnected: ids are fresh now
  assert.equal(friend, null)
})

test('no pick, no chip: the locator rests until a player is chosen', () => {
  assert.equal(keep(null, [slot(7)]), null)
  assert.equal(keep(undefined, [slot(7)]), null)
  assert.equal(keep(7.5, [slot(7)]), null)
})

test('a position the room has not filled yet hides the chip rather than lying', () => {
  const fresh = { id: 7, last: 1000, fading: 0 }   // no x/y/z yet: pre-first-state slot
  assert.equal(chipLabel('Nina', fresh, 1100, 0, 0, 0), null)
  assert.equal(chipLabel('Nina', null, 1100, 0, 0, 0), null)
  assert.equal(chipLabel('Nina', slot(7), 1100, undefined, 0, 0), null)
  assert.equal(chipLabel('Nina', slot(7), 1100, NaN, 0, 0), null)
})

test('many players: the pick follows the one clicked, named or not', () => {
  const live = [slot(2), slot(7), slot(9)]
  assert.equal(keep(9, live), 9)
  assert.equal(pick(2, 3, live), 2)
  assert.equal(pick(7, 7, live), null)        // among many, you are still not a target
  assert.equal(chipLabel('·', slot(2, 0, 3, 4), 1100, 0, 0, 0), '·  5 m')
})
