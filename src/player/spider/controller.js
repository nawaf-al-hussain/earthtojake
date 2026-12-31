// The Spider-Man animation state machine.
//
// Pure logic over the movement state the game already has: the motor's action
// for the local player, the same shape rebuilt from the wire by trace.js for
// everyone else. It decides which clip plays and how; the three.js driver
// (index.js) does the mixing. No three.js import here, so the whole machine
// runs in Node tests exactly as it runs in the page — the way room.js does.
//
// Rules of the road, from docs/plans/SPIDER-ANIMATION.md:
//   - animation never moves the player; it only reads what the motor says
//   - the same clip is never restarted by a repeated request: an unchanged
//     decision is a no-op, and a finished one-shot is held, not replayed
//   - speeds carry a hysteresis band, so a pace at the walk/run line does not
//     flicker the gait
//   - a clip missing from the pack falls back along its chain in clips.js
//
// `pick` answers where the state wants to go (a name from clips.js, or null
// to stay); `update` applies the releases (a swing or a wall leaves through
// its exit clip), resolves the clip, and reports one reused decision object.
import {states, chains, bySpeed, speeds} from './clips.js'

const swingFamily = new Set(['swingStart','swing','swingHead','swingQuit'])
const wallFamily = new Set(['wallIn','wall','wallRun','wallOut'])
// States that are themselves off the ground: leaving a wall for one of these
// is a leap, not a dismount, and needs no wallOut.
const airStates = new Set(['jump','rise','fall','dive','zip',
  'swingStart','swing','swingHead','swingQuit'])

// The body is swinging. Two sources report it: the classic motor (mode
// 'swing', its own pendulum) and the SpiderFuser arc, whose swing rides the
// action as `web` (the surface sync in motion/spidey/attach.js — the arc
// owns the root, so the motor's own fields must stay untouched there).
const swinging = action => !!action && (!!action.web || action.mode === 'swing')

// The swing loop's fold, read off the arc the motor actually flies. The
// motor carries no phase field — the arc's shape reaches the animation
// through velocity.y (the descent into and the rise out of the bottom of
// the pendulum), the dive flag the motor sets while the button is held, and
// the smoothed tension the strand reports. The head-down fold belongs to
// the steep descents: it is taken below ENTER m/s of fall, given back above
// EXIT m/s — a 4.5 m/s band a swinging velocity crosses once per arc, not
// once per tick — and either way it is held for DWELL seconds before the
// decision can flip again, so noise at the thresholds cannot oscillate the
// clip. An explicit dive flag always folds at once.
const HEAD = {enter:-8.5, exit:-4, dwell:.45}

// The decision, one object reused every call: the driver reads it, nothing
// else keeps it. `changed` says a new clip must start; `hold` says the state
// wants the current pose kept (a rise whose clip ran out) and the driver
// should leave the mixer alone; `lead` says the clip is the state's launch
// one-shot and must play through once, never looped.
function decision(){return {state:null,clip:null,loop:false,fade:0,timeScale:1,changed:false,hold:false,pose:false,lead:false}}

