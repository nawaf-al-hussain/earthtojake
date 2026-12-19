// grapple.js — the real web-attach search, run against the city's own
// collision (the geometry module the shared motor already queries). Own
// module; nothing of the shared city code is edited — the mode receives the
// query surface through the applied hook (mode.geo).
//
// What the real game does at an attach (UpdateSwing 0xbcb704, attach branch):
// a chosen grapple point rides its per-point progress at grappleLerpRate 0.2
// per frame, FuserGrapplePoint.WebAttachPoint(playerTransform, progress) yields
// the world attach point, and the swing starts when that point clears the
// camera pivot (a squared-distance gate that reads as an epsilon in the .so —
// _UNK_00bdbf9c is 1e-10, so it only refuses a point sitting exactly on the
// pivot). The original's points are hand-placed level entities; this city has
// none. The documented reconstruction: the city's own buildings are the
// grapple points — their top corners are the WebAttachPoints the search
// scores, the serialized grappleSearch bounds (minSearchLength 10,
// maxSearchLength 75, webSearchCount 10) filter and cap them, and the held
// view's forward picks which corner a web goes to.
//
// The search is pure in/out: it reads the geometry API (query/top/occluded)
// and the player's position, and returns the anchor plus the ground numbers
// the swing math needs at attach (startSwing's groundHeight for the 8-unit
// rope rule, stepSwing's roadHeight for the arc's soft floor).

import { SERIALIZED } from './swing-math.js'

const SEARCH = SERIALIZED.grappleSearch

// The anchor must clear the hands. The player is ~1.8 units tall; 3 above the
// root keeps every candidate above the reaching hand even on a rooftop.
const MIN_RISE = 3

// The web leaves at chest height. Reconstruction: the original's web leaves
// from a hand bone the dump does not carry.
const HAND_HEIGHT = 1.5

// Over open water, with no solid and no street below, the height above the
// ground is unbounded. The math only compares it against the 8-unit rule, so
// a large finite stand-in keeps every consumer arithmetic-safe.
const SKY_HIGH = 1e4

// The top corners of a prepared box shape, in world space. prepare() files
// the rotated footprint's AABB; the true corners come back out of the stored
// half extents and yaw (geometry.js keeps cos/sin for exactly this shape of
// query). A round solid offers one candidate: the rim point toward the player.
export function topCorners(s, playerPos) {
  const top = s.maxY
  if (s.r > 0) {
    const dx = playerPos.x - s.x, dz = playerPos.z - s.z
    const l = Math.hypot(dx, dz)
    const ux = l > 1e-9 ? dx / l : 1, uz = l > 1e-9 ? dz / l : 0
    return [{ x: s.x + ux * s.r, y: top, z: s.z + uz * s.r }]
  }
  const hw = s.w * .5, hd = s.d * .5
  const c = s.cos, q = s.sin
  // Local footprint corners rotated by the shape's yaw.
  return [
    { x: s.x + c * hw - q * hd, y: top, z: s.z + q * hw + c * hd },
    { x: s.x + c * hw + q * hd, y: top, z: s.z + q * hw - c * hd },
    { x: s.x - c * hw - q * hd, y: top, z: s.z - q * hw - c * hd },
    { x: s.x - c * hw + q * hd, y: top, z: s.z - q * hw + c * hd },
  ]
}

// Whether a shape may carry a web at all. Dynamic solids move (cars, trains):
// the anchor is fixed for the whole swing, so they are out. Trim is shop
// casing the player never stands on. Slopes and stairs are feet terrain, not
// towers. A roofless solid has no top to hang from.
export function canCarryWeb(s) {
  return !s.dynamic && s.roof && s.tag !== 'trim' && !s.stairs && !s.slope
}

