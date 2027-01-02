import { Vector3, MathUtils } from 'three'
import { loop } from './motion/loop.js'
import { momentum } from './motion/momentum.js'
import { geometry } from './motion/geometry.js'
import { body } from './motion/body.js'
import { limits } from './motion/limits.js'
import { wallRide } from './motion/bank.js'
import { awning } from './motion/awning.js'
import { strand } from './motion/strand.js'
import { parkour } from './motion/parkour.js'
import { water } from './motion/water.js'
import { winds } from './motion/wind.js'
import { zipline, ZIP } from './motion/zip.js'
import { tether } from './motion/tether.js'
import { stance } from './motion/stance.js'
import { wallRun } from './motion/wallrun.js'

// Bumped whenever a change to the movement would alter a timed run. Each
// leaderboard row records the version it was set on; boards carry over.
export const PHYSICS_VERSION = '3.5'

export const G = 23.5
const { clamp } = MathUtils
const home = new Vector3(-1.5,0,13.5)
const flat = v => Math.hypot(v.x,v.z)
const onFoot = state => state === 'ground' || state === 'land'
const pace = input => input.walk ? 2.55 : input.run ? 17.4 : 7.6
// Free flight: below AIR_HOP m/s a jump is steered directly. Above
// AIR_CARRY the path can only be bent, by AIR_LEAN m/s² of sideways pull
// and never faster than AIR_TURN rad/s.
// A swing chain cruises at SWING_PACE m/s and earns up to SWING_FLOW more
// from well-timed releases.
const SWING_PACE = 35, SWING_FLOW = 25
// Landing faster than SKID m/s skids, faster than ROLL rolls. The slide
// lasts about a fixed time, a little longer for the fastest landings, so
// its length grows with the speed.
const SKID = 12.5, ROLL = 24, SKID_TIME = .38, ROLL_TIME = .66
// A tap of dive within TUCK seconds of a hard touchdown, stick held, rolls
// it clean: the roll bites at CLEAN_BITE of its usual brake and a jump out of
// it leaps as from a slide. A second tap inside TUCK_WAIT earns nothing.
const TUCK = .2, TUCK_WAIT = .5, HARD = 27, CLEAN_BITE = .35
// The pace a sprint takes over the lip of a climb.
const CREST = 9
// A tap of dive at a run drops into a slide on the speed already there.
const SLIDE_FROM = 10, SLIDE_OUT = 6, SLIDE_TIME = .75, SLIDE_DRAG = 11
// Jumping out of one springs long and low.
// Jump during a sprinting vault is held until VAULT_TOP seconds in, when
// she is over the obstacle, and springs from there the same way. So is Jump
// while sprinting up and over a roof edge, which otherwise kicks her off.
// Pressed within EARLY_REACH metres below the edge it waits EARLY_WAIT for
// the climb to top out; if the face carries on instead, it is the kick.
const VAULT_TOP = .17, EARLY_REACH = 2.5, EARLY_WAIT = .3
const LEAP_PUSH = 5, LEAP_LIFT = 20
// Jumping out of a brace kicks off the face instead of into it.
const KICK_PUSH = 15, KICK_LIFT = 23
const AIR_HOP = 9, AIR_CARRY = 17, AIR_LEAN = 13, AIR_TURN = .8
// Gliding: hold the glide key in free flight, on the way down. `lift` is the
// share of gravity the wing cancels and `fall` the sink rate it settles at.
// Whatever fall speed is shed above that is flared into forward speed,
// `flare` m/s² at most and `gain` of its energy kept; the usual cap on
// travel over the ground still applies. `turn` and `lean` widen the same
// bend of the path that free flight has. `fuel` seconds of glide are spent
// in the air and `refill` seconds earned per second on foot or on a line.
const GLIDE = {lift:.78, fall:9, flare:46, gain:.55, turn:2.4, lean:2.2, fuel:6, refill:1.5}
// The swing button thrown sideways asks for the next corner on that side.
// The request stands for FLICK.wait seconds, or until a corner already in
// sight arrives, and the view is carried round with the turn.
const FLICK = {wait:.3, most:1.5, every:.05, settle:.6}
// A held swing line is cut once something has stood between the hand and
// the grip for HIDDEN seconds running: a brush past a cornice or a roof's
// bulkhead leaves it on, a wall that stays in the way does not.
const HIDDEN = .2
const wrap = angle => Math.atan2(Math.sin(angle),Math.cos(angle))

