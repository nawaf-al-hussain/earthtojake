// The ground run has weight: it builds up, needs a few steps to stop, and
// turns on an arc that widens with pace. Reversing means braking first.
// Velocities are relative to whatever she stands on.
const clamp = (x,a,b) => Math.max(a,Math.min(b,x))

// edge: the ground ends within her stopping room, so a stop bites at once.
export function momentum(vx,vz,tx,tz,dt,{walk,run}={},edge=false) {
  const speed = Math.hypot(vx,vz), goal = Math.hypot(tx,tz)
  // The owner's word: the run drives off the mark — the sprint push
  // nearly triples, so the build-up takes a stride, not a street.
  const push = walk ? 14 : run ? 60 : 18
  const brake = edge ? 146 : clamp(3.8*speed,30,80)
  // Near standstill she steps off in any direction.
  if (speed < .5) {
    const dx = tx-vx, dz = tz-vz, gap = Math.hypot(dx,dz)
    const k = gap > push*dt ? push*dt/gap : 1
    return [vx+dx*k, vz+dz*k]
  }
  const ux = vx/speed, uz = vz/speed
  const angle = goal < .05 ? 0 : Math.atan2(uz*tx-ux*tz, ux*tx+uz*tz)
  if (goal < .05 || Math.abs(angle) > 2.4) {
    const next = Math.max(0,speed-brake*dt)
    return [ux*next, uz*next]
  }
  // About 10 rad/s at a jog, a five metre circle at a sprint.
  const rate = clamp(65/speed,3.6,11)
  const turn = clamp(angle,-rate*dt,rate*dt), c = Math.cos(turn), q = Math.sin(turn)
  // A hard corner costs some pace.
  const wanted = goal*Math.max(.65,Math.cos(angle/2))
  const next = speed+clamp(wanted-speed,-brake*dt,push*dt)
  return [(ux*c+uz*q)*next, (uz*c-ux*q)*next]
}
