import test from 'node:test'
import assert from 'node:assert/strict'
import {spiderController} from '../src/player/spider/controller.js'
import {states, chains, bySpeed, speeds} from '../src/player/spider/clips.js'
import * as wire from '../src/crowd/wire.js'

const TICK = 1/60

// Action views, shaped like the motor's and trace.js's: the fields the
// controller reads and nothing else.
const ground = (speed, extra = {}) => ({mode:'ground', move:null, velocity:{x:0,y:0,z:0},
  windup:false, dive:false, impact:0, paused:false, ...extra})
const aloft = (mode, vy, extra = {}) => ({mode, move:null, velocity:{x:0,y:vy,z:0},
  windup:false, dive:false, impact:0, paused:false, ...extra})

test('resting idles, a slow pace walks, a fast one runs, and none of it restarts',() => {
  const c = spiderController()
  let d = c.update(TICK,ground(0),0)
  assert.equal(d.state,'idle'); assert.equal(d.clip,'idle'); assert(d.changed)
  d = c.update(TICK,ground(0),0)
  assert.equal(d.state,'idle'); assert(!d.changed,'idle must not restart itself')
  d = c.update(TICK,ground(2),2)
  assert.equal(d.state,'walk'); assert.equal(d.clip,'walk'); assert(d.changed)
  d = c.update(TICK,ground(2),2)
  assert(!d.changed,'walk must not restart itself')
  d = c.update(TICK,ground(8),8)
  assert.equal(d.state,'run'); assert.equal(d.clip,'run')
  d = c.update(TICK,ground(8),8)
  assert(!d.changed)
  // The gait loops are paced by the ground speed.
  assert.ok(d.timeScale>1,'an 8 m/s run paces up')
})

test('the walk/run boundary carries its hysteresis band',() => {
  const c = spiderController()
  c.update(TICK,ground(0),0)
  c.update(TICK,ground(8),8)
  assert.equal(c.state,'run')
  // Down from a run: a walk only under the low line.
  c.update(TICK,ground(3.5),3.5)
  assert.equal(c.state,'run','3.5 m/s is inside the band: still a run')
  c.update(TICK,ground(3.0),3.0)
  assert.equal(c.state,'walk')
  // Up from a walk: a run only over the high line.
  c.update(TICK,ground(4.0),4.0)
  assert.equal(c.state,'walk','4.0 m/s is inside the band: still a walk')
  c.update(TICK,ground(5.0),5.0)
  assert.equal(c.state,'run')
})

test('a fast skid plays the stop once, then hands the decision back',() => {
  const c = spiderController()
  c.update(TICK,ground(0),0)
  let d = c.update(TICK,ground(8),8)
  assert.equal(d.state,'run')
  d = c.update(TICK,ground(7,{move:'skid'}),7)
  assert.equal(d.state,'stop'); assert.equal(d.clip,'run_stop')
  d = c.update(TICK,ground(6,{move:'skid'}),6)
  assert(!d.changed,'the stop plays out, it does not restart')
  d = c.update(TICK,ground(3,{move:'skid'}),3)
  assert(!d.changed)
  c.finish()
  d = c.update(TICK,ground(1),1)
  assert.equal(d.state,'walk','after the stop, the gait resumes')
})

test('a crouch is the windup, and a launch is the jump of the speed it left at',() => {
  const c = spiderController()
  let d = c.update(TICK,ground(0,{windup:true}),0)
  assert.equal(d.state,'crouch'); assert.equal(d.clip,'crouch_basic')
  c.update(TICK,aloft('jump',6),8)
  d = c.update(TICK,aloft('jump',6),8)
  assert.equal(d.state,'jump'); assert.equal(d.clip,bySpeed.jump.over,'a fast launch')
  const slow = spiderController()
  slow.update(TICK,ground(0),0)
  slow.update(TICK,aloft('jump',6),1)
  assert.equal(slow.clip,bySpeed.jump.under,'a standing launch')
})

test('airborne: cresting holds its pose, descending falls, a dive dives',() => {
  const c = spiderController()
  c.update(TICK,ground(0),0)
  let d = c.update(TICK,aloft('air',2),0)
  assert.equal(d.state,'rise')
  c.finish()  // the 0.2 s rise clip is over; the crest holds, not replays
  d = c.update(TICK,aloft('air',2),0)
  assert.equal(d.state,'rise'); assert(!d.changed,'the rise is held')
  d = c.update(TICK,aloft('air',-3),0)
  assert.equal(d.state,'fall'); assert.equal(d.clip,'jump_from_idle_high')
  assert(d.loop,'the fall loops')
  d = c.update(TICK,aloft('air',-3,{dive:true}),0)
  assert.equal(d.state,'dive'); assert.equal(d.clip,'swing_dive')
})