export function createMotor(ctx) {
  const geo = geometry(ctx,home)
  const waterAt = ctx.crossing ? ctx.waterAt || ((x,z) => z < -135 && z > -662) : null
  const {wind,leaving,boundary} = winds(ctx)
  const feet = body(geo,waterAt,leaving,ctx.pond)
  const p = new Vector3(), v = new Vector3(), ride = new Vector3()
  const grade = new Vector3(), toeGrade = new Vector3()
  const nearby = [], contact = {y:0,grade:null,stairs:false}
  const beam = new Vector3(), along = new Vector3()
  const leant = new Vector3()
  const chest = new Vector3(), probe = new Vector3()
  const slingFrom = new Vector3(), slingTo = new Vector3(), slingMid = new Vector3()
  const action = {met:9, brink:0, brace:null, room:9, slant:0, left:9, right:9, back:9, kick:null, mode:'ground', age:0, velocity:v, hand:0, anchor:null,
    wall:null, support:null, grade:null, sample:null, impact:0, tension:0, dive:false, touchdown:Infinity, rise:0, crest:0,
    boundary:false, ascent:null, hoist:null, holdDist:0, releaseRise:0,
    move:null, moveAge:0, flow:0, slack:0, releaseQuality:0, releaseAge:Infinity, hang:0, speed:0, swivel:0,
    cornerLeft:null, cornerRight:null, runWall:null, gliding:false, glide:1, trickGate:false, trickAim:null, sprint:false, sling:null, loop:null, ledge:null}
  // `geo` answers what stands where, for whatever asks without moving (courses/place.js).
  const motor = {position:p, velocity:v, yaw:Math.PI, runSpeed:0, action, reset, step, cast:geo.cast, geo, street:feet.street,
    limits:limits(geo)}
  const river = waterAt && water(waterAt,feet,p,v,action,ctx.pond)
  const canopy = awning(geo,p,v)
  const rope = strand(geo,feet,p,v,action)
  const over = loop(feet,p,v,action)
  const ascent = wallRide(geo,feet,p,v,action,rope)
  const walls = parkour(geo,feet,p,v,action,wind)
  const zip = zipline(geo,feet,p,v,action)
  const corner = tether(geo,feet,p,v,action)
  const runner = wallRun(geo,feet,p,v,action,G)
  const intent = new Vector3(), heading = new Vector3(), forward = new Vector3(), backward = new Vector3()
  const course = new Vector3(), delta = new Vector3()
  const launch = new Vector3(), deck = new Vector3()
  const overhead = new Vector3(), blockedCourse = new Vector3(), into = new Vector3()
  let pushOff, shoulder, lastYaw, lastPitch, aiming, stepDown
  let blocked, apex, braced, heldDive, dropping, faceTime, lastFace
  let support, grace, buffer, leapTime, wallWait, lastJump, lastGrip, pushing, recast, toe
  let leaning = null
  let kong = 0, early = 0, topped = false, clean, tuck, tuckWait, ducked, lastDive, line, tapped, eta, slide, landed, flicked, level, stalled
  // The trick command's presentation gate: pressed once it opens, pressed
  // again it closes, a landing closes it. The poses read it to answer the
  // player with the flourish vocabulary; the motor itself never moves for
  // it, so flight, clock and race run the same with or without.
  let trickGate = false
  // `gliding`: the wing is out this tick. `fuel`: seconds of glide left.
  let gliding = false, fuel = GLIDE.fuel
  let flick, flickAge, flickTry, view, viewHold, settle, settleYaw, lastView, drift, coast, cling, snag, crest, shove
  // One press of the swing button is one line. `caught`: this press has
  // had its line. `spent`: that line is gone and the button is still
  // down, so it counts as up until it is let go, by hand or for a dive.
  let caught, spent, holding
  // How long the line has been out of sight, and whether that began, or
  // a line was lost, in a dive.
  let hidden, hiddenInDive, lostInDive

  // A move is the finer state within a mode: zip, point, launch, corner,
  // skid or roll. The mode itself stays one the rig already knows.
  function move(name) {
    if (action.move === name) return
    action.move = name
    action.moveAge = 0
    const legacy = name && stance(name)
    if (legacy && legacy !== action.mode && !(onFoot(legacy) && onFoot(action.mode))) {
      action.mode = legacy
      action.age = 0
    }
  }

  // Drop a line that belongs to a move rather than to the swing.
  function endLine() {
    if (!line) return
    line = null
    action.anchor = null
    action.hand = 0
    action.tension = 0
  }

  function mode(name) {
    action.move = null
    lastFace = null
    stepDown = false
    if (name === 'ground' || name === 'land') trickGate = false
    if (name !== 'jump') pushOff = shoulder = null
    if (name !== 'wall') action.lip = null
    if (name !== 'wall' && name !== 'vault') action.wall = action.ironwork = null
    if (name !== 'land' && name !== 'swim') action.impact = 0
    if (name !== 'vault') action.rise = action.crest = kong = 0
    if (name !== 'wall' && name !== 'vault') early = 0
    // Whether this vault is the top of a climb.
    else topped = action.mode === 'wall'
    action.mode = name
    action.age = 0
  }

  function reset(position=home,yaw=Math.PI,start=0) {
    if (Array.isArray(position)) p.fromArray(position)
    else p.copy(position)
    v.set(0,0,0)
    motor.yaw = yaw
    motor.runSpeed = grace = buffer = wallWait = pushing = recast = 0
    alley = null
    wound = 0
    slingAt = [null,null]
    slingFlight = 0
    slingArmed = false
    over.end()
    ledge = action.ledge = null
    braced = 0
    heldDive = dropping = toe = false
    leapTime = 100
    lastYaw = lastPitch = null
    aiming = 0
    launch.set(0,0,0)
    lastJump = lastGrip = blocked = tapped = landed = flicked = coast = ducked = lastDive = false
    clean = false
    tuck = tuckWait = 0
    leaning = null
    action.kick = null
    caught = spent = holding = false
    hidden = 0
    hiddenInDive = lostInDive = false
    gliding = false
    fuel = GLIDE.fuel
    action.gliding = false
    action.glide = 1
    cling = snag = crest = shove = 0
    flick = flickAge = flickTry = settle = action.swivel = drift = 0
    viewHold = lastView = null
    line = null
    eta = Infinity
    slide = stalled = 0
    level = p.y
    zip.reset()
    corner.reset()
    action.move = null
    action.moveAge = 0
    action.impactSpeed = action.landSpeed = 0
    action.cornerLeft = action.cornerRight = null
    feet.reset()
    geo.update(start,p)
    river?.reset()
    feet.separate(p)
    // A requested start can be buried between several stacked roof caps.
    if (!feet.clear(p.x,p.y,p.z)) p.y = feet.below(p.x,1e4,p.z)?.y ?? p.y
    support = feet.below(p.x,p.y+.055,p.z,.11)
    if (support) {
      p.y = support.y
      v.set(support.vx,support.s?.vy || 0,support.vz)
    }
    rope.release()
    rope.reset()
    canopy.clear()
    ascent.clear()
    runner.clear()
    walls.reset()
    const swimming = river?.contact()
    if (swimming) {
      support = null
      v.set(0,0,0)
    }
    mode(swimming ? 'swim' : support ? 'ground' : 'air')
    apex = p.y
    action.ironCast = null
    action.drop = action.catchSpeed = 0
    action.flow = action.releaseQuality = action.hang = 0
    action.releaseAge = Infinity
    action.catchAge = Infinity
    action.clearance = support || swimming ? 0 : 150
    action.impact = 0
    action.wetTouch = false
    river?.observe()
    platform()
    action.dive = action.boundary = action.windup = false
    action.touchdown = Infinity
  }

  // Metres to the first face ahead, from a point `side` metres to her left.
  function ahead(side) {
    const fx = Math.sin(motor.yaw), fz = Math.cos(motor.yaw)
    chest.set(p.x+fz*side,p.y+.45,p.z-fx*side)
    probe.set(chest.x+fx*1.6,chest.y,chest.z+fz*1.6)
    const d = geo.cast(chest,probe,.02,false)
    return d < 1.59 ? d : 9
  }

  // Metres to a face at her shoulder, on the left (1) or the right (-1).
  function beside(side) {
    const sx = Math.cos(motor.yaw)*side, sz = -Math.sin(motor.yaw)*side
    chest.set(p.x,p.y+1,p.z)
    probe.set(p.x+sx*.8,p.y+1,p.z+sz*.8)
    const d = geo.cast(chest,probe,.02,false)
    return d < .79 ? d : 9
  }

  function face(x,z,dt,rate=23) {
    if (Math.abs(x)+Math.abs(z) < .02) return
    const turn = Math.atan2(x,z)-motor.yaw
    const error = Math.atan2(Math.sin(turn),Math.cos(turn))
    motor.yaw += clamp(error*(1-Math.exp(-rate*dt)),-14*dt,14*dt)
  }

  function takeOff(vertical) {
    v.y = vertical
    toe = false
    launch.copy(v)
    support = null
    grace = buffer = leapTime = 0
    mode('jump')
  }

  function jump(grip,run) {
    const x = support?.vx || 0, z = support?.vz || 0
    const speed = Math.hypot(v.x-x,v.z-z)
    const go = flat(intent) > .05
    const kick = grip ? (run ? 25 : 19) : go ? (run ? 19 : 12.5) : speed
    if (grip || go) {
      const carry = Math.max(speed,kick)
      // During a quick touchdown, continue the arc through the next step.
      if (grip && speed > 10 && (v.x-x)*heading.x+(v.z-z)*heading.z > speed*.75) {
        v.x = x+(v.x-x)*carry/speed
        v.z = z+(v.z-z)*carry/speed
      } else {
        v.x = x+heading.x*carry
        v.z = z+heading.z*carry
      }
    }
    let lift = grip ? (run ? 22 : 18) : go ? (run ? 24.5 : 21) : 18.5
    if (!grip && go && (action.move === 'slide' || clean && action.move === 'roll')) {
      v.x = x+heading.x*(Math.max(speed,kick)+LEAP_PUSH)
      v.z = z+heading.z*(Math.max(speed,kick)+LEAP_PUSH)
      lift = LEAP_LIFT
    }
    takeOff(lift+(support?.s?.vy || 0))
  }

  // Wall to wall: a kick with a wall facing it carries straight across.
  let alley = null, crossing = 0
  // The slingshot: how long she has been wound up, and the anchors the
  // city really took, held past the release through the yank.
  let wound = 0
  let slingAt = [null,null], slingFlight = 0, slingArmed = false
  // The anchor hunt, tiered so the city itself decides where a line can
  // live: first the near cone each arm sweeps ahead (lampposts, railings,
  // signs, parapets — the ray it has always cast), then a wider, farther
  // cone against the static city, then the rim of her own footing — the
  // bare roof's edge ahead, a real step down — and when even the rim is
  // out of reach, the ground a real step below. Nothing is fabricated:
  // every anchor is the first solid its own ray really met.
  const SLING_NEAR = 4.5, SLING_FAR = 30, SLING_DROP = 2.5
  function slingProbe(ox,oy,oz,tx,ty,tz) {
    slingFrom.set(p.x+ox,p.y+1.5+oy,p.z+oz)
    slingTo.set(p.x+tx,p.y+1.5+ty,p.z+tz)
    const ax = slingTo.x-slingFrom.x, ay = slingTo.y-slingFrom.y, az = slingTo.z-slingFrom.z
    const span = Math.sqrt(ax*ax+ay*ay+az*az), ux = ax/span, uy = ay/span, uz = az/span
    slingTo.set(slingFrom.x+ux*(span+3),slingFrom.y+uy*(span+3),slingFrom.z+uz*(span+3))
    const hit = geo.cast(slingFrom,slingTo,.05,false)
    if (!(hit > SLING_NEAR && hit < span+3-.001)) return null
    return new Vector3(slingFrom.x+ux*hit,slingFrom.y+uy*hit,slingFrom.z+uz*hit)
  }
  // Her own rim: where the surface under her feet ends a real step down
  // within reach — the roof's edge when no building, post or prop takes
  // the cones. The aim is marched for where the footing ends, the lip
  // refined by bisection, the anchor the surface's own last solid — the
  // parapet's top where a parapet stands, the deck's edge where it does
  // not. Both arms take the one lip: the pair reads a Y. The footing she
  // stands on is never the anchor; its ending edge is the one honest
  // exception the owner asked for, and it keeps every guard — a real
  // step down, well out from her feet.
  function slingEdge(hx,hz) {
    const dropY=(x,z)=>{
      slingFrom.set(x,p.y+1.2,z)
      slingTo.set(x,p.y-28,z)
      const hit=geo.cast(slingFrom,slingTo,.05,false)
      return hit>.01 ? p.y+1.2-hit : null
    }
    const foot=dropY(p.x,p.z)
    if (foot==null) return null
    let lo=0, hi=-1
    for (let d=SLING_NEAR+1;d<=SLING_FAR+4;d+=4) {
      const y=dropY(p.x+hx*d,p.z+hz*d)
      if (y==null||y<foot-SLING_DROP) { hi=d; break }
      lo=d
    }
    if (hi<0) return null
    while (hi-lo>.25) {
      const mid=(lo+hi)/2, y=dropY(p.x+hx*mid,p.z+hz*mid)
      if (y==null||y<foot-SLING_DROP) hi=mid; else lo=mid
    }
    if (lo<SLING_NEAR) return null
    const y=dropY(p.x+hx*lo,p.z+hz*lo)
    return y==null ? null : new Vector3(p.x+hx*lo,y,p.z+hz*lo)
  }
  function slingHunt(side,hx,hz,edge) {
    // The arm's own side of forward.
    const rx = hz*side, rz = -hx*side
    // The near cone: eleven metres out, 4.5 to the side, a shade up.
    const near = slingProbe(0,0,0,hx*11+rx*4.5,2.1,hz*11+rz*4.5)
    if (near) return near
    // The far cone: the same hunt wider and farther — ±28° and ±40°, out
    // to 30 m — facades and towers the near ray shoots past.
    for (const yaw of [.49,.70]) {
      const c = Math.cos(yaw), s = Math.sin(yaw)
      const far = slingProbe(0,0,0,(hx*c+rx*s)*SLING_FAR,SLING_FAR*.09,(hz*c+rz*s)*SLING_FAR)
      if (far) return far
    }
    // Her own rim: the bare roof's edge ahead takes the line — both arms
    // share the one lip, the pair reading a Y.
    if (edge) return edge
    // The ground a real step below: when nothing vertical takes a line —
    // a deck's edge over a lower roof, a pier over the water — the arm's
    // ray drops onto the ground ahead. Her own footing is no anchor: the
    // first drop is cast from her hand, and where the deck itself gets in
    // the way first, the retry is cast from past it — and an anchor is
    // only taken a real step below her feet.
    const down = slingProbe(0,0,0,hx*12+rx*4.5,-9.5,hz*12+rz*4.5) ||
      slingProbe(hx*4.2,0,hz*4.2,hx*12+rx*4.5,-9.5,hz*12+rz*4.5)
    if (down && down.y < p.y-SLING_DROP) return down
    return null
  }
  function sling(charge) {
    const x = support?.vx || 0, z = support?.vz || 0
    const hx = forward.x, hz = forward.z
    // The yank aims through the anchors — the midpoint of the lines the
    // city really took — and falls back to the heading alone only if the
    // anchor sits almost overhead. A single line is no slingshot: it
    // hauls her at its own anchor, a shorter honest pull, its release
    // reading softer; only a pair carries the full wind. The push itself
    // never falls short.
    let dx = hx, dz = hz
    let push = 32+28*charge, lift = 26+12*charge, base = .75
    const held = slingAt.filter(Boolean)
    if (held.length === 1) {
      push = 21+15*charge
      lift = 17+9*charge
      base = .6
    }
    if (held.length) {
      slingMid.set(0,0,0)
      for (const a of held) slingMid.add(a)
      slingMid.multiplyScalar(1/held.length)
      const mx = slingMid.x-p.x, mz = slingMid.z-p.z, d = Math.hypot(mx,mz)
      if (d > 2) { dx = mx/d; dz = mz/d }
    }
    motor.yaw = Math.atan2(dx,dz)
    // The owner's word: the pull is even stronger — a full wind carries her
    // at 60 across the roofs, and the arc climbs with it.
    v.x = x+dx*push
    v.z = z+dz*push
    takeOff(lift)
    move('launch')
    action.releaseQuality = base+.25*charge
    action.releaseAge = 0
    action.releaseRise = v.y
    action.flow = Math.min(1,action.flow+.25*charge)
    // The lines hold drawn through the yank until she is past them.
    slingFlight = .55
    wound = 0
  }

  function catchWall(contact,walking=false,planted=false,press=intent,flow=false) {
    if (dropping || wallWait > 0 || !walls.catchWall(contact,press,buffer > 0,walking,planted,flow)) return false
    rope.release()
    support = null
    braced = pushing = grace = buffer = 0
    motor.yaw = Math.atan2(-action.wall.x,-action.wall.z)
    // Holding walk into an edge within arm's reach, she takes it by the hands
    // instead of going over.
    const reach = walls.top()-p.y
    if (clutching && reach > .3 && reach < 2.3 && walls.along(p.x,p.z)) {
      ledge = walls.top()
      action.ledge = 0
      v.set(0,0,0)
      mode('wall')
    } else if (walls.short() || walls.canVault()) mode('vault')
    else mode('wall')
    return true
  }

  // The planted foot can be across a ridge before the pelvis. Sample the
  // heel or toe separately there. The result is reused on the next call.
  function sample(x,z) {
    const floor = feet.below(x,p.y+1,z,2,.055)
    if (!floor) return null
    contact.y = floor.y
    contact.grade = geo.grade(floor.s,x,toeGrade)
    contact.stairs = !!floor.s?.stairs
    return contact
  }

  function nearSlope() {
    for (const s of geo.query(p.x-.62,p.z-.62,p.x+.62,p.z+.62,nearby,p.y-1,p.y+1))
      if (s.player && (s.slope || s.stairs) && Math.abs(geo.top(s,p.x,p.z)-p.y) < 1 &&
          geo.overlap(s,p.x,p.z,.62)) return true
    return false
  }

  function platform() {
    const s = support?.s
    // A capsule can be supported slightly off the centre of a narrow
    // rail. Give the feet the actual tread line, even at a change of grade.
    if ((s?.tag === 'bridge' || s?.tag === 'handrail') && s.w < .68 && s.d > 2.1 && !s.r) {
      const cross = (s.x-p.x)*s.cos-(s.z-p.z)*s.sin
      // Signed distance to the splice collar at the nearer segment end.
      const d = (p.x-s.x)*s.sin+(p.z-s.z)*s.cos
      action.beam = beam.set(s.cos*cross,0,-s.sin*cross)
      action.beamAxis = along.set(s.sin,0,s.cos)
      action.beamRadius = s.w*.5
      action.beamJoint = (d<0?-1:1)*(s.d*.5-.004-Math.abs(d))
    } else {
      action.beam = action.beamAxis = null
      action.beamRadius = 0
      action.beamJoint = null
    }
    action.grade = geo.grade(s,p.x,grade)
    action.sample = support && (action.grade || nearSlope()) ? sample : null
    if (s?.dynamic) {
      action.support = ride.set(support.vx,s.vy,support.vz)
      deck.set(s.x,s.yaw,s.z)
    } else action.support = null
  }

  function follow(dt) {
    const s = support.s
    const dx = s.x-deck.x, dz = s.z-deck.z
    if (dx*dx+dz*dz > (dt*30)**2) return
    // Axis-aligned traffic boxes swap their width and depth at turns.
    // Recover the small relative turn between the two roof frames.
    const angle = s.yaw-deck.y
    const yaw = angle-Math.round(angle/(Math.PI/2))*(Math.PI/2)
    const c = Math.cos(yaw)-1, q = Math.sin(yaw)
    const x = p.x-deck.x, z = p.z-deck.z
    const vx = (dx+x*c+z*q)/dt, vz = (dz+z*c-x*q)/dt
    v.x += vx-support.vx
    v.z += vz-support.vz
    support.vx = vx
    support.vz = vz
  }

  function straight(input) {
    return input.y === 1 && !input.x && !input.walk && !input.jump && !input.dive &&
      !input.dx && !input.dy && aiming <= 0 && !action.boundary
  }

  // The elevated railway piers have a wider plinth. Only help on a
  // square approach. Keep the requested direction for aim and facing.
  function passPier(input,rising) {
    const hx = heading.x, hz = heading.z
    if (!straight(input) || support.s?.dynamic || p.y >= 0 || Math.max(Math.abs(hx),Math.abs(hz)) < .994) return
    const top = p.y+(rising ? 13 : 1.69)
    for (const s of geo.query(p.x-5,p.z-5,p.x+5,p.z+5,nearby,p.y-.01,top)) {
      if (s.tag !== 'rail' || s.roof || s.dynamic || !s.player || s.h < 4 || s.yaw || Math.max(s.w,s.d) > 1.2) continue
      const base = nearby.find(q => q.tag === 'prop' && q.x === s.x && q.z === s.z && q.player && !q.dynamic)
      if (!base) continue
      const dx = s.x-p.x, dz = s.z-p.z
      if (rising) {
        // On the plinth the shaft can pin an upward launch against the
        // underside of the tracks. Tuck around the nearer edge as we rise.
        if (support.s !== base || !nearby.some(q => q.tag === 'rail' && q.roof && q.player &&
          q.minY > p.y+3 && geo.overlap(q,s.x+hx*2,s.z+hz*2,.01))) continue
        const hit = geo.overlap(s,p.x,p.z,.36)
        if (!hit || hit.nx*hx+hit.nz*hz > -.994) continue
        const offset = hit.nz*dx-hit.nx*dz
        const width = (Math.abs(hit.nz)*s.w+Math.abs(hit.nx)*s.d)*.5
        const tuck = (Math.sign(offset) || 1)*(width+.37)-offset
        const x = p.x-tuck*hit.nz, z = p.z+tuck*hit.nx
        if (feet.clear(x,p.y,z)) shoulder = new Vector3(x,0,z)
        return
      }
      const ahead = dx*hx+dz*hz, offset = dx*hz-dz*hx
      if (ahead < 1.2 || ahead > 4.45 || v.dot(heading) < .87*flat(v)) continue
      const width = (Math.abs(hz)*base.w+Math.abs(hx)*base.d)*.5
      const depth = (Math.abs(hx)*base.w+Math.abs(hz)*base.d)*.5
      const need = width+.38-Math.abs(offset)
      const bend = need/Math.max(.03,ahead-depth-.35)
      // Leave glancing blows, late approaches and crowded passages alone.
      if (need < .03 || bend > .48 || need < .31 && Math.abs(v.x*hz-v.z*hx) < .02) continue
      if (nearby.some(q => q !== s && q !== base && !q.dynamic && q.player && q.maxY > p.y+.235 &&
        geo.overlap(q,s.x-hx*1.7,s.z-hz*1.7,2.65))) continue
      const hand = Math.sign(offset) || 1
      if (!feet.clear(s.x-hz*hand*(width+.39),p.y,s.z+hx*hand*(width+.39))) continue
      delta.set(hx-hz*hand*bend,0,hz+hx*hand*bend).setLength(pace(input))
      return
    }
  }

  // Repeated pushes into a flat face can rebuild a sideways run after
  // the impact. Keep a slow slide and release it near the end of the face.
  // The normal response to traffic and movement on a vehicle stay intact.
  function dampSlide({s,nx,nz},input) {
    const inward = -nx*heading.x-nz*heading.z
    const side = Math.abs(nx*s.cos-nz*s.sin)
    if (inward <= .968 || s.r || side > 1e-6 && side < .999999) return 0
    const width = side > .5 ? s.d : s.w
    const along = intent.x*nz-intent.z*nx
    const edge = width*.5-Math.sign(along)*((p.x-s.x)*nz-(p.z-s.z)*nx)
    if (width < .7 || edge <= .24) return 0
    const press = MathUtils.smoothstep(inward,.968,.995)*MathUtils.smoothstep(edge,.24,.6)*
      (1-MathUtils.smoothstep(Math.abs(input.x || 0)/Math.max(.05,flat(intent)),0,.18))
    const stride = Math.abs(along)*pace(input)
    const limit = stride-press*Math.max(0,stride-.4)
    const tangent = clamp(v.x*nz-v.z*nx,-stride,stride)
    if (!press || stride <= .4 || Math.abs(tangent) <= limit) return 0
    const slide = (tangent-clamp(tangent,-limit,limit))*MathUtils.smoothstep(faceTime,.15,.3)
    v.x -= nz*slide
    v.z += nx*slide
    return press
  }

  function walk(dt,input,grip) {
    const driver = support.s?.dynamic && support.s.tag === 'car' ? support : null
    if (driver) follow(dt)
    delta.copy(intent).multiplyScalar(pace(input))
    // A dance glide: slide straight back without turning to face it,
    // and stop short of any edge rather than glide off the roof.
    if (input.glide && action.mode === 'ground') {
      backward.set(-Math.sin(motor.yaw),0,-Math.cos(motor.yaw))
      // Read-only probes: sample() would overwrite the shared toe contact.
      const level = d => {
        const floor = feet.below(p.x+backward.x*d,p.y+1,p.z+backward.z*d,2,.055)
        return floor && Math.abs(floor.y-p.y) < .12
      }
      if (level(.45) && level(.9)) delta.addScaledVector(backward,input.glide)
    }
    if (action.mode === 'ground' && (input.run || input.grip)) passPier(input,false)
    const rx = v.x-support.vx, rz = v.z-support.vz, pace0 = Math.hypot(rx,rz)
    // Speed the feet cannot use has to go somewhere: a fast landing is
    // rolled out, a quicker one skids, and so does a stop from a sprint.
    const wanted = pace0 > .1 ? Math.max(0,(delta.x*rx+delta.z*rz)/pace0) : 0
    delta.x += support.vx-v.x
    delta.z += support.vz-v.z
    // Keep the first skid when touching down, then blend into the stride.
    const remaining = .35-action.age
    if (landed && !grip && !driver) {
      const spare = slide-wanted
      clean &&= slide > SKID && flat(intent) > .05
      if (clean || slide > ROLL && spare > 6) move('roll')
      else if (slide > SKID && spare > 5) move('skid')
    } else if (!action.move && action.mode === 'ground' && !driver && !grip && flat(intent) < .05 &&
        pace0 > SKID && !input.walk) {
      slide = pace0
      move('skid')
    }
    landed = false
    if (ducked && input.run && action.mode === 'ground' && !action.move && !driver && !grip &&
        !support.s?.dynamic && pace0 > SLIDE_FROM) move('slide')
    if (action.move === 'slide') {
      if (grip || pace0 < SLIDE_OUT || action.moveAge >= SLIDE_TIME) action.move = null
      else {
        const cut = SLIDE_DRAG*dt/pace0
        v.x -= rx*cut
        v.z -= rz*cut
      }
    }
    if (action.move === 'roll' || action.move === 'skid') {
      const rolledOut = clean && action.move === 'roll' && action.moveAge >= ROLL_TIME
      if (grip || rolledOut || pace0-wanted < .6 || pace0 < 1) action.move = null
      else skid(dt,rx,rz,pace0,wanted)
    }
    if (action.move) delta.set(0,0,0)
    else if (action.mode === 'land' && remaining > 0)
      delta.multiplyScalar(grip ? 0 : Math.min(1,1.4*dt/remaining))
    else {
      const braking = (v.x-support.vx)*delta.x+(v.z-support.vz)*delta.z < 0
      // Keep the response to a turn short at full stride. A fast stop
      // should still finish within a step of the edge.
      const drive = input.walk ? 28 : input.run ? 94 : 56
      const stop = Math.max(44,Math.min(146,8.3*pace0))
      if (action.mode === 'ground' && !input.glide) {
        const x = v.x-support.vx, z = v.z-support.vz
        // Letting go beside a drop still finishes within a step of the edge,
        // as a skid does: probe the ground where an easy stop would end.
        const pace = Math.hypot(x,z), room = pace*pace/60+.5
        const edge = flat(intent) < .05 && pace > 1 &&
          !feet.below(p.x+x/pace*room,p.y+.6,p.z+z/pace*room,3.2)
        const [nx,nz] = momentum(x,z,x+delta.x,z+delta.z,dt,input,edge)
        delta.x = nx-x
        delta.z = nz-z
      } else delta.clampLength(0,dt*(braking ? Math.max(stop,drive) : drive))
    }
    v.add(delta)
    v.y = support.s?.vy || 0
    wind(p,v,dt,false,heading)
    const onLedge = support.s?.tag === 'parapet'
    const utility = support.s?.tag === 'duct' || support.s?.tag === 'condenser' || support.s?.tag === 'parked'
    const result = feet.move(p,v,dt,support,flat(intent) > .05 ? heading : null)
    support = result.support
    if (driver && support?.s === driver.s) {
      support.vx = driver.vx
      support.vz = driver.vz
    }
    const {side:hit,corner} = result
    const flow = !input.walk && !input.dive && action.mode === 'ground' && support && !support.s?.dynamic
    // A stride held into a wall at a glance steps up onto it and runs
    // along it. The same wall needs a fresh approach before the next run.
    runner.rest(hit?.s)
    if (flow && hit && !corner && !grip && !input.grip && !blocked && !dropping && !input.jump && buffer <= 0 &&
        wallWait <= 0 && flat(intent) > .3 && runner.start(hit,heading,false,pace0,true)) {
      support = null
      braced = pushing = grace = 0
      mode('air')
      move('wallrun')
      return
    }
    // Leave the first stride after landing and the initial impact alone.
    const blocker = flow && action.age >= .25 && hit && !corner && !blocked && !dropping && !input.jump && !input.grip &&
      input.y > 0 && aiming <= 0 ? hit.s : null
    faceTime = blocker && blocker === lastFace ? faceTime+dt : 0
    lastFace = blocker
    const pressure = faceTime > .15 ? dampSlide(hit,input) : 0
    const ledge = corner && walls.cornerStep(hit,corner,intent,delta)
    const facing = hit && hit.nx*intent.x+hit.nz*intent.z < -.54
    // In a tight corner the larger impulse can come from a glancing
    // blow. The other wall may be the one the player is pressing into.
    const other = corner?.s.tag === 'building' && (hit.s.tag === 'building' || hit.s.tag === 'prop') &&
      corner.nx*intent.x+corner.nz*intent.z < -.42
    // At the far wall: catch it, or stop pushing into what cannot be caught.
    if (alley && hit && wallWait <= 0 && hit.nx*alley.x+hit.nz*alley.z < -.5) {
      catchWall(hit,false,false,alley)
      alley = null
    } else if (hit && (facing || other || ledge === hit || ledge?.s.tag === 'freight') && !grip && !dropping) {
      // A normal wall responds in .1 s. Wait for the landing to finish
      // and the feet to stay planted for .17 s before climbing a corner
      // or carrying forward input through the end of a dive.
      // A slow press can plant a foot for a vault or an awning climb.
      const stopped = action.mode === 'ground' && support && flat(v) < .18+.27*pressure
      braced = stopped ? braced+dt : 0
      pushing = facing ? pushing+dt : 0
      // How high the face she is up against stands over her feet, for drawing.
      if (action.mode === 'ground') action.met = geo.top(hit.s,p.x,p.z)-p.y
      // Leaning on a face taller than her chest is drawn as hands on it.
      if (stopped && braced >= .1 && !grip && hit.nx*intent.x+hit.nz*intent.z < -.8 &&
          geo.top(hit.s,p.x,p.z)-p.y > 1.45)
        (action.brace = leant).set(hit.nx,0,hit.nz)
      const planted = braced >= .17
      const pressing = !input.dive && pushing >= .1
      // Keep the stride from hood to windscreen without bracing twice.
      const hood = flow && hit.s.tag === 'parked' && support.s?.tag === 'parked' && hit.speed > 1.1
      if (planted && corner?.s.tag === 'building' && hit.s.tag === 'building' &&
          Math.abs(corner.nx*hit.nx+corner.nz*hit.nz) < .01) hit.pilaster = true
      // Sprinting at it needs no press: the first contact is enough.
      const rushing = flow && input.run && hit.speed > 3 && walls.low(hit.s,p)
      if ((planted || pressing || hood || rushing) && facing && catchWall(hit,true,planted,intent,flow && input.run) ||
          planted && ledge && catchWall(ledge,true,true,delta) ||
          planted && other && catchWall({...corner,braced:true},true,true,intent,flow)) {
        heldDive = !!input.dive
        return
      }
    } else braced = pushing = 0
    if (!support) {
      if (onLedge && input.run && flat(v) > 4 && intent.lengthSq() > .25) takeOff(5.3)
      else {
        mode('air')
        stepDown = utility
      }
    }
    else {
      if (!onLedge && support.s?.tag === 'parapet' && !input.run) v.multiplyScalar(.36)
      motor.runSpeed = Math.hypot(v.x-support.vx,v.z-support.vz)
      // How far ahead the next face is, for the drawing to keep clear of.
      // Probed down the middle and by each shoulder, so a face met at an
      // angle reads as the slope it is.
      const mid = ahead(0), port = ahead(.28), starboard = ahead(-.28)
      action.left = beside(1)
      action.right = beside(-1)
      action.room = Math.min(mid,port,starboard)
      action.slant = 0
      if (action.room < 9) {
        const [near,far,span] = mid < 9 && port < 9 && starboard < 9 ? [starboard,port,.56]
          : mid < 9 && port < 9 ? [mid,port,.28] : mid < 9 && starboard < 9 ? [starboard,mid,.28] : [0,0,1]
        action.slant = clamp((far-near)/span,-2.5,2.5)
        action.room = mid < 9 ? mid : port < 9 ? port : starboard
      }
      // Standing still, how close a wall is at her back.
      if (motor.runSpeed < .3 && intent.lengthSq() < .01) {
        const fx = Math.sin(motor.yaw), fz = Math.cos(motor.yaw)
        let far = 0
        for (const y of [.5,1.35]) {
          chest.set(p.x,p.y+y,p.z)
          probe.set(p.x-fx,p.y+y,p.z-fz)
          far = Math.max(far,geo.cast(chest,probe,.02,false))
        }
        action.back = far < .99 ? far : 9
      }
      if (action.mode === 'land' && remaining <= 0 && !action.move) mode('ground')
    }
  }

  // Slide on the spare speed. It bites hardest at the touch and eases as
  // the speed runs out, over a time set by the speed brought in, so the
  // distance grows with it. The stick can only lean it.
  function skid(dt,rx,rz,speed,wanted) {
    const rolling = action.move === 'roll'
    const time = rolling ? ROLL_TIME*(1+.3*MathUtils.smoothstep(slide,30,60)) : SKID_TIME
    const share = Math.min(1,speed/slide)
    let brake = slide/time*(.55+.9*share)
    const ux = rx/speed, uz = rz/speed
    if (!wanted) {
      // Standing still was the aim: pull up short of a drop.
      const stop = slide*time*(share/.9-.679*Math.log(1+1.636*share))
      if (!feet.below(p.x+ux*(stop+.5),p.y+.6,p.z+uz*(stop+.5),3.2)) {
        let edge = stop
        for (let i=4; i>0; --i) {
          const d = stop*i/5
          if (!feet.below(p.x+ux*d,p.y+.6,p.z+uz*d,3.2)) edge = d
        }
        brake = Math.min(150,Math.max(brake,speed*speed/(2*Math.max(.3,edge-.5))))
      }
    }
    // Letting go of the stick gives up the bonus, so the edge guard holds.
    if (rolling && clean && wanted) brake *= CLEAN_BITE
    const next = Math.max(wanted,speed-brake*dt)
    let c = 1, q = 0
    if (wanted > 0) {
      const angle = Math.atan2(heading.x*rz-heading.z*rx,heading.x*rx+heading.z*rz)
      const yaw = clamp(angle,-1.7*dt,1.7*dt)
      c = Math.cos(yaw)
      q = Math.sin(yaw)
    }
    v.x = support.vx+(ux*c+uz*q)*next
    v.z = support.vz+(uz*c-ux*q)*next
  }

  // Drawn only: how far ahead the deck ends, when she stands facing a drop
  // on something broad enough to step back on. 0 when she does not.
  function brinkAhead() {
    if (action.mode !== 'ground' || action.move || !support || support.s?.dynamic ||
        flat(intent) > .05 || Math.hypot(v.x-support.vx,v.z-support.vz) > .6) return 0
    const fx = Math.sin(motor.yaw), fz = Math.cos(motor.yaw)
    const floor = (ahead,side) => feet.below(p.x+fx*ahead-fz*side,p.y+.6,p.z+fz*ahead+fx*side,3.2,.02)
    if (!floor(-.45,0) || !floor(0,.35) || !floor(0,-.35)) return 0
    // Close steps, so a thin parapet is not stepped over between two of them.
    for (let d=.15; d<1.36; d+=.15) {
      // Anything standing above her shins is a lip she cannot see over.
      if (!feet.clear(p.x+fx*d,p.y+.3,p.z+fz*d)) return 0
      if (!floor(d,0)) return d
    }
    return 0
  }

  // Steer by banking into a turn. Rotate the horizontal momentum, then
  // let line tension, gravity and the player's pumping set its magnitude.
  function steer(dt,amount,dive,grip,power,cruise) {
    if (amount < .04) return
    let speed = flat(v)
    // Lean into a long fall when the player holds a direction. Trade
    // vertical speed for forward speed without changing kinetic energy.
    if (!dive && !action.anchor && v.y < -15 && action.clearance > 58 &&
        action.drop > 5 && speed > 3 && v.dot(heading) > speed*.9) {
      const drive = clamp((grip ? 26 : 21)-speed,0,dt*16*amount)
      v.x += drive*v.x/speed
      v.z += drive*v.z/speed
      v.y = -Math.sqrt(Math.max(0,v.y*v.y-drive*(2*speed+drive)))
      speed += drive
    }
    const glide = !grip && !dive && action.releaseRise > 0
    // A release can leave a whole block of fast, shallow flight. Carry
    // the swing's corner clearance through that coast while steering.
    const skim = glide && speed > 55 && action.catchAge < 5 && v.dot(heading) > speed*.94 &&
      ascent.skim(heading,speed)
    const dot = v.x*heading.x+v.z*heading.z
    if (action.anchor) {
      // A pendulum on its way back is left to swing.
      if (rope.returning(heading)) return
      // On the line, bank the arc towards the stick. The turn bites at
      // the loaded bottom of the swing and eases off as the line unloads.
      // Asked for more than a quarter turn, the line carries the speed
      // round harder instead of braking and starting again.
      if (speed > 2) {
        const angle = Math.atan2(heading.x*v.z-heading.z*v.x,dot)
        const cap = 1.05+.75*action.tension+1.4*MathUtils.smoothstep(-dot/speed,0,.6)
        const yaw = clamp(angle*6,-cap,cap)*amount*dt
        const c = Math.cos(yaw), q = Math.sin(yaw)
        v.set(v.x*c+v.z*q,v.y,v.z*c-v.x*q)
        if (speed < (power ? 28 : 22)) {
          const drive = Math.min((power ? 28 : 22)-speed,dt*14*amount)
          v.x += drive*v.x/speed
          v.z += drive*v.z/speed
        }
        return
      }
      delta.copy(heading).multiplyScalar(Math.max(22,speed))
      delta.x -= v.x
      delta.z -= v.z
      delta.clampLength(0,dt*amount*(dot <= 0 ? 112 : 32))
      v.add(delta)
      return
    }
    // Off the line the body keeps its momentum. A hop is steered like a
    // stride. A fast flight can only be leaned: the stick bends the path
    // at a fixed sideways pull and never brakes or turns it back.
    const carry = MathUtils.smoothstep(speed,AIR_HOP,AIR_CARRY)
    if (carry > 0 && speed > .5) {
      const angle = Math.atan2(heading.x*v.z-heading.z*v.x,dot)
      const rate = Math.min(AIR_TURN*(gliding ? GLIDE.turn : 1),AIR_LEAN*(gliding ? GLIDE.lean : 1)/speed)*amount*carry*dt
      // Shaving a projecting corner at full tilt is the one firm correction.
      const yaw = skim ? clamp(angle*7,-2.4,2.4)*amount*dt : clamp(angle,-rate,rate)
      const c = Math.cos(yaw), q = Math.sin(yaw)
      v.set(v.x*c+v.z*q,v.y,v.z*c-v.x*q)
    }
    if (carry < 1) {
      const target = Math.max(grip ? 22 : dive ? 21 : cruise,speed)
      delta.copy(heading).multiplyScalar(target)
      delta.x -= v.x
      delta.z -= v.z
      delta.clampLength(0,dt*amount*(1-carry)*(grip && dot <= 0 ? 112 : dot < 0 || grip ? 32 : 19))
      v.add(delta)
    }
    // Leaning forward still builds a slow drift up to gliding pace.
    const glidePace = grip ? 22 : dive ? 21 : cruise
    if (carry > 0 && dot > .7*speed && speed < glidePace) {
      const drive = Math.min(glidePace-speed,dt*19*amount*carry)
      v.x += drive*v.x/speed
      v.z += drive*v.z/speed
    }
  }

  function fly(dt,input,grip,pitch) {
    if (runner.on) return wallFly(dt,input,grip)
    if (line === 'corner') return cornerFly(dt,input,grip)
    if (line) return zipFly(dt,grip)
    const {dive} = input
    cling = 0
    crest -= dt
    // Fresh off a kick from a wall run, the stick cannot steer straight
    // back into the wall: only its part along the wall counts.
    if (shove > 0) {
      shove -= dt
      const back = -heading.dot(runner.normal)
      if (grip || dive || action.anchor) shove = 0
      else if (back > 0) {
        heading.addScaledVector(runner.normal,back)
        if (heading.lengthSq() < .09) heading.copy(runner.along)
        heading.normalize()
      }
    }
    const before = v.length(), level = flat(v)
    const amount = flat(intent)
    // With the view in hand, by a captured mouse or a thumb on the swing
    // button, the swing goes where it looks without the stick's help.
    // A button held after its line has gone still steers the flight as a
    // held one does: only a new line waits for the next press.
    const hand = grip || spent
    const steering = hand && (input.locked || input.aim) ? 1 : amount
    // The toes can still touch a low parapet during the first few ticks
    // after takeoff. Finish the push-off once they have cleared its cap.
    if (toe && leapTime < .155 && v.y > 0 && launch.dot(heading) > 0) {
      v.x = launch.x
      v.z = launch.z
    }
    // A wall run made without the line ends at a jump, a dive or a pull
    // away from the wall. Taking the line up carries it on as usual.
    if (coast && (grip || dive || buffer > 0 || !action.ascent || intent.dot(into) < -.2)) {
      coast = false
      if (!grip) ascent.clear()
      if (buffer > 0 && !grip) {
        v.y = Math.max(6,v.y+6)
        buffer = 0
      }
    }
    if ((action.anchor || action.ascent) && !coast && (!grip || buffer > 0)) {
      const release = !dive && !action.boundary && !action.ascent && !ascent.aiming() &&
        (input.gripUp || !input.grip || buffer > 0)
      ascent.clear()
      if (buffer > 0) {
        v.y = Math.max(6,v.y+6)
        v.addScaledVector(heading,2)
        buffer = 0
      }
      recast = grip ? .31 : 0
      if (release) rope.launch(heading,true)
      else rope.release()
      mode('air')
    }
    if (action.mode === 'jump' && action.age >= .32) mode('air')
    if (!grip && !coast || buffer > 0) ascent.clear()
    const rising = coast ? ascent.guide(into,false,dt,true)
      : grip && ascent.guide(heading,input.run,dt)
    if (coast && !rising) {
      coast = false
      // Short of the roof the run ends in a hold on the wall. The hands
      // keep it for a moment with the stick at rest: time to choose.
      const face = ascent.spent
      // The hands take the face the run was on, as its own fresh catch:
      // the run leaves it above the reach of a re-press, and the crawl's
      // mantle, not the run, clears the lip from here.
      walls.reset()
      if (face && catchWall({s:face,nx:-into.x,nz:-into.z,speed:1},false,false,
          intent.lengthSq() > .05 ? intent : into)) {
        cling = 1.1
        return
      }
      // Run out at the top of one face with another standing on it: the
      // hands take that one if the body comes up against it.
      crest = .3
    }
    if (!rising && grip) ascent.align(heading)
    if (rising && action.anchor && action.mode !== 'swing') mode('swing')
    if (!action.anchor && action.mode === 'swing') mode('air')
    // A hard turn asked for on the line goes round the nearest corner.
    // So does a throw of the swing button, without waiting to be held.
    // A line in hand is traded for the corner only when the stick or the
    // keys ask for the turn, never by a turn of the view alone.
    const able = grip && !rising && !action.ascent && !ascent.aiming() && !pushOff && leapTime > .2 && recast <= 0 &&
      !rope.returning(heading)
    let whip = able ? corner.wants(dt,heading) : (corner.reset(),0)
    if ((action.anchor || caught) && Math.abs(input.x || 0) < .5) whip = 0
    const thrown = able && flick && flickTry <= 0
    if (thrown) {
      whip = flick
      flickTry = FLICK.every
    }
    if (whip && corner.start(whip,!!thrown)) {
      flick = 0
      viewHold = null
      ascent.clear()
      rope.release()
      action.anchor = corner.anchor
      action.hand = corner.side
      line = 'corner'
      move('corner')
      zip.restore()
      return cornerFly(dt,input,grip)
    }
    // With the corner still coming up, hold the line rather than turn
    // into the wall before it, and keep the view from running on ahead.
    if (corner.coming) {
      heading.set(v.x,0,v.z).normalize()
      if (flick) swivel(viewHold ??= view,dt)
    } else viewHold = null
    if (action.ironCast && (!straight(input) || heading.dot(action.ironCast) > -.98))
      pushOff = action.ironCast = null
    if (pushOff && leapTime > pushOff.span+.0001) pushOff = null
    const ready = grip && recast <= 0 && !rising && !pushOff && leapTime >= .1
    if (ready && ascent.approach(heading,input.run,steering)) mode('swing')
    // A press casts one line: one that has had its line keeps it.
    if (ready && !action.anchor && !caught) {
      course.set(v.x,0,v.z).normalize()
      if (steering > .05 || flat(v) < 3) course.copy(heading)
      else course.lerp(heading,.28).normalize()
      if (rope.attach(dt,course,pitch,input.run)) {
        hidden = 0
        mode('swing')
        zip.restore()
      }
    }
    // A well-timed release floats for a moment at the top of its arc.
    const hang = !action.anchor && !dive && action.releaseAge < 2.4 ?
      action.releaseQuality*(1-MathUtils.smoothstep(Math.abs(v.y),1.5,7.5)) : 0
    action.hang = hang
    // The wing opens only in free flight, on the way down, with no line,
    // wall or swing button in hand: every other mode keeps its own rules.
    gliding = !!input.glide && fuel > 0 && !dive && !hand && !action.anchor && !rising && !coast &&
      !action.ascent && !pushOff && leapTime > .15 && v.y < 3
    const gravity = (dive ? G*2.15 : G*(1-.5*hang))*(gliding ? 1-GLIDE.lift : 1)
    // Retain the short-hop trajectory. A longer fall builds toward
    // terminal velocity with drag proportional to vertical speed squared.
    const falling = !action.anchor && !rising && v.y < -29
    const terminal = dive ? 108 : 105
    const drag = falling ? clamp((v.y*v.y-900)/(terminal*terminal-900),0,1) : 0
    v.y -= dt*gravity*(1-drag)
    if (gliding) {
      const excess = -v.y-GLIDE.fall
      const run = flat(v)
      if (excess > 0 && run > .5) {
        const sunk = v.y
        v.y += Math.min(excess,dt*GLIDE.flare)
        const k = Math.sqrt(run*run+(sunk*sunk-v.y*v.y)*GLIDE.gain)/run
        v.x *= k
        v.z *= k
      }
    }
    // Leaving a low pipe on foot should not launch a jog into a sprint.
    // Restore free flight immediately at a roof edge or on a fresh cast.
    if (stepDown && (grip || dive || !feet.below(p.x,p.y,p.z,1.5,.02))) stepDown = false
    if (!rising) steer(dt,steering,dive,hand,input.run,stepDown ? pace(input) : 12)
    if (action.anchor && !rope.swing(dt,heading,steering,input.run,pitch,rising,ascent.aiming())) {
      if (rising || ascent.aiming()) rope.release(.12)
      else rope.launch(heading,false)
      mode('air')
    }
    let paid = 0
    if (dive) rope.cancel()
    else paid = rope.follow(dt)
    if (dive) {
      // Dive gravity starts immediately. Keep the first push off a ledge
      // so a simultaneous jump and dive can clear the takeoff surface.
      if (leapTime >= .09 || flat(launch) < 5) v.y -= clamp(v.y+4,0,dt*190)
      // A hands-free dive brakes into a landing. Steer to carry speed.
      const brake = Math.exp(-1.1*(1-amount)*dt)
      v.x *= brake
      v.z *= brake
    }
    v.multiplyScalar(1-dt*.025)
    // Only travel over the ground is capped: a swing chain's pace, plus
    // whatever a fast catch or a good release has banked, bleeding away.
    // The fall itself is left to gravity and its own terminal speed.
    const limit = dive ? 57 : SWING_PACE+SWING_FLOW*action.flow+(hand && input.run ? 4 : 0)
    const retention = action.catchAge < 5 && before > 55 ? 2.4 : 8
    const across = flat(v), most = Math.max(limit,(action.anchor ? before : level)-retention*dt)+paid
    if (across > most) {
      v.x *= most/across
      v.z *= most/across
    }
    v.clampLength(0,114)
    ascent.ramp(heading,dt)
    canopy.rise(heading,G)
    wind(p,v,dt,true,heading)
    // Sweep the short tuck with the body. It carries no lateral
    // momentum into the cast and yields immediately to manual input.
    if (shoulder) {
      if (leapTime > .101 || !straight(input) || !grip || action.anchor || v.y < 12) shoulder = null
      else {
        delta.subVectors(shoulder,p).setY(0).multiplyScalar(1/Math.max(dt,.11-leapTime)).clampLength(0,v.y*.51)
        v.x = delta.x
        v.z = delta.z
      }
    }
    // A shallow outward arc lets the line take up on the next real
    // wall contact. Sweep every tick and leave the height to gravity.
    if (pushOff) {
      const back = 4.01*(leapTime-dt*.5)/pushOff.span
      v.x = launch.x-action.ironCast.x*back
      v.z = launch.z-action.ironCast.z*back
    }
    const speedIn = flat(v)
    const {support:floor,side,impact,head} = feet.move(p,v,dt,false,steering > .05 ? heading : null,grip)
    if (shoulder || pushOff && side && !grip) v.x = v.z = 0
    toe = !!side && side.s.maxY-p.y < 1.2
    if (side || head) rope.cancel()
    if (grip && head) {
      blocked = true
      overhead.copy(p)
      blockedCourse.copy(heading)
      if (rising) ascent.block()
      recast = .48
      rope.release()
      mode('air')
    }
    if (grip && recast <= 0 && !head && !floor && !rising) {
      const prior = action.anchor
      if (ascent.enter(side,heading,input.run) && (prior !== action.anchor || !prior))
        mode(action.anchor ? 'swing' : 'air')
    } else if (!grip && !dive && !head && !floor && !rising && !scramble(side,speedIn)) {
      if (crest > 0 && side && intent.lengthSq() < .01 &&
          catchWall(side,false,false,into.set(-side.nx,0,-side.nz))) {
        crest = 0
        cling = 1.1
        return
      }
      // A wall met at a glance with no line on is run along, whatever
      // the stick is doing short of pulling away. Above swinging speed
      // the wall is only brushed, as before.
      if (side && !coast && !action.anchor && !input.grip && !blocked && !dropping && wallWait <= 0 && buffer <= 0 &&
          side.speed < .7*speedIn && runner.start(side,heading,intent.lengthSq() < .0025,speedIn,false)) {
        grace = 0
        mode('air')
        move('wallrun')
        action.touchdown = eta = Infinity
        return
      }
    }
    const climbing = rising || ascent.aiming()
    if (action.anchor && !rope.visible(climbing)) {
      if (!hidden) hiddenInDive = v.y < -29
      hidden += dt
      if (climbing || hidden >= HIDDEN-1e-9) {
        lostInDive = hiddenInDive
        hidden = 0
        rope.release(.13)
        mode('air')
      }
    } else hidden = 0
    if (river?.contact()) {
      ascent.clear()
      if (river.enter(dive,impact)) {
        if (!action.anchor) mode('air')
      } else {
        rope.release()
        mode('swim')
        action.impact = action.splash
        motor.runSpeed = flat(v)
      }
      return
    }
    if (floor) land(floor,impact)
    else if (coast || grip || blocked || dive || !catchWall(side)) {
      action.dive = !!dive
      action.touchdown = eta = feet.touchdown(p,v,gravity,action)
    }
  }

  function land(floor,impact) {
    // A ceiling met on the way up is no longer overhead on another level.
    if (blocked && Math.abs(floor.y-level) > 1) {
      blocked = false
      recast = 0
    }
    ascent.clear()
    rope.release()
    endLine()
    support = floor
    shove = 0
    mode('land')
    action.impact = impact
    motor.runSpeed = slide = Math.hypot(v.x-support.vx,v.z-support.vz)
    action.landSpeed = slide
    action.impactSpeed = Math.hypot(slide,impact)
    clean = tuck > 0 && impact >= HARD
    landed = true
    eta = Infinity
    zip.restore()
  }

  // A wall met square on at speed, with no line in hand, is run up on
  // the speed brought to it rather than stopping the flight dead.
  function scramble(side,speed) {
    if (!side || blocked || action.anchor || side.speed < 12 || side.speed < .7*speed) return false
    into.set(-side.nx,0,-side.nz)
    if (intent.dot(into) < -.2 || !ascent.enter(side,into,false,true)) return false
    coast = true
    if (action.mode !== 'air') mode('air')
    return true
  }

  // Along a wall: Jump kicks off it, away and up, with the speed kept.
  // So does letting the stick go, more gently, and so does the run when
  // its time is up. The stick held into the wall takes it in the hands
  // to climb, the line or a dive lets go.
  function wallFly(dt,input,grip) {
    action.touchdown = eta = Infinity
    const still = intent.lengthSq() < .0025
    let how = runner.wants(dt,heading,still)
    if (buffer > 0) how = 'kick'
    else if (grip || input.dive) how = 'away'
    if (how === 'climb') {
      const {face,normal} = runner
      if (catchWall({s:face,nx:normal.x,nz:normal.z,speed:flat(v)},false,false,heading)) {
        runner.leave('climb')
        return
      }
      how = null
    }
    if (!how) {
      const going = runner.run(dt)
      if (going === true && !river?.contact()) return
      if (going === 'over' && !river?.contact()) how = 'hop'
      else {
        runner.leave()
        if (going?.support) land(going.support,going.impact)
        else {
          mode('air')
          wallWait = .2
        }
        return
      }
    }
    runner.leave(how)
    wallWait = .25
    if (how === 'away') {
      dropping = !!input.dive
      mode('air')
      return
    }
    buffer = 0
    zip.restore()
    takeOff(v.y)
    shove = how === 'kick' ? .5 : .35
  }

  // Spring off a perch. A jump timed to the arrival earns the full boost.
  function spring(quality) {
    zip.launch(heading,quality)
    takeOff(v.y)
    move('launch')
    action.releaseQuality = quality
    action.releaseAge = 0
    action.releaseRise = v.y
    action.flow = Math.min(1,action.flow+.25*quality)
  }

  function zipFly(dt,hold) {
    const point = action.move === 'point'
    const going = point ? zip.travel(dt,tapped) : zip.pull(dt)
    wind(p,v,dt,true,heading)
    const speedIn = flat(v)
    const {support:floor,side,impact,head} = feet.move(p,v,dt,false,null,false)
    action.touchdown = eta = Infinity
    if (river?.contact()) {
      endLine()
      mode('air')
      return
    }
    if (point && !going) {
      endLine()
      if (!zip.arrive()) return mode('air')
      support = feet.below(p.x,p.y+.055,p.z,.11)
      if (!support) return mode('air')
      p.y = support.y
      if (zip.armed()) return spring(zip.timing())
      // Passing through with the stick or the line held hops straight
      // off again, without the boost a timed jump earns.
      if (flat(intent) > .3 || hold) return spring(.2)
      // Settle on the point. A late jump still gets a lesser spring.
      v.set(support.vx,support.s?.vy || 0,support.vz)
      mode('land')
      action.impact = 5
      action.landSpeed = action.impactSpeed = 0
      zip.restore()
      return
    }
    if (floor) return land(floor,impact)
    // A point zip grazing something its sight line missed slides past
    // it, lifting over a lip, and only gives up if it stays held up.
    if (point && going && (side || head)) {
      snag += dt
      if (side && !head) p.y += 7*dt
      if (snag < .22) return
    } else snag = 0
    if (!going || side || head) {
      snag = 0
      endLine()
      mode('air')
      if (!point) {
        // The burst leaves a short float before the fall takes over.
        action.releaseQuality = .45
        action.releaseAge = 0
      }
      if (!head && !hold) scramble(side,speedIn)
    }
  }

  // Turn the view towards a yaw at a pace the eye can follow. The view
  // belongs to the camera: the turn is only asked for, through the action.
  // Whatever else is turning it meanwhile, a thumb still held over on
  // the button for one, is taken back out.
  function swivel(yaw,dt) {
    const error = wrap(yaw-view)
    action.swivel = clamp(error*12*dt,-6*dt,6*dt)-drift
    return error
  }

  function cornerFly(dt,input,grip) {
    const held = grip && !input.dive && corner.swing(dt,heading,true)
    // A thrown turn takes the view round with the travel.
    if (corner.thrown) swivel(Math.atan2(-v.x,-v.z),dt)
    v.y -= dt*G*.25
    wind(p,v,dt,true,heading)
    const {support:floor,side,impact,head} = feet.move(p,v,dt,false,null,true)
    action.touchdown = eta = Infinity
    if (floor) return land(floor,impact)
    if (held && !side && !head) return
    // Out of a thrown turn the view settles down the street it came out on.
    if (corner.made) {
      settle = FLICK.settle
      settleYaw = Math.atan2(-corner.exit.x,-corner.exit.z)
    }
    const turned = corner.release()
    endLine()
    mode('air')
    recast = .12
    if (!side && !head && turned > .5) {
      action.releaseQuality = .55
      action.releaseAge = 0
      action.flow = Math.min(1,action.flow+.1)
    }
  }

  // Hanging from a lip by the hands, HANG below it: shimmy along, climb up
  // by letting go of walk, drop by pulling back.
  let ledge = null, clutching = false
  const HANG = 1.98
  function hang(dt,grip,input) {
    const wall = action.wall
    if (!wall || grip || buffer > 0 || input.dive) { ledge = action.ledge = null; return false }
    const out = intent.dot(wall)
    if (out > .6) {
      ledge = action.ledge = null
      mode('air')
      wallWait = .25
      return true
    }
    if (!input.walk) {
      p.y = ledge-1.1
      ledge = action.ledge = null
      return false
    }
    const tx = -wall.z, tz = wall.x, along = intent.x*tx+intent.z*tz
    const x = p.x+tx*along*1.7*dt, z = p.z+tz*along*1.7*dt
    if (walls.along(x,z)) { p.x = x; p.z = z }
    p.y += (ledge-HANG-p.y)*(1-Math.exp(-dt*14))
    v.set(tx*along*1.7,0,tz*along*1.7)
    action.ledge = along
    return true
  }

  function climb(dt,grip,input) {
    if (ledge != null && hang(dt,grip,input)) return
    // The line, a jump or a dive can interrupt even a mantle. Only a
    // deliberate jump kicks away. Releasing the wall simply lets go.
    if (action.mode === 'wall' && input.run && !grip && !walls.short() && !walls.covering() &&
        flat(intent) > .05 && intent.dot(action.wall) < -.7*intent.length()) {
      // Above zero: a press is waiting. Below: its wait ran out.
      if (buffer > 0 && early === 0 && geo.top(walls.face(),p.x,p.z)-p.y < EARLY_REACH) {
        early = EARLY_WAIT
        buffer = 0
      } else if (early > 0 && (early -= dt) <= 0) {
        early = -1
        buffer = dt*2
      }
    }
    if (action.mode === 'vault' && early > 0) {
      kong = pace(input)
      early = 0
    }
    const running = action.mode === 'vault' && !grip && flat(intent) > .05 && (action.rushed ||
      topped && input.run && !walls.covering() && intent.dot(action.wall) < -.7*intent.length())
    if (running && buffer > 0) {
      // The pace she came in with, read as the jump is taken.
      kong = topped ? pace(input) : Math.max(motor.runSpeed,pace(input))
      buffer = 0
    }
    if (running && kong && action.age >= VAULT_TOP) {
      v.x = heading.x*(kong+LEAP_PUSH)
      v.z = heading.z*(kong+LEAP_PUSH)
      takeOff(LEAP_LIFT)
      wallWait = .16
    } else if (walls.short() && (grip || buffer > 0)) {
      // Over a low ledge, launch in the chosen direction as on foot.
      v.set(0,0,0)
      jump(grip,input.run)
      wallWait = .16
    } else if (walls.short() && intent.dot(action.wall) > .2) {
      v.set(0,Math.min(0,v.y),0)
      mode('air')
      wallWait = .12
    } else if (grip) {
      if (action.mode === 'wall' && action.ironwork && straight(input) && intent.dot(action.wall) < -.98)
        action.ironCast = action.wall
      pushOff = walls.launch(heading,input.run,dt)
      const rise = input.run ? 22 : 18
      takeOff(pushOff ? Math.min(rise,pushOff.rise/pushOff.span+G*(pushOff.span+dt)*.5) : rise)
      wallWait = .33
    } else if (buffer > 0) {
      walls.rebound(heading)
      alley = walls.opposite()
      crossing = .9
      takeOff(18.5)
      wallWait = alley ? .08 : .33
    } else if (input.dive && !heldDive) {
      // A fresh dive lets go. Finish the fall before reaching again,
      // keeping the separate lockout for a deliberate kick or head hit.
      dropping = true
      v.y = -5
      mode('air')
      wallWait = .22
    } else if (action.mode === 'vault' && (!walls.covering() || intent.dot(action.wall) <= -.18)) {
      const floor = walls.vault(dt)
      if (floor === null) return
      support = floor
      v.set(0,0,0)
      const carry = !floor ? 0 : walls.short() ? pace(input)*.82 : overTheLip(input)
      if (carry) {
        v.copy(intent).multiplyScalar(carry)
        motor.runSpeed = flat(v)
      }
      if (floor && walls.covering()) pushing = .1
      mode(floor ? 'ground' : 'air')
    } else if (cling > 0 && action.mode === 'wall' && intent.lengthSq() < .01) {
      cling -= dt
      v.set(0,0,0)
    } else if (intent.dot(action.wall) > -.18) {
      if (walls.covering()) v.x = v.z = 0
      v.y = Math.min(v.y,0)
      mode('air')
      wallWait = .12
    } else if (walls.canVault()) {
      if (input.walk && walls.along(p.x,p.z)) {
        ledge = walls.top()
        action.ledge = 0
      } else mode('vault')
    }
    else if (!walls.ascend(dt,intent,input.dive ? 0 : G)) {
      mode('air')
      wallWait = .19
    }
  }

  // A sprint held up a face runs on over the top instead of stopping on the
  // coping, but only with roof enough ahead to take the stride.
  function overTheLip(input) {
    if (!input.run || intent.dot(action.wall) > -.7) return 0
    const roof = d => feet.below(p.x-action.wall.x*d,p.y+.6,p.z-action.wall.z*d,1.2)
    return roof(1.5) && roof(3) ? CREST : 0
  }

  function swim(dt,input,grip,cast) {
    if ((buffer > 0 || grip && (cast || action.age >= .18)) && river.launchClear()) {
      jump(grip,input.run)
      v.y = Math.max(v.y,16.3)
      face(v.x,v.z,dt)
      return
    }
    const result = river.swim(dt,intent,input,wind,heading)
    if (walls.mount(result.side,intent)) {
      mode('vault')
      motor.yaw = Math.atan2(-action.wall.x,-action.wall.z)
    } else if (result.support && result.support.y > (action.water ?? -22.2)) {
      support = result.support
      mode('ground')
    } else {
      motor.runSpeed = flat(v)
      face(v.x,v.z,dt)
    }
  }

  function step(t,dt,input={},viewYaw=0,viewPitch=0) {
    if (!(dt > 0)) return
    if (river) {
      action.splashAge += dt
      action.wetTouch = false
    }
    leaning = action.brace
    action.brace = null
    action.back = 9
    // Seconds since a kick off a wall, while she is still in its flight.
    if (action.kick !== null)
      action.kick = action.mode === 'jump' || action.mode === 'air' ? action.kick+dt : null
    action.met = 9
    action.room = 9
    action.slant = 0
    action.left = action.right = 9
    action.catchAge += dt
    action.releaseAge += dt
    advance(t,dt,input,viewYaw,viewPitch)
    action.brink = brinkAhead()
    if (gliding) fuel = Math.max(0,fuel-dt)
    else if (support || action.anchor || action.wall || action.mode === 'swim')
      fuel = Math.min(GLIDE.fuel,fuel+dt*GLIDE.refill)
    action.gliding = gliding
    action.glide = fuel/GLIDE.fuel
    if (holding) {
      if (action.anchor && (!line || line === 'corner')) caught = true
      // A line lost in a dive, with the body still falling at diving speed
      // or cut by something met while it was, never held it: the button
      // may catch one more.
      else if (caught && !action.anchor && !line && !action.ascent) {
        if (v.y < -29 || lostInDive) caught = false
        else spent = true
      }
    }
    lostInDive = false
    corner.scout(dt,!support && !action.wall && !line && action.mode !== 'swim')
    // The chain is spent by standing around, climbing or a long fall
    // without a line. It survives the gap between two swings.
    if (support || action.wall || action.mode === 'swim') action.flow = Math.max(0,action.flow-dt*1.6)
    else if (!action.anchor && action.releaseAge > 3.2) action.flow = Math.max(0,action.flow-dt*.22)
    action.speed = onFoot(action.mode) || action.mode === 'swim' ? motor.runSpeed : v.length()
    if (!action.ascent && action.mode !== 'jump') action.ironCast = null
    if (support || action.mode === 'swim' || action.wall) {
      apex = p.y
      action.clearance = 0
    } else {
      apex = v.y > 0 ? p.y : Math.max(apex,p.y)
      const near = feet.below(p.x,p.y+.03,p.z,151)
      const lead = v.y < 0 ? feet.below(p.x+v.x*.22,p.y+.03,p.z+v.z*.22,151) : null
      action.clearance = clamp(p.y-Math.max(near?.y ?? -22.2,lead?.y ?? -22.2),0,150)
    }
    // The sprint input, read straight for the draws that pace with it —
    // the wall run's pride holds her near square to the brick only while
    // it is held (or on a very fast arrival). A read, not a change: the
    // movement itself is untouched.
    action.sprint = !!input.run
    // A visual cue only. Keep the jump and the first stride immediate.
    // The windup is armed anywhere she can stand — the roof-only gate is
    // gone: whether a slingshot exists there is the anchor hunt's own
    // answer, not the surface's label.
    action.windup = !!input.run && !input.x && !input.y && !input.walk && !input.dive && !input.grip &&
      action.mode === 'ground' && !motor.runSpeed && !!support && !action.support && !action.sample
    wound = action.windup ? wound+dt : 0
    slingFlight = Math.max(0,slingFlight-dt)
    // Wound up a moment, she has a line out to each side ahead and leans on
    // them: the drawing's cue for the slingshot. Each arm hunts in tiers —
    // the near cone first (the ray it has always cast), then a wider,
    // farther cone against the static city, then the rim of her own
    // footing (the bare roof's edge ahead, both arms sharing the one lip),
    // and past that the ground a real step below. A side with nothing
    // there holds no line at all. Nothing is fabricated: every anchor is
    // the first solid its own ray really met — her own footing never one
    // of them, its ending edge the one honest exception.
    if (wound > .25) {
      // the camera aims it, and she turns with it
      const hx = forward.x, hz = forward.z
      motor.yaw = Math.atan2(hx,hz)
      const at = [1,-1].map(side => slingHunt(side,hx,hz,slingEdge(hx,hz)))
      action.sling = at.some(Boolean) ? {
        pull: Math.min(1,(wound-.25)/1.35),
        at
      } : null
      slingArmed = !!action.sling
      if (action.sling) slingAt = at
    } else if (slingFlight > 0) {
      // The lines hold through the yank: she flies at the anchors she wound
      // up on, and they let go once she is past them.
      const held = slingAt.filter(Boolean)
      slingMid.set(0,0,0)
      for (const a of held) slingMid.add(a)
      slingMid.multiplyScalar(1/Math.max(1,held.length))
      const ahead = held.length ? (slingMid.x-p.x)*forward.x+(slingMid.z-p.z)*forward.z : -1
      if (ahead > 0) action.sling = { pull: 0, at: slingAt }
      else slingFlight = 0
    } else {
      action.sling = null
      slingArmed = false
    }
    action.drop = apex-p.y
    river?.observe()
  }

  function advance(t,dt,input,viewYaw,viewPitch) {
    gliding = false
    if (!input.dive) {
      heldDive = false
      if (support || input.grip && !spent || input.jumpDown) dropping = false
    }
    if (support) level = support.y
    geo.update(t,p,dt)
    // Carry the rider's relative stride through acceleration and stops,
    // including the frame in which they jump off the car.
    if (support?.s?.tag === 'tram') {
      v.x += support.s.vx-support.vx
      v.z += support.s.vz-support.vz
      support.vx = support.s.vx
      support.vz = support.s.vz
    }
    motor.runSpeed = 0
    action.age += dt
    action.touchdown = Infinity
    action.dive = false
    wallWait -= dt
    clutching = !!input.walk && action.mode !== 'ground' && action.mode !== 'land'
    if (alley) {
      crossing -= dt
      if (crossing <= 0 || line || input.dive || action.mode === 'ground' || action.mode === 'land' ||
        action.mode === 'wall' && wallWait <= 0) alley = null
      else if (action.mode !== 'wall') {
        v.x = alley.x*15
        v.z = alley.z*15
      }
    }
    recast -= dt
    leapTime += dt
    buffer -= dt
    grace = support ? .11 : grace-dt
    const turned = lastYaw !== null && (viewYaw !== lastYaw || input.locked && viewPitch !== lastPitch)
    aiming = turned ? .14 : aiming-dt
    lastYaw = viewYaw
    lastPitch = viewPitch
    view = viewYaw
    drift = lastView === null ? 0 : wrap(view-lastView)-action.swivel
    lastView = view
    action.swivel = 0
    // One throw of the swing button is one request, however long the
    // thumb stays over. While it does, the view stays where the turn left it.
    if (!input.whip) flicked = false
    else if (!flicked) {
      flicked = true
      flick = -input.whip
      flickAge = flickTry = settle = 0
      viewHold = null
    }
    if (flick) {
      flickAge += dt
      flickTry -= dt
      if (flickAge > FLICK.most || flickAge > FLICK.wait && !corner.coming) flick = 0
    }
    if (settle > 0) {
      settle -= dt
      const error = swivel(settleYaw,dt)
      if (input.whip) settle = Math.max(settle,dt)
      else if (Math.abs(error) < .03) settle = 0
    }
    const x = input.x || 0, y = input.y || 0
    forward.set(-Math.sin(viewYaw),0,-Math.cos(viewYaw))
    intent.set(-forward.z*x+forward.x*y,0,forward.x*x+forward.z*y).clampLength(0,1)
    heading.copy(intent.lengthSq() > .0025 ? intent : forward).normalize()

    action.boundary = boundary(p,heading)
    const pressed = !!(input.grip || input.gripDown) && !input.gripUp && !input.dive && !action.boundary
    const cast = input.gripDown || (pressed && !lastGrip)
    // A line that ends with the button still down, at a landing, in water,
    // under a ceiling, at the end of a corner swing or a climb, or where it
    // can no longer hold, is not followed by another: the button counts as
    // up until it is let go and pressed again.
    if (!pressed || cast) caught = spent = false
    if (spent) input = {...input, grip:false, gripDown:false}
    const held = holding = pressed && !spent
    // Under a reachable platform, let a forward press climb clear
    // before the held line launches. Keep explicit jumps available.
    const sheltered = held && !support?.s?.dynamic && walls.shelter(intent,!!support)
    // Once a cast hits a solid ceiling, keep walking and steering available.
    // Resume pulling when the player turns, moves clear or casts again.
    // Left standing there with the line still held, try it again.
    stalled = blocked && support && flat(v) < .5 ? stalled+dt : 0
    if (blocked && (!held || cast || sheltered || stalled > .7 || heading.dot(blockedCourse) < .95 ||
        Math.hypot(p.x-overhead.x,p.z-overhead.z) > 1.1)) {
      blocked = false
      recast = 0
    }
    // Keep a held line clear of the canvas until the feet have landed.
    // A new cast still interrupts the pull immediately.
    const grip = held && !blocked && !sheltered && (cast || !walls.covering())
    if (cast && !action.anchor) {
      recast = 0
      rope.release()
    }
    tapped = !!(input.jumpDown || (input.jump && !lastJump))
    if (tapped) buffer = .14
    lastJump = !!input.jump
    ducked = !!input.dive && !lastDive
    lastDive = !!input.dive
    tuck = Math.max(0,tuck-dt)
    tuckWait = Math.max(0,tuckWait-dt)
    if (ducked && (action.mode === 'air' || action.mode === 'jump' || action.mode === 'swing')) {
      tuck = tuckWait > 0 ? 0 : TUCK
      tuckWait = TUCK_WAIT
    }
    if (action.move === 'slide' && action.mode !== 'ground') action.move = null
    if (input.trickDown) trickGate = !trickGate
    action.trickGate = trickGate
    // With the gate open the stick also names the trick: back for a
    // backflip, to a side for a barrel roll, back and to a side for a
    // corkscrew. Forward names nothing: it is already how she flies. Read
    // by the drawing only.
    const side = Math.abs(input.x || 0)
    action.trickAim = !trickGate ? null : input.y < -.5 ? (side > .35 ? 'cork' : 'back') : side > .5 && !(input.y > .5) ? 'barrel' : null
    zip.tick(dt)
    action.moveAge += dt
    lastGrip = pressed
    if (action.anchor || action.mode === 'swim') runner.rest()
    if (action.mode === 'swim') {
      swim(dt,input,grip,cast)
      platform()
      return
    }
    if (action.lip && !action.wall) {
      // Between push-off and catch the player has no wall to kick.
      // If forward is released in mid-reach, arrest the outward spring
      // at the deck, then let go. Steering, a dive or a cast still wins.
      const catchOnly = action.lip.rail && !intent.lengthSq()
      if (!grip && !input.dive && (catchOnly || intent.dot(walls.normal) < -.18)) {
        if (!walls.cross(dt,G) || catchOnly && action.wall) {
          mode('air')
          wallWait = .19
        }
        platform()
        return
      }
      // A cancelled reach under canvas carries no automatic kick away.
      if (action.lip.tread && intent.dot(walls.normal) <= 0) v.x = v.z = 0
      mode('air')
      wallWait = .19
      dropping = !!input.dive
    }
    if (over.on) {
      // Flown round the anchor until it is done, let go of, or interrupted.
      const held = grip && !input.dive && buffer <= 0 && action.anchor
      if (held && over.step(dt)) {
        action.tension = 1.2
        motor.yaw = action.loopYaw
        motor.runSpeed = v.length()
        return
      }
      over.end()
      rope.release(.13)
      mode('air')
    } else if (input.run && grip && !input.dive && action.mode === 'swing' && action.anchor) over.begin(action.anchor)
    if (action.wall) {
      climb(dt,grip,input)
      if (action.wall && walls.curved()) face(-action.wall.x,-action.wall.z,dt)
      platform()
      return
    }

    walls.approach(support,intent)
    const ready = grip && support && feet.clear(p.x,p.y+.6,p.z)
    if (support && !support.s?.dynamic && (braced >= .17 || ready && flat(v) <= .18) && buffer <= 0 &&
        !blocked && !input.dive && wallWait <= 0 && walls.canvas(intent,G)) {
      support = null
      braced = pushing = grace = 0
      motor.yaw = Math.atan2(-walls.normal.x,-walls.normal.z)
      mode('wall')
      if (!walls.cross(dt,G)) mode('air')
      platform()
      return
    }
    // A jump just after reaching a perch still springs, if less far:
    // from standing on it, or over the top of the passing hop.
    const hopped = !support && action.move === 'launch' && action.moveAge < ZIP.late && action.releaseQuality < .5
    if (tapped && (hopped || support && zip.late && !support.s?.dynamic)) {
      buffer = 0
      spring(.5)
    } else if ((grace > 0 && buffer > 0) ||
        (ready && (cast || action.mode !== 'land' || action.age >= .10))) {
      const lip = support && (grip || intent.lengthSq() > .1) && canopy.start(heading)
      if (grip && support?.s?.tag === 'prop') passPier(input,true)
      if (leaning && support && !grip) {
        v.x = support.vx+leaning.x*KICK_PUSH
        v.z = support.vz+leaning.z*KICK_PUSH
        motor.yaw = Math.atan2(leaning.x,leaning.z)
        heading.set(leaning.x,0,leaning.z)
        takeOff(KICK_LIFT)
        action.kick = 0
        // The stick she was pushing with does not steer her back into it.
        runner.normal.copy(leaning)
        runner.along.set(-leaning.z,0,leaning.x)
        shove = .5
      } else {
        if (wound >= .8 && !grip && flat(intent) < .05 && slingArmed) sling(Math.min(1,(wound-.8)/.8))
        else jump(grip,input.run)
        if (lip) v.y = Math.max(v.y,canopy.speed)
      }
    } else if (support && ctx.movers && (p.y < 0 || support.s?.tag === 'bridge' || support.s?.portal)) {
      const s = support.s
      const pressing = action.mode === 'ground' && !input.dive && !grip && intent.lengthSq() > .36 ? heading : null
      const lift = s?.dynamic && (s.portal || leaving(p,s)) ?
        feet.dismount(p,v,s,G,heading) :
        feet.hurdle(p,v,G,input.walk ? null : pressing,s?.dynamic ? null : pressing)
      if (lift) takeOff(lift)
    }
    // A jump with nothing underfoot is a rope zip: to a perch ahead if
    // there is one, otherwise a flat burst along the heading.
    if (tapped && !support && grace <= 0 && !line && !action.anchor && !action.ascent && !action.lip &&
        !runner.on && leapTime > .22 && eta > .2 && zip.ready()) {
      buffer = 0
      ascent.clear()
      rope.release()
      pushOff = shoulder = null
      const kind = zip.start(heading)
      line = kind
      move(kind)
    }
    if (onFoot(action.mode)) {
      walk(dt,input,grip)
      // Once under way she faces where she is going, not where the stick is.
      const gx = v.x-(support?.vx || 0), gz = v.z-(support?.vz || 0)
      if (!action.wall) {
        if (action.mode === 'ground' && !input.glide && Math.hypot(gx,gz) > 1) face(gx,gz,dt)
        else face(intent.x,intent.z,dt)
      }
    } else {
      fly(dt,input,grip,viewPitch)
      if (action.ascent) {
        ascent.measure()
        motor.yaw = Math.atan2(-action.ascent.x,-action.ascent.z)
      } else if (!action.wall && !action.ironCast) {
        // A run follows a bending face: the yaw chases the travel at a
        // runner's rate, the lag itself the lean the drawing banks on.
        face(v.x,v.z,dt,action.runWall ? 12 : 23)
      }
    }
    platform()
  }

  reset()
  return motor
}
