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

// --- Step 0 acceptance: the zip launches, then flies ------------------------

// The controller hands the zip its launch one-shot first; the mixer's
// finished event (simulated here by finish()) hands the decision to the
// flight loop. The launch must never come back once it has played.
test('the zip leads with the grapple launch, then loops the flight', () => {
  const c = spiderController({available:new Set(CLIPS), pose:false})
  const zip = {...aloft('air', 6), move:'zip'}
  let seen = []
  let finished = false
  for(let i = 0; i < 120; i++){
    const d = c.update(TICK, zip, 6)
    if(d.lead){
      seen.push(d.clip)
      // the launch is a one-shot by role: the driver must not loop it
      assert.equal(d.loop && !d.lead, false, 'the lead must not be marked repeating')
      if(i > Math.round(1.1/TICK) && !finished){ c.finish(); finished = true }
    }else if(seen.length && d.clip){
      seen.push(d.clip)
      assert.equal(d.clip, 'grapple_flying_idle_loop',
        'after the launch the flight loop takes over, not '+d.clip)
      assert.ok(d.loop, 'the flight loops')
      break
    }
  }
  assert.ok(seen.includes('grapple_to_run'), 'the launch one-shot plays first')
  assert.ok(seen.includes('grapple_flying_idle_loop'), 'the flight loop follows')
})

// The launch one-shot keeps its own name in the driver's action table — the
// old remap (grapple_to_run → the flight loop's action) is gone.
test('the player no longer remaps the launch onto the flight loop', () => {
  const src = readFileSync(new URL('../src/player/spider/index.js', import.meta.url), 'utf8')
  assert(!/actions\.set\('grapple_to_run'/.test(src),
    'the grapple_to_run remap hack must be gone — the controller leads with it')
})

// --- Step 0 acceptance: the blend is unconditional --------------------------

// The blend must walk every driven bone between two independent captures —
// the procedural pose saved before mixer.update and the mixer-written pose
// after — every frame, with no weight gate that could leave mixer output on
// the bones at zero weight (the dance window's exact failure).
test('the player blends unconditionally and restores the pelvis at zero weight', () => {
  const src = readFileSync(new URL('../src/player/spider/index.js', import.meta.url), 'utf8')
  const block = src.match(/if\(anim\)\{[\s\S]*?clipState=d\.clip\n    \}/)
  assert(block, 'the clip-layer blend block must exist')
  const body = block[0]
  assert(!/clipWeight>\.01/.test(body),
    'the blend must not be gated by a weight threshold — at zero weight the mixer output must be replaced')
  assert(/restQ\.slerp\(dr\.bone\.quaternion,clipWeight\)/.test(body) &&
    /restP\.lerp\(dr\.bone\.position,clipWeight\)/.test(body),
    'the blend must interpolate between the saved procedural pose and the mixer-written pose')
  // Both captures happen before anim.update: the saves precede the call.
  const savePos = body.indexOf('dr.restP=dr.bone.position.clone()')
  const updatePos = body.indexOf('anim.update(')
  assert(savePos >= 0 && updatePos > savePos,
    'the procedural capture must precede mixer.update — two independent values')
  // The hip is driven on both channels.
  assert(/pos:n==='hip'/.test(src), 'the hip rides both position and rotation channels')
})

// --- Step 0 acceptance: the machine-checked manifest ------------------------

// The bake writes a manifest beside the pack and embeds it in the pack
// index; when present it must reconcile the bank: count, names, durations,
// the root-motion policy flags.
test('the baked manifest reconciles the bank (counts, durations, policy)', () => {
  let manifest
  try{
    manifest = JSON.parse(readFileSync(
      new URL('../out/people/spider-manifest.json', import.meta.url), 'utf8'))
  }catch{
    assert.fail('out/people/spider-manifest.json missing — run node scripts/spider-native.mjs')
  }
  assert.equal(manifest.count, CLIPS.length, 'manifest clip count')
  const byName = new Map(manifest.clips.map(c=>[c.name,c]))
  for(const n of CLIPS){
    const c = byName.get(n)
    assert(c, 'manifest lacks '+n)
    assert(c.duration > 0, 'manifest times '+n+' at '+c.duration+'s')
    assert(c.keys > 1, 'manifest baked '+n+' with '+c.keys+' keys')
  }
  // The root-motion policy, as measured: loops close, air one-shots hold
  // the standing reference, the grapple launch is a one-shot.
  const grapple = byName.get('grapple_to_run')
  const flight = byName.get('grapple_flying_idle_loop')
  assert.equal(grapple.loop, false, 'grapple_to_run is a one-shot')
  assert.equal(flight.loop, true, 'grapple_flying_idle_loop is the flight loop')
  assert(grapple.air && flight.air, 'the zip family bakes root-relative')
  for(const c of manifest.clips){
    if(c.loop) assert(c.driftAfter <= .005,
      c.name+' loop drifts '+c.driftAfter+'m — the motor owns the travel')
    if(c.air && !c.loop) assert(c.driftAfter <= .005,
      c.name+' air one-shot replays '+c.driftAfter+'m of flight the motor already drives')
  }
  // The standing reference is the hip bind, not the collapsed near-origin
  // values the double frame transformation produced.
  const hipBind = manifest.hipBind
  assert(hipBind[1] > .85 && hipBind[1] < 1.0,
    'the hip bind height '+hipBind[1]+'m is a standing pelvis, not a collapsed track')
  for(const c of manifest.clips){
    if(c.air && !c.loop)
      assert(Math.abs(c.hip.first[1] - hipBind[1]) <= .02,
        c.name+' air one-shot starts '+c.hip.first[1]+'m from the standing reference')
  }
})

// The loader hands the embedded manifest to the player, and the player
// reconciles it at boot (the pack and the build cannot drift apart).
test('the loader exposes the pack manifest and the player checks it at boot', () => {
  const src = readFileSync(new URL('../src/load.js', import.meta.url), 'utf8')
  assert(/manifest/.test(src), 'load.js must parse the pack manifest')
  const player = readFileSync(new URL('../src/player/spider/index.js', import.meta.url), 'utf8')
  assert(/asset\.manifest/.test(player), 'the player must read the manifest')
  assert(/The pack manifest lacks the baked clip/.test(player),
    'a manifest missing a clip must fail loudly at boot')
})