test('landing picks its weight by the impact and plays out before the gait',() => {
  const c = spiderController()
  c.update(TICK,ground(0),0)
  c.update(TICK,aloft('air',-8),0)
  let d = c.update(TICK,aloft('land',0,{impact:3}),0)
  assert.equal(d.clip,bySpeed.land.under,'a light touchdown')
  d = c.update(TICK,aloft('land',0,{impact:3}),0)
  assert(!d.changed)
  c.finish()
  d = c.update(TICK,ground(0),0)
  assert.equal(d.state,'idle')
  const heavy = spiderController()
  heavy.update(TICK,ground(0),0)
  heavy.update(TICK,aloft('air',-12),0)
  d = heavy.update(TICK,aloft('land',0,{impact:12}),0)
  assert.equal(d.clip,bySpeed.land.over,'a heavy touchdown')
})

test('swinging is posed by the bridge: no clip on the web, the release hands back',() => {
  const c = spiderController()
  let d = c.update(TICK,aloft('swing',0,{hand:1}),5)
  assert.equal(d.state,'swingStart'); assert.equal(d.clip,null)
  assert(d.pose,"the catch is the game rig's, not a clip")
  // The start is a pose with a span: it ages out, nothing replays it.
  d = c.update(.6,aloft('swing',0,{hand:1}),5)
  assert.equal(d.state,'swing'); assert.equal(d.clip,null); assert(d.pose); assert(d.loop)
  d = c.update(TICK,aloft('swing',0,{hand:1}),5)
  assert(!d.changed,'the loop does not restart itself')
  // A dive on the line folds into the swing's own headdown, still posed.
  d = c.update(TICK,aloft('swing',-3,{hand:1,dive:true}),5)
  assert.equal(d.state,'swingHead'); assert.equal(d.clip,null); assert(d.pose)
  // Off the line into the air: the release is a pose window, then the fall.
  d = c.update(TICK,aloft('air',-4),5)
  assert.equal(d.state,'swingQuit'); assert.equal(d.clip,null); assert(d.pose)
  d = c.update(.4,aloft('air',-4),5)
  assert.equal(d.state,'fall'); assert.equal(d.clip,'jump_from_idle_high')
  // Straight into a landing cuts the release out.
  const landed = spiderController()
  landed.update(TICK,aloft('swing',0,{hand:1}),5)
  landed.update(TICK,aloft('swing',0,{hand:1}),5)
  d = landed.update(TICK,aloft('land',0,{impact:4}),0)
  assert.equal(d.state,'land','a swing that meets the ground lands, no release')
  assert.equal(d.clip,bySpeed.land.under,'and the landing keeps its own clip')
})

test('without the bridge the swing falls back to its original clips',() => {
  const c = spiderController({pose:false})
  let d = c.update(TICK,aloft('swing',0,{hand:1}),5)
  assert.equal(d.state,'swingStart'); assert.equal(d.clip,'swing_start_basic')
  assert(!d.pose,'the fallback plays clips, like any missing asset would')
  c.finish()
  d = c.update(TICK,aloft('swing',0,{hand:1}),5)
  assert.equal(d.state,'swing'); assert.equal(d.clip,'swing_basic_idle')
  c.finish()
  d = c.update(TICK,aloft('air',-4),5)
  assert.equal(d.state,'swingQuit'); assert.equal(d.clip,'swing_quit')
})

test('a wall is reached, hung on, run along, and left by the ground',() => {
  const c = spiderController()
  let d = c.update(TICK,aloft('wall',0),0)
  assert.equal(d.state,'wallIn'); assert.equal(d.clip,'idle_to_wall_idle')
  c.finish()
  d = c.update(TICK,aloft('wall',0),0)
  assert.equal(d.state,'wall'); assert.equal(d.clip,'wall_idle'); assert(d.loop)
  d = c.update(TICK,aloft('wall',0,{move:'wallrun'}),8)
  assert.equal(d.state,'wallRun'); assert.equal(d.clip,'wall_run')
  d = c.update(TICK,aloft('wall',0),0)
  assert.equal(d.state,'wall')
  // Down to the street: the dismount plays first.
  d = c.update(TICK,ground(0),0)
  assert.equal(d.state,'wallOut'); assert.equal(d.clip,'wall_move_to_ground')
  c.finish()
  d = c.update(TICK,ground(0),0)
  assert.equal(d.state,'idle')
})

test('a leap off a wall is air, not a dismount',() => {
  const c = spiderController()
  c.update(TICK,aloft('wall',0),0)
  c.update(TICK,aloft('wall',0),0)
  c.finish()
  c.update(TICK,aloft('wall',0),0)
  const d = c.update(TICK,aloft('air',6),0)
  assert.equal(d.state,'rise','leaving the wall upward never plays wallOut')
})

test('a web zip and a vault play as their own states',() => {
  const c = spiderController()
  // The wire files a zip under the swing it came from; the local view calls
  // it air. Both reach the same clip.
  let d = c.update(TICK,aloft('swing',2,{move:'zip'}),9)
  assert.equal(d.state,'zip'); assert.equal(d.clip,'grapple_to_run')
  d = c.update(TICK,aloft('air',2,{move:'zip'}),9)
  assert.equal(d.state,'zip'); assert(!d.changed)
  const v = spiderController()
  d = v.update(TICK,aloft('vault',0),2)
  assert.equal(d.state,'vault'); assert.equal(d.clip,'jump_over_obstacle1')
})

