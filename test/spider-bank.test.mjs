// The bank-coverage contract: every clip the state machine can resolve
// exists in the baked bank, so the TASM2 player's full-clip layer answers
// an original take in every state the controller can reach — the builder
// (scripts/spider-native.mjs CLIPS) and the runtime (spider/index.js's
// machine over clips.js chains) agree, and no state ever falls to a
// name the pack lacks.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {spiderController} from '../src/player/spider/controller.js'
import {states, bySpeed} from '../src/player/spider/clips.js'

const TICK = 1/60

// The baked list, read straight from the builder's source: the same array
// the pack build bakes, without dragging gltf-transform into the test.
const source = readFileSync(new URL('../scripts/spider-native.mjs', import.meta.url), 'utf8')
const m = source.match(/const CLIPS=\[([^\]]*)\]/s)
assert(m, 'spider-native.mjs still declares a CLIPS array')
const CLIPS = [...m[1].matchAll(/'([^']+)'/g)].map(x => x[1])
assert.equal(CLIPS.length, new Set(CLIPS).size, 'the baked list has no duplicates')

test('the states table and the by-speed picks name baked clips only', () => {
  // The states table's own clip fields and the by-speed picks must be real
  // bank names — the runtime keys actions on them verbatim. Chain members
  // are exempt: they carry cross-state names (a rise walks through 'fall'
  // the state) the available-set skips at resolve time.
  const named = []
  for (const entry of Object.values(states)) if (entry.clip) named.push(entry.clip)
  for (const pick of Object.values(bySpeed)) for (const n of Object.values(pick))
    if (typeof n === 'string') named.push(n)
  const missing = [...new Set(named)].filter(n => !CLIPS.includes(n))
  assert.deepEqual(missing, [], 'clips the table names but the bake lacks')
})

test('the full-bake marker the runtime keys on is in the bank', () => {
  assert(CLIPS.includes('swing_basic_idle'), 'swing_basic_idle baked')
  assert(CLIPS.includes('swing_start_basic'), 'swing_start_basic baked')
})

// The controller, driven through every mode the motor files (with spans
// aged out between steps), always answers a clip the bank holds — the
// runtime plays it straight from the pack with no fallback melt.
const ground = (speed, extra = {}) => ({mode:'ground', move:null, velocity:{x:0,y:0,z:0},
  windup:false, dive:false, impact:0, paused:false, ...extra})
const aloft = (mode, vy, extra = {}) => ({mode, move:null, velocity:{x:0,y:vy,z:0},
  windup:false, dive:false, impact:0, paused:false, ...extra})

test('every mode resolves to a baked original clip', () => {
  const c = spiderController({available:new Set(CLIPS), pose:false})
  const seen = new Set()
  const run = (action, horizontal, note, ticks = 3) => {
    let d = null
    for (let i = 0; i < ticks; i++) {
      d = c.update(TICK, action, horizontal)
      if (d.clip) {
        assert(CLIPS.includes(d.clip), note + ' -> ' + d.clip + ' is baked')
        seen.add(d.clip)
      } else assert.ok(d.state, note + ': held or resolved, never a clipless limbo')
    }
    return d
  }
  run(ground(0), 0, 'idle')
  run(ground(2), 2, 'walk')
  run(ground(8), 8, 'run')
  run(ground(8, {move:'skid'}), 8, 'the skid')
  run(ground(0, {windup:true}), 0, 'the crouch', 55)   // the stop's span ages first
  run(ground(0, {move:'perch'}), 0, 'the perch')
  run({mode:'jump', move:null, velocity:{x:0,y:6,z:0}, windup:false, dive:false, impact:0, paused:false},
    8, 'the takeoff')
  run(aloft('air', 3), 8, 'the rise')
  run(aloft('air', -2), 8, 'the fall')
  run(aloft('air', -4, {dive:true}), 8, 'the dive')
  run({mode:'land', move:null, velocity:{x:0,y:0,z:0}, windup:false, dive:false, impact:6, paused:false},
    3, 'the landing')
  run(ground(2), 2, 'grounded after the landing', 40)   // the land's span ages
  run({mode:'land', move:null, velocity:{x:0,y:0,z:0}, windup:false, dive:false, impact:12, paused:false},
    3, 'the hard landing')
  run({mode:'vault', move:null, velocity:{x:0,y:0,z:0}, windup:false, dive:false, impact:0, paused:false},
    5, 'the vault')
  run({mode:'wall', move:null, velocity:{x:0,y:0,z:0}, windup:false, dive:false, impact:0, paused:false},
    0, 'the wall hang', 55)   // the reach's span ages into the hang
  run({mode:'air', move:'wallrun', velocity:{x:0,y:0,z:0}, windup:false, dive:false, impact:0, paused:false},
    6, 'the wall run')
  run(aloft('swing', 0), 5, 'the swing hold', 35)   // the catch's span ages into the loop
  run(aloft('swing', 0, {dive:true}), 5, 'the swing headdown')
  run(aloft('air', 0), 5, 'the swing quit')
  run(aloft('air', 0, {move:'zip'}), 6, 'the zip')
  run({mode:'swim', move:null, velocity:{x:0,y:0,z:0}, windup:false, dive:false, impact:0, paused:false},
    0, 'the swim floors at the idle take')
  run(ground(2), 2, 'back on the ground', 3)
  run({mode:'jump', move:null, velocity:{x:0,y:6,z:0}, windup:false, dive:false, impact:0, paused:false},
    2, 'the standing takeoff')
  // The gait, the air, the wall and the swing families all answered.
  for (const family of ['idle', 'walk', 'run', 'run_stop', 'crouch_basic', 'jump_from_idle_start',
    'jump_from_run_start', 'jump_from_idle', 'jump_from_idle_high', 'swing_dive', 'parkour_land_small',
    'parkour_land_big', 'jump_over_obstacle1',
    'idle_to_wall_idle', 'wall_idle', 'wall_run', 'swing_start_basic', 'swing_basic_idle',
    'swing_basic_headdown', 'swing_quit', 'grapple_to_run'])
    assert(seen.has(family), family + ' played somewhere in the walk')
})

test('a pack with only the three old loops walks every chain down to idle', () => {
  const c = spiderController({available:new Set(['idle','walk','run']), pose:false})
  let d = c.update(TICK, ground(8), 8)
  assert.equal(d.clip, 'run')
  // The air resolves to the chain's floor (the idle take) — why the
  // runtime only builds the machine on the full bake and keeps the old
  // ground-only layer for a three-loop pack.
  d = c.update(TICK, aloft('air', -2), 8)
  assert.equal(d.state, 'fall')
  assert.equal(d.clip, 'idle', 'the chain floors at the idle take')
})