// The controller. `available` lists the clip names the pack actually has
// (null: they all do). The driver calls `finish()` when the playing one-shot
// reaches its end, so the machine can hand the decision on.
export function spiderController({available=null,pose=true}={}){
  const has = available ? name => available.has(name) : () => true
  // First clip of a state's chain that the pack holds; null when none, which
  // leaves the last pose where it is. A `pose` state answers null outright
  // while the bridge stands (the swing is the game's own procedural rig);
  // without one — a pack-only build — the state falls back down its chain
  // to the original clips, exactly as any missing clip would.
  const resolve = state => {
    if(pose&&states[state]?.pose)return null
    // A state's lead plays before its own clip: the launch one-shot runs
    // through once (the mixer's finished event flips `done`), and only then
    // does the state resolve to its chain — the flight loop after the zip's
    // launch, never the launch looped.
    const entry=states[state]
    if(entry?.lead&&!done&&has(entry.lead))return entry.lead
    for(const candidate of chains[state] ?? [state])if(has(candidate))return candidate
    return null
  }
  let state = null      // the logical state (clips.js `states` keys)
  let age = 0           // seconds in it
  let clip = null       // the clip actually playing
  let done = false      // the playing one-shot has finished
  let lastMode = null   // the mode before this one, for arrivals on the ground
  // The head-down fold's hysteresis bookkeeping: which way the band is
  // decided, and how long the decision has stood (the dwell).
  let headDown = false, headHeld = 0
  const out = decision()

  function pick(action,horizontal){
    const mode=action.mode, move=action.move||null
    const v=action.velocity, vy=v?v.y:0
    // A web zip and a line hoist, however they arrive: the local view draws
    // the zip as air, the wire carries the swing it was filed under, and a
    // hoist is a wire-only move for being pulled up the line. Both outrank
    // the swing they may have been filed under.
    if(move==='zip'&&(mode==='air'||mode==='swing'||mode==='jump'||action.web)){
      if(state==='zip'&&!done)return null
      return 'zip'
    }
    if(move==='hoist'&&(mode==='air'||mode==='swing'||mode==='jump'||action.web))return 'rise'
    // A wall run is filed in the air by the motor (and the wire), whichever
    // way the snapshot carries it.
    if(move==='wallrun')return 'wallRun'
    // Swinging, from either source (see `swinging` above): the start holds
    // while the catch lands, then the loop — or the head-down fold, on a
    // steep descent (see HEAD) or a held dive. A fresh catch always re-opens
    // from the start, even out of a release one-shot still on screen: a hand
    // that just grabbed a line walks the catch, whatever the last swing left
    // playing.
    if(swinging(action)){
      if(state!=='swingStart'&&state!=='swing'&&state!=='swingHead')
        return 'swingStart'
      if(state==='swingStart'&&!done)return null
      return action.dive||headDown?'swingHead':'swing'
    }
    // On a wall: hanging to it. Entering plays the reach.
    if(mode==='wall'){
      if(!wallFamily.has(state))return 'wallIn'
      if((state==='wallIn'||state==='wallOut')&&!done)return null
      return 'wall'
    }
    // Over an obstacle, until the clip has played out.
    if(mode==='vault'){
      if(state==='vault'&&!done)return null
      return 'vault'
    }
    // The takeoff: a run plants differently from standing.
    if(mode==='jump'){
      if(state==='jump'&&!done)return null
      if(state==='rise')return null
      return 'jump'
    }
    // In the air: diving, falling, or cresting with the jump still in the
    // legs. A rise whose clip has finished holds its last pose — the crest
    // of a real jump — rather than replaying.
    if(mode==='air'){
      if(state==='swingQuit'&&!done)return null
      if(state==='wallOut'&&!done)return null
      if(action.dive)return 'dive'
      if(vy<speeds.fallVy)return 'fall'
      if(state==='rise')return null
      return 'rise'
    }
    // The ground was met. A land plays out before the gait returns.
    if(mode==='land'){
      if(state==='land'&&!done)return null
      return 'land'
    }
    // Water: no swimming clips shipped with the asset; the idle loop reads
    // as treading water until one is found (documented limitation).
    if(mode==='swim'){
      if(state==='swim')return null
      return 'swim'
    }
    // On foot: the stop, the crouch, then the gait. A state that arrives on
    // the ground straight from the air — the sender's landing mode never
    // made it into a snapshot — still plays its landing when the wire says
    // the ground was met hard.
    if(mode==='ground'){
      if(state==='land'&&!done)return null
      if(lastMode&&lastMode!=='ground'&&lastMode!=='land'&&lastMode!=='swim'&&
        (action.impact??0)>bySpeed.land.at)return 'land'
      if(state==='stop'&&!done)return null
      if(move==='skid'&&horizontal>speeds.stop&&(state==='run'||state==='walk'||
        (state==='stop'&&done)))return 'stop'
      if(action.windup||move==='perch'){
        if(state==='crouch')return null
        return 'crouch'
      }
      if(horizontal<speeds.rest)return state==='idle'?null:'idle'
      // The gait, with its band: a run drops to a walk under the low line, a
      // walk climbs to a run over the high one, and anything arriving from
      // another state — a landing, a crouch, the stop — crosses at the
      // midpoint between the two.
      if(state==='run')return horizontal<speeds.walk?'walk':null
      if(state==='walk')return horizontal>speeds.run?'run':null
      return horizontal>=speeds.run?'run':'walk'
    }
    return null
  }

  function update(dt,action,horizontal){
    age+=dt
    out.changed=false
    // The head-down fold's band, updated where the seconds live. Outside
    // the swing the fold is simply up; inside it, the dwell must run out
    // before velocity alone may flip the decision (an explicit dive folds
    // at once, both ways).
    headHeld+=dt
    if(swinging(action)){
      const vy=action.velocity?.y??0
      const canFlip=headHeld>=HEAD.dwell
      if(!headDown&&canFlip&&(action.dive||vy<HEAD.enter)){headDown=true;headHeld=0}
      else if(headDown&&canFlip&&!action.dive&&vy>HEAD.exit){headDown=false;headHeld=0}
    }else{
      if(headDown){headDown=false;headHeld=0}
      else headHeld=0
    }
    // A pose state has no clip to finish: it ages out on its own span (a
    // release holds while the bridge hands the body back to the air clips).
    if(!done&&states[state]?.span&&age>=states[state].span)done=true
    if(action&&!action.paused){
      let next=pick(action,horizontal)
      // The releases: leaving the swing family for the air plays the way
      // out, unless the next thing is the landing or the dive, which cut
      // straight to the point; reaching the ground from it means the landing
      // itself; leaving the wall plays the dismount only for the ground — a
      // wall leap is air, and goes straight to its rise or fall. A state
      // already inside its release never releases again.
      if(next){
        if(swingFamily.has(state)&&state!=='swingQuit'&&!swingFamily.has(next)&&
          airStates.has(next)&&next!=='dive')next='swingQuit'
        if(wallFamily.has(state)&&state!=='wallOut'&&!wallFamily.has(next)&&
          !airStates.has(next)&&next!=='vault'&&next!=='land')next='wallOut'
      }
      if(next&&next!==state){state=next;age=0;done=false}
    }
    lastMode=action?action.mode:null
    // The clip that plays: the state's chain, with the by-speed picks for
    // the takeoff and the landing — unless the state is posed (the bridge
    // stands), in which case nothing plays and nothing overrides: a posed
    // state answers no clip in any mode, any impact.
    // The entry read AFTER the pick: a state that changed this frame carries
    // its own clip, loop and fade, not the one it came from.
    const entry=state?states[state]:null
    const posed=!!entry?.pose&&pose
    let wanted=posed?null:state?resolve(state):null
    if(!posed&&state==='jump'&&has(bySpeed.jump.over)&&horizontal>bySpeed.jump.at)
      wanted=bySpeed.jump.over
    if(!posed&&state==='land'&&has(bySpeed.land.over)&&(action?.impact??0)>bySpeed.land.at)
      wanted=bySpeed.land.over
    const pace=entry?.pace||0
    const timeScale=pace>0?Math.min(1.9,Math.max(.7,horizontal/pace)):1
    const changed=wanted!==null&&wanted!==clip
    if(changed)clip=wanted
    out.state=state
    out.clip=wanted
    out.loop=!!entry?.loop
    out.lead=!!entry?.lead&&wanted===entry.lead
    out.fade=entry?.fade??.2
    out.timeScale=timeScale
    out.changed=changed
    out.pose=posed
    out.hold=action?.paused||wanted===null&&state!==null
    return out
  }

  // The driver reports the playing one-shot's end: the state holds until the
  // next decision moves it, and nothing replays on its own.
  function finish(){done=true}
  function reset(){
    state=null;age=0;clip=null;done=false;lastMode=null
    headDown=false;headHeld=0
    out.state=null;out.clip=null;out.changed=false;out.hold=false
  }
  return {update,finish,reset,
    get state(){return state},get clip(){return clip},get done(){return done},
    get age(){return age}}
}