test('a missing clip falls down its chain, and an empty pack holds the pose',() => {
  const without = new Set(Object.keys(states).flatMap(s => chains[s]))
  without.delete('run')
  const c = spiderController({available:without})
  c.update(TICK,ground(0),0)
  c.update(TICK,ground(8),8)
  assert.equal(c.state,'run'); assert.equal(c.clip,'walk','no run in the pack: walk plays')
  const empty = spiderController({available:new Set()})
  const d = empty.update(TICK,ground(0),0)
  assert.equal(d.clip,null); assert(d.hold,'an empty pack holds the last pose')
})

test('a paused remote player is held, not fed',() => {
  const c = spiderController()
  c.update(TICK,ground(4),4)
  const d = c.update(TICK,{...ground(4),paused:true},4)
  assert(!d.changed); assert(d.hold)
})

test('every state resolves to a clip the table knows, and every chain lands',() => {
  const pack = new Set(Object.values(states).flatMap(s => {
    const names=[s.clip,...(s.alt?[s.alt]:[])]
    return names
  }))
  // The pose states' fallback chains play when the bridge is absent: their
  // clips are the pack's, exactly like any other state's.
  for(const name of ['swingStart','swing','swingHead','swingQuit'])
    for(const c of chains[name])pack.add(c)
  for(const name of Object.keys(states)){
    if(states[name].pose){
      // The bridge's states play no clip while it stands; their chains are
      // the pack-only fallback, and those still land on real clips.
      assert(!states[name].clip,name+' is posed, no clip')
      assert(chains[name]?.length,name+' keeps a fallback chain for a pack-only build')
      assert(pack.has(chains[name][0]),name+' chains to its own clip')
      continue
    }
    assert(chains[name]?.length,name+' has a fallback chain')
    assert(pack.has(chains[name][0]),name+' chains to its own clip')
  }
  // Every chain ends somewhere resolvable, and the by-speed picks are real.
  assert(pack.has(bySpeed.jump.over)&&pack.has(bySpeed.jump.under))
  assert(pack.has(bySpeed.land.over)&&pack.has(bySpeed.land.under))
})

test('remote players derive their states from the wire format alone',() => {
  // Encode what a sender would put on the wire, decode it as a receiver
  // does, and feed the machine: the whole remote path without a socket.
  const play = (c,state,speed) => {
    const action = {mode:wire.modes[state.mode],
      move:wire.moves[state.move]||null,
      velocity:{x:state.vx,y:state.vy,z:state.vz},
      windup:state.windup,dive:state.dive,impact:state.impact,
      hand:state.hand,paused:state.paused}
    return c.update(TICK,action,speed)
  }
  const c = spiderController()
  let d = play(c,{mode:wire.SWING,move:0,hand:2,vx:0,vy:0,vz:0},5)
  assert.equal(d.state,'swingStart','a remote swing starts on the bridge')
  assert(d.pose)
  for(let i=0;i<31;i++)d = play(c,{mode:wire.SWING,move:0,hand:2,vx:0,vy:0,vz:0},5)
  assert.equal(d.state,'swing')
  d = play(c,{mode:wire.GROUND,move:0,vx:0,vy:0,vz:0,impact:12},0)
  assert.equal(d.state,'land','a remote swing that meets the ground hard lands')
  c.finish()
  d = play(c,{mode:wire.GROUND,move:0,vx:0,vy:0,vz:0},0)
  assert.equal(d.state,'idle','a soft arrival goes straight to the gait')
  const r = spiderController()
  d = play(r,{mode:wire.AIR,move:0,vx:0,vy:-4,vz:0},9)
  assert.equal(d.state,'fall','a remote descender falls')
  d = play(r,{mode:wire.JUMP,move:0,vx:0,vy:6,vz:0},8)
  assert.equal(d.state,'jump','a remote launch takes off')
  d = play(r,{mode:wire.WALL,move:0,vx:0,vy:0,vz:0},0)
  assert.equal(d.state,'wallIn')
  d = play(r,{mode:wire.AIR,move:wire.WALLRUN,vx:0,vy:0,vz:0},9)
  assert.equal(d.state,'wallRun')
  d = play(r,{mode:wire.VAULT,move:0,vx:0,vy:0,vz:0},2)
  assert.equal(d.state,'vault')
  d = play(r,{mode:wire.GROUND,move:0,vx:0,vy:0,vz:0,windup:true},0)
  assert.equal(d.state,'crouch','a remote windup crouches')
})

test('reset forgets everything, as a leaving player must',() => {
  const c = spiderController()
  c.update(TICK,ground(8),8)
  assert.equal(c.state,'run')
  c.reset()
  assert.equal(c.state,null)
  const d = c.update(TICK,ground(8),8)
  assert.equal(d.state,'run'); assert(d.changed,'a reset controller starts over')
})
