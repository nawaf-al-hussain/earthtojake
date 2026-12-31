// The loop: a very fast swing, held, goes all the way over the anchor. It is
// flown as a circle, shortened to a radius speed can carry, and only starts
// when the whole of that circle is clear.
export const LOOP_SPEED = 34
const RADII = [14,11,8.5]
const G = 23.5

export function loop(body,p,v,action) {
  let ring = null
  const at = (c,a,r,out) => out.set(c.x+ring.x*Math.sin(a)*r, c.y-Math.cos(a)*r, c.z+ring.z*Math.sin(a)*r)

  function begin(anchor) {
    const flat = Math.hypot(v.x,v.z), speed = v.length()
    const dx = p.x-anchor.x, dy = p.y-anchor.y, dz = p.z-anchor.z
    const length = Math.hypot(dx,dy,dz)
    // near the bottom of the arc, going fast
    if (speed < LOOP_SPEED || flat < 1 || length < 6 || -dy < length*.82) return false
    const x = v.x/flat, z = v.z/flat
    const from = Math.asin(Math.max(-1,Math.min(1,(dx*x+dz*z)/length)))
    const probe = p.clone()
    // Between buildings the full circle rarely fits: reel in and try again.
    for (const radius of RADII) {
      const r = Math.min(length,radius)
      ring = {anchor,x,z,r,length,from,a:from,speed:Math.max(speed,Math.sqrt(5*G*r))}
      let open = true
      for (let k=1; open && k<=24; k++) {
        const a = from+k/24*Math.PI*2
        at(anchor,a,a-from < Math.PI/2 ? length+(r-length)*(a-from)/(Math.PI/2) : r,probe)
        open = body.clear(probe.x,probe.y,probe.z)
      }
      if (open) return true
    }
    ring = null
    return false
  }

  // true while the circle is still being flown
  function step(dt) {
    const {anchor,r,length,from} = ring
    const pace = Math.sqrt(Math.max(G*r,ring.speed*ring.speed-2*G*r*(1-Math.cos(ring.a))))
    ring.a += pace/r*dt
    const turned = ring.a-from
    const radius = turned < Math.PI/2 ? length+(r-length)*turned/(Math.PI/2) : r
    at(anchor,ring.a,radius,p)
    v.set(ring.x*Math.cos(ring.a),Math.sin(ring.a),ring.z*Math.cos(ring.a)).multiplyScalar(pace)
    action.loop = ring.a
    action.loopYaw = Math.atan2(ring.x,ring.z)
    // let go just past the bottom, climbing forward
    return ring.a < Math.PI*2+.35
  }

  return {begin,step,end() { ring = null; action.loop = null },get on() { return !!ring }}
}
