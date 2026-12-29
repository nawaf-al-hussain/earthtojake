import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {spiderController} from '../src/player/spider/controller.js'
import {states, chains, bySpeed} from '../src/player/spider/clips.js'

const TICK = 1/60

// Action views, shaped like the motor's: the fields the controller reads.
const ground = (speed, extra = {}) => ({mode:'ground', move:null, velocity:{x:0,y:0,z:0},
  windup:false, dive:false, impact:0, paused:false, ...extra})
const aloft = (mode, vy, extra = {}) => ({mode, move:null, velocity:{x:0,y:vy,z:0},
  windup:false, dive:false, impact:0, paused:false, ...extra})

// The bake list, read straight out of the generator so the test cannot
// drift from what the pack actually carries.
const bakeSource = readFileSync(new URL('../scripts/spider-native.mjs', import.meta.url), 'utf8')
const clipList = bakeSource.match(/const CLIPS=\[([^\]]+)\]/s)
assert(clipList, 'scripts/spider-native.mjs must declare the CLIPS bake list')
const CLIPS = clipList[1].split(',').map(s=>s.trim().replace(/['"]/g,'')).filter(Boolean)

test('the bake list covers every state the controller can play', () => {
  // The controller resolves clips by walking each state's chain and taking
  // the first entry the pack carries: a chain entry must be either a baked
  // clip or another state's name (a hop the walk continues through).
  for(const [name, entries] of Object.entries(chains))
    for(const y of entries)
      assert(CLIPS.includes(y) || states[y],
        `chain ${name} names ${y}: neither a baked clip nor a state`)
  // The speed-weighted picks feed the jump and the landing directly.
  for(const [name, d] of Object.entries(bySpeed))
    for(const pick of [d.under, d.over])
      assert(CLIPS.includes(pick), `bySpeed ${name} pick ${pick}, not baked`)
})

test('the player layer and the bake agree on the bank, name for name', () => {
  const index = readFileSync(new URL('../src/player/spider/index.js', import.meta.url), 'utf8')
  const list = index.match(/const FULLBANK=\[([^\]]+)\]/s)
  assert(list, 'the player must declare the FULLBANK it gates on')
  const FULLBANK = list[1].split(',').map(s=>s.trim().replace(/['"]/g,'')).filter(Boolean)
  assert.equal(FULLBANK.length, CLIPS.length)
  for(const n of CLIPS) assert(FULLBANK.includes(n), `baked clip ${n} missing from FULLBANK`)
  for(const n of FULLBANK) assert(CLIPS.includes(n), `FULLBANK ${n} is not baked`)
})

test('the full bank gate rides on the two swing clips the machine needs', () => {
  assert(CLIPS.includes('swing_basic_idle'), 'the FULL gate needs swing_basic_idle')
  assert(CLIPS.includes('swing_start_basic'), 'the FULL gate needs swing_start_basic')
})

// The controller, given the baked bank as its world, must resolve a clip
// from the bank in every mode the motor can hand it — no state may fall
// through to nothing.
test('every motor mode resolves to a baked original clip', () => {
  const c = spiderController({available:new Set(CLIPS), pose:false})
  const modes = [
    ['idle stand', ground(0), 0, 20],
    ['walk', ground(2), 2, 20],
    ['run', ground(9), 9, 20],
    ['skid stop', {...ground(9), move:'skid'}, 9, 8],
    ['crouch perch', {...ground(0), windup:true}, 0, 12],
    ['jump', {...aloft('jump', 4.2), move:'jump'}, 5, 10],
    ['rise', aloft('air', 3), 0, 10],
    ['fall', aloft('air', -3), 0, 10],
    ['dive', {...aloft('air', -9), dive:true}, 0, 10],
    ['land', aloft('land', 0, {impact:4}), 2, 10],
    ['vault', aloft('vault', 1.5), 2, 10],
    ['wall', aloft('wall', 0.4), 1, 10],
    ['wallrun', aloft('wall', 6), 6, 10],
    ['swing', aloft('swing', 8), 8, 12],
    ['swing dive', {...aloft('swing', 8), dive:true}, 8, 12],
    ['zip', {...aloft('air', 6), move:'zip'}, 6, 12],
    ['swim', aloft('swim', -0.5), 0.5, 10],
  ]
  for(const [what, action, speed, ticks] of modes){
    let sawClip = null
    for(let i = 0; i < ticks; i++){
      const d = c.update(TICK, action, speed)
      if(d.clip){
        assert(CLIPS.includes(d.clip),
          `${what}: clip ${d.clip} is not one of the baked originals`)
        sawClip ??= d.clip
      }
    }
    assert(sawClip, `${what}: no clip resolved in ${ticks} ticks`)
  }
})

test('the state families each name their original take', () => {
  const families = ['idle','walk','run','run_stop','crouch_basic','jump_from_idle_start',
    'jump_from_run_start','jump_from_idle','jump_from_idle_high','swing_dive',
    'parkour_land_small','parkour_land_big','jump_over_obstacle1','idle_to_wall_idle',
    'wall_idle','wall_run','wall_move_to_ground','swing_start_basic','swing_basic_idle',
    'swing_basic_headdown','swing_quit','grapple_to_run','grapple_flying_idle_loop']
  for(const n of families) assert(CLIPS.includes(n), `family clip ${n} not baked`)
})

// The deployed regression this suite guards: a clip layer whose actions are
// never activated plays nothing at all — the model silently falls back to
// the procedural pose. The animator must start every clip it crossfades to.
test('the animator activates the clips it starts (the silent-fallback guard)', () => {
  const src = readFileSync(new URL('../src/player/spider/animator.js', import.meta.url), 'utf8')
  assert(/reset\(\)\.play\(\)/.test(src),
    'the animator must call reset().play() — an unactivated action plays nothing')
  assert(!/reset\(\)\.fadeIn\([^)]*\)[;,)]/.test(src.replace(/reset\(\)\.play\(\)/g,'')),
    'no reset().fadeIn() without a play() beside it')
})

// The pack itself, when it has been baked, must carry every clip by name.
test('the baked pack on disk carries the whole bank by name', () => {
  let pack
  try{ pack = readFileSync(new URL('../out/people/spider.bin', import.meta.url)) }
  catch{ assert.fail('out/people/spider.bin missing — run node scripts/spider-native.mjs') }
  for(const n of CLIPS)
    assert(pack.includes(Buffer.from('asm2-'+n)), `pack lacks asm2-${n}`)
})