// The ground under a position: the highest static top in a small column, or
// the street where nothing stands. Returns {groundY, heightAbove} —
// groundY feeds stepSwing's roadHeight (the arc's soft floor is roadHeight +
// margins), heightAbove feeds startSwing's 8-unit rope rule.
export function groundAt(geo, pos, street = null, out = []) {
  const R = 1
  const shapes = geo.query(pos.x - R, pos.z - R, pos.x + R, pos.z + R, out,
    pos.y - 90, pos.y + 1)
  let groundY = -Infinity
  for (const s of shapes) {
    if (s.dynamic) continue
    const t = geo.top(s, pos.x, pos.z)
    if (t <= pos.y + 1 && t > groundY) groundY = t
  }
  const sY = street ? street(pos.x, pos.z) : -Infinity
  if (sY > groundY) groundY = sY
  if (!Number.isFinite(groundY)) return { groundY: -Infinity, heightAbove: SKY_HIGH }
  return { groundY, heightAbove: Math.max(0, pos.y - groundY) }
}

// The search. `ask` carries {geo, position, aim, street}; returns the chosen
// {anchor, ground, heightAbove, distance, corner} or null when nothing in the
// annulus qualifies. Deterministic: candidates are scored, not randomly drawn.
export function findWebAnchor(ask) {
  const { geo, position, aim, street } = ask
  if (!geo || !position) return null
  const { groundY, heightAbove } = groundAt(geo, position, street)
  const ground = Number.isFinite(groundY) ? groundY : 0

  const max = SEARCH.maxSearchLength, min = SEARCH.minSearchLength
  // The annulus as one box query: every candidate within the longest reach,
  // never below the hands. query() answers the box; the distance gates below
  // cut it back to the serialized ring.
  const shapes = geo.query(
    position.x - max, position.z - max, position.x + max, position.z + max, [],
    position.y + MIN_RISE, position.y + max)
  const hand = { x: position.x, y: position.y + HAND_HEIGHT, z: position.z }
  const ax = aim?.x ?? 0, az = aim?.z ?? 0
  const al = Math.hypot(ax, az)
  const fx = al > 1e-9 ? ax / al : 0, fz = al > 1e-9 ? az / al : -1

  // The gates the city can answer cheaply first: ring, rise, aim. Occlusion —
  // the one raycast per candidate — runs against the best of them only, up to
  // the serialized webSearchCount: the budget bounds the raycasts, and the
  // best unblocked candidate wins.
  const pool = []
  for (const s of shapes) {
    if (!canCarryWeb(s)) continue
    for (const corner of topCorners(s, position)) {
      const dx = corner.x - position.x, dy = corner.y - position.y,
        dz = corner.z - position.z
      const dist = Math.sqrt(dx * dx + dy * dy + dz * dz)
      if (dist < min || dist > max) continue
      if (dy < MIN_RISE) continue
      // The web goes where the view holds: the horizontal direction to the
      // corner must share some of the aim (dot > 0). Reconstruction — the
      // original's point-picking lives outside the dump; the held view is
      // what the scaffold aimed by and what a player reads.
      const hl = Math.hypot(dx, dz)
      if (hl <= 1e-9) continue
      const aimDot = (dx / hl) * fx + (dz / hl) * fz
      if (aimDot <= 0) continue
      // Score: ahead in the view first, nearer on ties.
      pool.push({ corner, dist, score: aimDot - (dist / max) * .25 })
    }
  }
  pool.sort((a, b) => b.score - a.score)

  for (let i = 0; i < pool.length && i < SEARCH.webSearchCount; i++) {
    const { corner, dist } = pool[i]
    // Occlusion from the hands: a web through a building is not a web. The
    // corner is on the owner's surface, and occluded() traces a range pulled
    // in at both ends, so the owner's own skin never blocks its own corner;
    // a foreign solid between does.
    if (geo.occluded && geo.occluded(hand, corner)) continue
    return { anchor: corner, ground, heightAbove, distance: dist }
  }
  return null
}

export default { findWebAnchor, topCorners, canCarryWeb, groundAt }
