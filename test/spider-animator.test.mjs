import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {spiderAnimator} from '../src/player/spider/animator.js'

// The mixer level of the animation system — the pack-only fallback driver,
// run here with `pose:false` — with synthetic clips whose names match the
// controller's table, on a three-bone rig: loops pace with speed, one-shots
// complete and hold, changes crossfade, and disposal lets go. With the
// bridge standing (`pose:true`, the default) the same driver starts nothing:
// the last test here pins that.
const rig = () => {
  const root = new T.Group()
  const a = new T.Bone(), b = new T.Bone(), c = new T.Bone()
  a.name = 'one'; b.name = 'two'; c.name = 'three'
  a.add(b); b.add(c); root.add(a)
  const times = [0, .5, 1]
  const clip = (name, node, loop) => new T.AnimationClip(name, 1, [
    new T.QuaternionKeyframeTrack(node + '.quaternion', times,
      loop ? [.5, 0, 0, 1, .71, 0, 0, 1, .5, 0, 0, 1]
           : [.5, 0, 0, 1, .6, 0, 0, 1, .7, 0, 0, 1])])
  const clips = [clip('idle', 'two', true), clip('run', 'two', true),
    clip('parkour_land_big', 'three', false)]
  return {root, clips}
}

const action = (mode = 'ground', extra = {}) => ({mode, move: null,
  velocity: new T.Vector3(0, 0, 0), windup: false, dive: false, impact: 0,
  paused: false, ...extra})

test('a looping state plays, paces and never restarts itself',() => {
  const {root, clips} = rig()
  const mixer = new T.AnimationMixer(root)
  const actions = new Map(clips.map(c => [c.name, mixer.clipAction(c)]))
  const animator = spiderAnimator({mixer, actions, pose:false})
  let d = animator.update(1/60, action(), 0, true)
  assert.equal(d.state,'idle'); assert.equal(d.clip,'idle'); assert(d.changed)
  const before = animator.playing.time
  animator.update(1/60, action(), 0)
  assert.ok(animator.playing.time > before,'the mixer advances')
  // A run at speed: the loop's timeScale tracks the ground speed.
  animator.update(1/60, action('ground'), 13.6)
  assert.equal(animator.state,'run')
  assert.ok(animator.playing.timeScale >= 1.85,'a 13.6 m/s run tops the pace')
  // The same state again: no restart, the clip just carries on.
  const t = animator.playing.time
  animator.update(1/60, action('ground'), 13.6)
  assert.equal(animator.playing.getClip().name,'run')
  assert.ok(animator.playing.time > t,'the clip continued')
  assert.ok(animator.playing.time < t + .05,'and did not restart')
  animator.dispose()
})

test('a one-shot finishes, is reported and is not replayed',() => {
  const {root, clips} = rig()
  const mixer = new T.AnimationMixer(root)
  const actions = new Map(clips.map(c => [c.name, mixer.clipAction(c)]))
  const animator = spiderAnimator({mixer, actions, pose:false})
  animator.update(1/60, action('ground'), 0, true)
  const heavy = {mode:'land', move:null, velocity:new T.Vector3(),
    dive:false, windup:false, paused:false, impact:12}
  const d = animator.update(1/60, heavy, 0)
  assert.equal(d.clip,'parkour_land_big')
  assert.equal(animator.playing.loop, T.LoopOnce,'the land plays once')
  assert.equal(animator.playing.clampWhenFinished,true,'and holds its last pose')
  // Playing it out fires the mixer's finished event, which the machine reads.
  for(let i = 0;i < 70;i++)animator.update(1/60, heavy, 0)
  assert.equal(animator.state,'land','the state holds while the mode does')
  // Then the ground returns and the gait takes over.
  animator.update(1/60, action('ground'), 0)
  assert.equal(animator.state,'idle')
  animator.dispose()
})

