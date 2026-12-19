// The explicit boundary between the figure and the city.
//
// The motor keeps one upright cylinder (body.js) out of every solid. The
// drawn figure reaches well past that cylinder: a stride puts a shoe 70 cm
// ahead of the hips. These are the rules for everything outside it. A ball
// on the figure is out of bounds when it overlaps a solid that stops the
// body, or when such a solid stands between it and the body, so a shoe
// cannot come out on the far side of a thin parapet either.
//
// All distances are metres.
const REACH = 1.35      // how far from the body's axis a limb can get
const HEIGHT = 1.69     // the cylinder's, as in body.js
const FLOOR = .05       // a solid whose top is this near the feet is a floor
const UNDER = .25       // the least room under a solid that a limb can use
const SINK = .02        // what a sole may press into a floor
const GAP = .001        // clearance left after a push
const KEEP = .45        // another way out must be this much shorter to switch

export function limits(geo) {
  const around = [], solids = []
  let ax = 0, ay = 0, az = 0

  // Gather the solids in reach, once a tick. The cylinder at `axis` is
  // already clear of them, so its centre line tells which side of each
  // wall the figure belongs on.
  function gather(axis) {
    ax = axis.x; ay = axis.y; az = axis.z
    solids.length = 0
    for (const s of geo.query(ax-REACH,az-REACH,ax+REACH,az+REACH,around,ay-.4,ay+2.6)) {
      // The stride fits the shoes to stairs and pitched roofs itself: their
      // treads and seams are drawn a little off the smooth collision surface.
      if (!s.player || s.stairs || s.slope) continue
      const x = ax-s.x, z = az-s.z
      solids.push({s,u:x*s.cos-z*s.sin,v:x*s.sin+z*s.cos,
        floor:s.maxY <= ay+FLOOR,ceiling:s.minY >= ay+HEIGHT-FLOOR})
    }
  }

  // The shortest way out of one solid, in the solid's own frame: u and v
  // across, y up. `side` names the way out, `size` is its length.
  const way = {u:0,y:0,v:0,side:0,size:0}
  let cheapest = 0, before = 0
  function offer(side,u,y,v) {
    const size = Math.hypot(u,y,v), cost = side === before ? size*KEEP : size
    if (cost >= cheapest) return
    cheapest = cost
    way.u = u; way.y = y; way.v = v; way.side = side; way.size = size
  }

  // Past a wall met on its face at p = face: slide along it until the
  // straight line from the body clears the edge at q = +-half.
  function corner(side,q0,q,enter,leave,half,put) {
    for (const sign of [1,-1]) {
      const h = sign*half
      const a = q0+(h-q0)/Math.max(enter,1e-4), b = q0+(h-q0)/Math.max(leave,1e-4)
      const need = sign > 0 ? Math.max(a,b) : Math.min(a,b)
      put(side+sign,need-q+sign*GAP)
    }
  }

  // Returns false when a ball at (x,y,z) is in bounds for this solid.
  function leaves(item,x,y,z,r,last = 0) {
    const {s,floor,ceiling} = item
    const up = s.maxY+r-y-(floor ? SINK : 0), down = y+r-s.minY
    if (up <= 0 || down <= 0) return false
    const dx = x-s.x, dz = z-s.z
    const u = dx*s.cos-dz*s.sin, v = dx*s.sin+dz*s.cos
    const wall = !floor && !ceiling
    // Only a wall separates the figure from what is behind it. A floor or
    // a ceiling has the body's axis over or under it.
    const u0 = wall ? item.u : u, v0 = wall ? item.v : v
    const du = u-u0, dv = v-v0
    cheapest = Infinity
    before = last
    if (s.r) {
      const R = s.r+r, len2 = du*du+dv*dv
      const t = len2 > 1e-9 ? Math.min(1,Math.max(0,-(u0*du+v0*dv)/len2)) : 1
      const cu = u0+du*t, cv = v0+dv*t, near = Math.hypot(cu,cv)
      if (near >= R) return false
      if (near > 1e-4) {
        const k = (R+GAP-near)/(near*Math.max(t,.05))
        offer(1,cu*k,0,cv*k)
      }
      if (wall) {
        const b = u0*du+v0*dv, disc = b*b-len2*(u0*u0+v0*v0-R*R)
        const enter = disc > 0 && len2 > 1e-9 ? Math.max(0,(-b-Math.sqrt(disc))/len2-.002) : 1
        offer(2,du*(enter-1),0,dv*(enter-1))
      }
    } else {
      const w = s.w*.5+r, d = s.d*.5+r
      if (!wall) {
        if (Math.abs(u) >= w || Math.abs(v) >= d) return false
        const su = u < 0 ? -1 : 1, sv = v < 0 ? -1 : 1
        offer(4+su,su*(w+GAP)-u,0,0)
        offer(7+sv,0,0,sv*(d+GAP)-v)
      } else {
        // Clip the line out from the body against the box.
        let enter = -Infinity, leave = 1, face = 0
        if (Math.abs(du) < 1e-9) { if (Math.abs(u0) >= w) return false }
        else {
          const a = (du > 0 ? -w-u0 : w-u0)/du
          if (a > enter) { enter = a; face = 1 }
          leave = Math.min(leave,(du > 0 ? w-u0 : -w-u0)/du)
        }
        if (Math.abs(dv) < 1e-9) { if (Math.abs(v0) >= d) return false }
        else {
          const a = (dv > 0 ? -d-v0 : d-v0)/dv
          if (a > enter) { enter = a; face = 2 }
          leave = Math.min(leave,(dv > 0 ? d-v0 : -d-v0)/dv)
        }
        if (leave <= 0 || enter >= leave) return false
        if (enter <= 0) {
          // The axis itself is within a ball's width of the solid.
          const su = u0 < 0 ? -1 : 1, sv = v0 < 0 ? -1 : 1
          offer(4+su,su*(w+GAP)-u,0,0)
          offer(7+sv,0,0,sv*(d+GAP)-v)
        } else if (face === 1) {
          // Back out through the face it went in by, or round the edge.
          const su = du > 0 ? -1 : 1
          offer(4+su,su*(w+GAP)-u,0,0)
          corner(7,v0,v,enter,leave,d,(side,n)=>offer(side,0,0,n))
        } else {
          const sv = dv > 0 ? -1 : 1
          offer(7+sv,0,0,sv*(d+GAP)-v)
          corner(4,u0,u,enter,leave,w,(side,n)=>offer(side,n,0,0))
        }
      }
    }
    if (cheapest === Infinity) return false
    if (!ceiling) offer(9,0,up+GAP,0)
    // Under it only where there is room: never down through the floor.
    if (!floor && s.minY > ay+UNDER) offer(10,0,-down-GAP,0)
    return true
  }

  // Draw a ball in toward the body's axis, level, to just before the first
  // wall on the way. The axis is always in bounds, so this always ends well.
  function retreat(p,r) {
    const y = Math.min(ay+HEIGHT-.02,Math.max(ay+.02,p.y))
    let t = 1
    for (const {s,u,v,floor,ceiling} of solids) {
      if (floor || ceiling || y >= s.maxY+r || y <= s.minY-r) continue
      const x = p.x-s.x, z = p.z-s.z
      const du = x*s.cos-z*s.sin-u, dv = x*s.sin+z*s.cos-v
      if (s.r) {
        const a = du*du+dv*dv, b = u*du+v*dv, c = u*u+v*v-(s.r+r)**2, disc = b*b-a*c
        if (a > 1e-9 && b < 0 && disc > 0) t = Math.min(t,Math.max(0,(-b-Math.sqrt(disc))/a))
        continue
      }
      const w = s.w*.5+r, d = s.d*.5+r
      let a = 0, b = 1
      if (Math.abs(du) > 1e-9) { a = Math.max(a,(du > 0 ? -w-u : w-u)/du); b = Math.min(b,(du > 0 ? w-u : -w-u)/du) }
      else if (Math.abs(u) >= w) continue
      if (Math.abs(dv) > 1e-9) { a = Math.max(a,(dv > 0 ? -d-v : d-v)/dv); b = Math.min(b,(dv > 0 ? d-v : -d-v)/dv) }
      else if (Math.abs(v) >= d) continue
      if (a < b) t = Math.min(t,a)
    }
    if (t >= 1) return
    t = Math.max(0,t-.003)
    p.x = ax+(p.x-ax)*t
    p.z = az+(p.z-az)*t
  }

  // Bring a ball of radius r back in bounds. `sides` remembers the way out
  // of each solid from tick to tick, so a limb does not flicker between
  // two equally short ones. Returns whether the ball had to move.
  function confine(p,r,sides) {
    let moved = false
    for (let i = 0; i < 6; ++i) {
      let worst = 0, shape = null, u = 0, h = 0, v = 0, side = 0
      for (const item of solids) {
        if (!leaves(item,p.x,p.y,p.z,r,sides?.get(item.s.id)) || way.size <= worst) continue
        worst = way.size; shape = item.s
        u = way.u; h = way.y; v = way.v; side = way.side
      }
      if (!shape) return moved
      sides?.set(shape.id,side)
      moved = true
      p.x += u*shape.cos+v*shape.sin
      p.y += h
      p.z += v*shape.cos-u*shape.sin
    }
    // Wedged between solids that push it back and forth.
    if (depth(p,r) > 0) retreat(p,r)
    return moved
  }

  // How far a ball is out of bounds: the shortest way back in, or 0.
  function depth(p,r) {
    let worst = 0
    for (const item of solids) if (leaves(item,p.x,p.y,p.z,r)) worst = Math.max(worst,way.size)
    return worst
  }

  return {gather,confine,depth,solids}
}
