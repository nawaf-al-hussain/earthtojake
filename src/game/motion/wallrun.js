import { Vector3, MathUtils } from 'three'
import { rideable } from './bank.js'

const { clamp } = MathUtils

// A wall met at a glancing angle with no line on, below swinging speed,
// is run along. The run keeps the speed brought along the wall, sinks
// slowly and levels off a stride above the street. It ends in a kick
// away, a climb, the end of the wall or of its time.
//
// least      m/s along the wall needed to start
// keep       m/s a run never falls below
// sprintKeep m/s a run never falls below while the sprint is held: the
//            held sprint runs the face faster than the plain run instead
//            of only looking different from it
// swing      m/s over the ground above which nothing starts: a swing going
//            past a building is left alone
// time       seconds a run can last
// sink       m/s a run comes down at, at most
// clear      metres the feet stay above the street
export const RUN = {least:4, keep:8, sprintKeep:12.5, swing:30, time:3, sink:3, clear:1, reach:.62}

// The pace a run holds. It bleeds toward the floor it is owed — the
// plain run's keep, the sprint's own while it is held — and a floor the
// run is under is taken up on the stride, never jumped to.
export function wallPace(speed,sprint,dt) {
  const keep = sprint ? RUN.sprintKeep : RUN.keep
  if (speed < keep) return Math.min(keep,speed+(keep-speed)*Math.min(1,dt*6))
  return Math.max(keep,speed-(1+.05*speed)*dt)
}