test('a state change crossfades from the playing clip, not from nothing',() => {
  const {root, clips} = rig()
  const mixer = new T.AnimationMixer(root)
  const actions = new Map(clips.map(c => [c.name, mixer.clipAction(c)]))
  const animator = spiderAnimator({mixer, actions, pose:false})
  animator.update(1/60, action(), 0, true)
  animator.update(1/60, action(), 0)
  assert.equal(animator.playing.getClip().name,'idle')
  const old = animator.playing
  animator.update(1/60, action('ground'), 8)
  const now = animator.playing
  assert.notEqual(now, old,'the run took over')
  // The fade shows in the effective weight, over the following frames.
  let faded=false
  for(let i=0;i<8;i++){
    animator.update(1/60, action('ground'), 8)
    if(now.getEffectiveWeight()<1||old.getEffectiveWeight()<1)faded=true
  }
  assert.ok(faded,'the crossfade is under way')
  animator.dispose()
})

test('a paused action is held: the mixer does not advance',() => {
  const {root, clips} = rig()
  const mixer = new T.AnimationMixer(root)
  const actions = new Map(clips.map(c => [c.name, mixer.clipAction(c)]))
  const animator = spiderAnimator({mixer, actions, pose:false})
  animator.update(1/60, action(), 0, true)
  const t = animator.playing.time
  animator.update(1/60, {...action(), paused:true}, 0)
  assert.equal(animator.playing.time, t,'a paused remote does not animate')
  animator.dispose()
})

test('reset starts the machine over, and disposal lets the mixer go',() => {
  const {root, clips} = rig()
  const mixer = new T.AnimationMixer(root)
  const actions = new Map(clips.map(c => [c.name, mixer.clipAction(c)]))
  const animator = spiderAnimator({mixer, actions, pose:false})
  animator.update(1/60, action('ground'), 8, true)
  assert.equal(animator.state,'run')
  animator.update(1/60, action(), 0, true)
  assert.equal(animator.state,'idle')
  assert.equal(animator.playing.getClip().name,'idle')
  animator.dispose()
  assert.equal(animator.playing,null,'nothing plays after disposal')
  assert.ok(mixer._actions.length === 0,'the mixer cached nothing')
})

test('with the bridge standing, the driver starts nothing: every state is posed',() => {
  const {root, clips} = rig()
  const mixer = new T.AnimationMixer(root)
  const actions = new Map(clips.map(c => [c.name, mixer.clipAction(c)]))
  const animator = spiderAnimator({mixer, actions})
  // The whole round of modes the motor files: not one clip starts.
  const round = [action(), action('ground'), {mode:'jump', move:null,
      velocity:new T.Vector3(0,6,0), dive:false, windup:false, paused:false, impact:0},
    {mode:'air', move:null, velocity:new T.Vector3(0,-4,0), dive:false,
      windup:false, paused:false, impact:0},
    {mode:'land', move:null, velocity:new T.Vector3(), dive:false,
      windup:false, paused:false, impact:12},
    {mode:'swing', move:null, velocity:new T.Vector3(), dive:false,
      windup:false, paused:false, impact:0, hand:1},
    {mode:'wall', move:null, velocity:new T.Vector3(), dive:false,
      windup:false, paused:false, impact:0},
    {mode:'vault', move:null, velocity:new T.Vector3(), dive:false,
      windup:false, paused:false, impact:0},
    {mode:'swim', move:null, velocity:new T.Vector3(), dive:false,
      windup:false, paused:false, impact:0}]
  let last=null
  for(const a of round){
    const d = animator.update(1/60, a, 4, last===null)
    assert(d.pose,'every state is posed: '+a.mode)
    assert.equal(d.clip,null,'no clip in '+a.mode)
    assert.equal(animator.playing,null,'nothing plays in '+a.mode)
    last=d
  }
  // And the mixer holds nothing afterwards.
  animator.dispose()
  assert.equal(animator.playing,null)
})