export function wallRun(geo,body,p,v,action,G) {
  const normal = new Vector3(), along = new Vector3(), near = [], began = new Vector3()
  let face = null, spent = null, speed = 0, age = 0, lean = 0, idle = 0, back = 0, steered = false, lag = 0

  // A flat side of a square-cornered building, met on the face itself.
  const flush = (s,nx,nz) => !s.r && !s.slope &&
    Math.max(Math.abs(nx*s.cos-nz*s.sin),Math.abs(nx*s.sin+nz*s.cos)) > .999

  function touching(s,x,z,gate) {
    const hit = geo.overlap(s,x,z,RUN.reach)
    return hit && hit.nx*normal.x+hit.nz*normal.z > (gate??.99) ? hit : null
  }

  // The wall under the hand at a point: the same face, or the next
  // building where it stands flush with this one — or, mid-run, the
  // gentle bend of a curved bay. The hit's own surface normal rides
  // along with the section, so a run can follow a face that bends.
  // Flush wall first: a pier's edge or a seam between two buildings also
  // reads as a gentle bend, and taking it over the flat face beside it
  // steered the run off the wall. Only with no flush face does it bend.
  function wall(s,x,z,gate) {
    return section(s,x,z,.99,true) || gate && section(s,x,z,gate)
  }

  function section(s,x,z,gate,flat) {
    const meets = s => {
      const hit = touching(s,x,z,gate)
      return hit && (!flat || flush(s,hit.nx,hit.nz)) ? hit : null
    }
    let hit = meets(s)
    if (hit) return {s,nx:hit.nx,nz:hit.nz}
    for (const q of geo.query(x-1,z-1,x+1,z+1,near,p.y+.3,p.y+1.4))
      if (q !== s && q !== spent && rideable(q) && !q.slope && (hit=meets(q)) &&
          geo.top(q,x,z)-p.y > 1.7 && p.y+.85 >= geo.bottom(q,x,z)) return {s:q,nx:hit.nx,nz:hit.nz}
    return null
  }

  // `steer` is the unit direction asked for, `still` a stick at rest and
  // `carry` the speed over the ground brought to the wall. The body has
  // already been turned along the wall by the contact.
  function start(side,steer,still,carry,grounded) {
    if (!side) return false
    const {s,nx,nz} = side
    if (s === spent || !rideable(s) || !flush(s,nx,nz)) return false
    if (carry > RUN.swing || v.y < -25) return false
    const pace = v.z*nx-v.x*nz
    if (Math.abs(pace) < RUN.least) return false
    const sign = Math.sign(pace)
    // The stick only has to agree. Held square into the wall it asks for
    // the climb. Pulled off the wall, or back the way the body came, it
    // asks for neither. On foot it has to lean into the wall a little,
    // or every shop front brushed in passing would be run along.
    const press = still ? 0 : -(steer.x*nx+steer.z*nz)
    if (press > .77 || press < (grounded ? .2 : -.1)) return false
    if (!still && (steer.z*nx-steer.x*nz)*sign < -.1) return false
    // Room for the whole body on the face, and a few strides of wall
    // ahead. From the street the wall has to stand two storeys clear:
    // anything lower is climbed over, as before.
    if (geo.top(s,p.x,p.z)-p.y < (grounded ? 6 : 3) || p.y+.85 < geo.bottom(s,p.x,p.z)) return false
    normal.set(nx,0,nz)
    began.copy(normal)
    const lead = Math.max(2.5,.3*Math.abs(pace))
    if (!touching(s,p.x,p.z) || !wall(s,p.x-nz*sign*lead,p.z+nx*sign*lead)) return false
    face = s
    spent = null
    along.set(-nz*sign,0,nx*sign)
    speed = clamp(Math.max(Math.abs(pace),.85*carry),RUN.keep,RUN.swing)
    age = lean = idle = back = lag = 0
    steered = !still
    v.copy(along).multiplyScalar(speed).y = grounded ? 0 : clamp(v.y,-2*RUN.sink,9)
    action.runWall = normal
    return true
  }

  // What the stick asks of the run: 'climb' when held into the wall,
  // 'hop' when let go, 'away' when pulled off it or back along it.
  function wants(dt,steer,still) {
    const press = still ? 0 : -steer.dot(normal)
    if (!still) steered = true
    idle = still && steered ? idle+dt : 0
    lean = press > .8 ? lean+dt : 0
    back = !still && steer.dot(along) < -.6 ? back+dt : 0
    if (press < -.3 || back > .15) return 'away'
    if (idle > .15) return 'hop'
    return lean > .1 ? 'climb' : null
  }

  // One tick along the wall. Returns the floor when the feet reach one,
  // 'over' when its time is up, false when the wall ends or something
  // stands in the way, true while it lasts. A face that bends is followed:
  // the run's normal eases toward the surface's own, the tangent is
  // rebuilt from it and the wall is hugged a little harder the tighter it
  // turns, so she rides a curved bay round instead of running straight off
  // its edge — the yaw follows through the travel as before. Only so far,
  // though: a bend is followed while it stays a bend, and once the wall's
  // own normal has turned her past a right angle the run lets go rather
  // than wrap the wall and run it backwards.
  function run(dt) {
    age += dt
    speed = wallPace(speed,action.sprint,dt)
    // Come down slowly, easing out a stride above whatever is below,
    // and step up to that height from the street.
    const floor = body.below(p.x,p.y,p.z,RUN.clear+1.5)
    const room = floor ? p.y-floor.y-RUN.clear : Infinity
    v.y = Math.max(room < 0 ? Math.min(2.2,-4*room) : -Math.min(RUN.sink,4*room),v.y-.15*G*dt)
    const hug = 1+1.8*speed*lag
    v.x = along.x*speed-normal.x*hug
    v.z = along.z*speed-normal.z*hug
    const {support,impact} = body.move(p,v,dt,false,null,false)
    const left = v.x*along.x+v.z*along.z
    v.x = along.x*left
    v.z = along.z*left
    if (support) return {support,impact}
    if (age > RUN.time) return 'over'
    const on = left < .6*speed ? null : wall(face,p.x,p.z,.9)
    if (!on || p.y >= geo.top(on.s,p.x,p.z) || p.y+.85 < geo.bottom(on.s,p.x,p.z)) return false
    face = on.s
    const match = on.nx*normal.x+on.nz*normal.z
    lag = match < .999 ? Math.acos(Math.min(1,match)) : 0
    if (lag) {
      const k=1-Math.exp(-dt*10)
      const nx=normal.x+(on.nx-normal.x)*k, nz=normal.z+(on.nz-normal.z)*k
      const l=Math.hypot(nx,nz)||1
      normal.set(nx/l,0,nz/l)
      const side=Math.sign(left)||1
      along.set(-normal.z*side,0,normal.x*side)
    }
    // The bend is followed only so far: once the wall's own normal has
    // swung past a right angle from the face the run took, the travel
    // would be carrying her back the way she came, so the run lets go
    // there rather than wrap the wall and run it backwards.
    if (normal.x*began.x+normal.z*began.z < 0) return false
    return true
  }

  // Leave the wall. A kick goes away and up and keeps the speed along
  // the wall; a hop is the same with less in it; 'away' only lets go.
  function leave(how) {
    if (!face) return
    if (how === 'kick' || how === 'hop') {
      const full = how === 'kick'
      v.copy(along).multiplyScalar(speed).addScaledVector(normal,full ? 10 : 6)
      v.y = clamp(v.y,0,full ? 4 : 2)+(full ? 14 : 8)
    } else if (how === 'away') v.addScaledVector(normal,4)
    spent = how === 'climb' ? null : face
    face = null
    action.runWall = null
  }

  // The same wall is not run again until it has been left behind.
  function rest(s) {
    if (s !== spent) spent = null
  }

  function clear() {
    face = spent = null
    action.runWall = null
  }

  return {start,wants,run,leave,rest,clear,normal,along,
    get on() { return !!face }, get face() { return face }, get pace() { return speed }}
}
