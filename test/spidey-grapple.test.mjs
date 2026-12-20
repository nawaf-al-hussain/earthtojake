// Tests for the real web-attach search (grapple.js) — Phase 3a.
//
// The synthetic city stubs the three calls the search makes into the shared
// geometry module (query/top/occluded — the exact surface motor.geo exposes),
// with honest slab-test occlusion, so every gate the search applies is
// exercised against shapes the real city also produces.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { findWebAnchor, topCorners, canCarryWeb, groundAt } from '../src/game/motion/spidey/grapple.js'
import { SERIALIZED } from '../src/game/motion/spidey/swing-math.js'

const SEARCH = SERIALIZED.grappleSearch
const STREET = -19.2
const street = () => STREET

// A prepared city shape, the fields geometry.prepare() files for a box.
function shape({ x = 0, y = 0, z = 0, w = 10, h = 10, d = 10, tag = 'building',
  roof = true, dynamic = false, slope = 0, stairs = false, r = 0, yaw = 0 } = {}) {
  const cos = Math.cos(yaw), sin = Math.sin(yaw)
  return { x, y, z, w, h, d, r, yaw, cos, sin, slope, stairs, tag, roof, dynamic,
    minX: x - w / 2, maxX: x + w / 2, minY: y - h / 2, maxY: y + h / 2,
    minZ: z - d / 2, maxZ: z + d / 2 }
}

// The geometry surface the search reads, rebuilt over a shape list.
function city(shapes) {
  function query(x0, z0, x1, z1, out = [], y0 = -Infinity, y1 = Infinity) {
    if (x1 < x0) [x0, x1] = [x1, x0]
    if (z1 < z0) [z0, z1] = [z1, z0]
    out.length = 0
    for (const s of shapes) {
      if (s.minX <= x1 && s.maxX >= x0 && s.minZ <= z1 && s.maxZ >= z0 &&
          s.minY <= y1 && s.maxY >= y0) out.push(s)
    }
    return out
  }
  function top(s) { return s.maxY }
  // Ray vs AABB, slab form, with the trace range pulled in at both ends the
  // way geometry.occluded does (the owner's own skin must not block its own
  // corner; a foreign solid between does).
  function occluded(a, b) {
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z
    const len = Math.hypot(dx, dy, dz)
    if (!len) return false
    const margin = 0.02 / len
    for (const s of shapes) {
      let t0 = 0, t1 = 1, hit = true
      for (const [o, d, lo, hi] of [
        [a.x, dx, s.minX, s.maxX], [a.y, dy, s.minY, s.maxY], [a.z, dz, s.minZ, s.maxZ]]) {
        if (Math.abs(d) < 1e-12) {
          if (o < lo - 1e-9 || o > hi + 1e-9) { hit = false; break }
          continue
        }
        let near = (lo - o) / d, far = (hi - o) / d
        if (near > far) [near, far] = [far, near]
        t0 = Math.max(t0, near)
        t1 = Math.min(t1, far)
        if (t0 > t1) { hit = false; break }
      }
      if (hit && t1 - t0 > 1e-9 && t0 < 1 - margin && t1 > margin) return true
    }
    return false
  }
  return { query, top, occluded }
}

// A building straight ahead along -Z, front corners 30 units from the player.
const tower = shape({ x: 0, y: 20, z: -35, w: 40, h: 60, d: 30 }) // top y=50, front face z=-20
const AHEAD = { x: 0, y: 0, z: -1 }

test('the search hangs the web on a real building corner ahead of the view', () => {
  const pos = { x: 0, y: 40, z: 0 }
  const geo = city([tower])
  const found = findWebAnchor({ geo, position: pos, aim: AHEAD, street })
  assert.ok(found, 'no anchor found ahead of a tower')
  const { anchor, ground, heightAbove, distance } = found
  // the anchor sits on the tower's own top, ahead of the player
  assert.equal(anchor.y, 50)
  assert.ok(anchor.z < pos.z, 'anchor behind the player')
  assert.ok(anchor.x !== 0, 'a box corner, not the face centre')
  assert.ok(distance >= SEARCH.minSearchLength && distance <= SEARCH.maxSearchLength,
    `distance ${distance} outside the serialized ring`)
  // the ground under the player is the street; the height above it is real
  assert.equal(ground, STREET)
  assert.ok(Math.abs(heightAbove - (pos.y - STREET)) < 1e-9)
})

test('the serialized ring gates the candidates: too near, too far, too low', () => {
  const pos = { x: 0, y: 40, z: 0 }
  const aim = AHEAD
  // a kiosk whose every corner is inside minSearchLength, refused
  const near = city([shape({ x: 1, y: 39, z: -4, w: 4, h: 10, d: 4 })]) // top y=44
  for (const cx of [-1, 3]) for (const cz of [-6, -2]) {
    assert.ok(Math.hypot(cx - pos.x, 4, cz - pos.z) < SEARCH.minSearchLength,
      'test setup: a corner sits outside the min')
  }
  assert.equal(findWebAnchor({ geo: near, position: pos, aim, street }), null)
  // a tower 90 units out: beyond maxSearchLength, refused
  const far = city([shape({ x: 0, y: 40, z: -105, w: 40, h: 60, d: 30 })])
  assert.equal(findWebAnchor({ geo: far, position: pos, aim, street }), null)
  // a ledge barely above the hands: below MIN_RISE, refused
  const low = city([shape({ x: 0, y: 0, z: -30, w: 30, h: 82, d: 10 })]) // top y=41
  assert.equal(findWebAnchor({ geo: low, position: pos, aim, street }), null)
})

test('the web goes where the view holds: corners behind the aim are refused', () => {
  const pos = { x: 0, y: 40, z: 0 }
  // one tower, behind the player (the aim is -Z, the tower is +Z)
  const behind = city([shape({ x: 0, y: 20, z: 35, w: 40, h: 60, d: 30 })])
  assert.equal(findWebAnchor({ geo: behind, position: pos, aim: AHEAD, street }), null)
  // two towers: ahead and behind — only the ahead one is chosen
  const both = city([
    shape({ x: 0, y: 20, z: 35, w: 40, h: 60, d: 30 }),
    shape({ x: 0, y: 20, z: -35, w: 40, h: 60, d: 30 }),
  ])
  const found = findWebAnchor({ geo: both, position: pos, aim: AHEAD, street })
  assert.ok(found && found.anchor.z < 0, 'the behind tower was picked')
})

test('a wall between the hands and the corner blocks the web', () => {
  const pos = { x: 0, y: 40, z: 0 }
  // the wall is 200 wide so its own corners sit beyond the search length —
  // the wall offers nothing, it only stands in the way
  const wall = shape({ x: 0, y: 30, z: -15, w: 200, h: 60, d: 4 }) // top y=60, above the ray
  const target = shape({ x: 0, y: 20, z: -45, w: 40, h: 60, d: 10 }) // top y=50, front z=-40
  const blocked = city([wall, target])
  assert.equal(findWebAnchor({ geo: blocked, position: pos, aim: AHEAD, street }), null,
    'the web passed through the wall')
  // the same layout with a low wall (below the ray) lets the web through
  const lowWall = shape({ x: 0, y: 10, z: -15, w: 200, h: 20, d: 4 }) // top y=20
  const open = city([lowWall, target])
  const found = findWebAnchor({ geo: open, position: pos, aim: AHEAD, street })
  assert.ok(found, 'the low wall blocked a web that flies over it')
  assert.ok(Math.abs(found.anchor.y - 50) < 1e-9)
})

test('the candidate budget is the serialized webSearchCount, and blockers spend none of it', () => {
  const pos = { x: 0, y: 40, z: 0 }
  // many towers ahead: more valid corners than the budget allows
  const shapes = []
  for (let i = 0; i < 12; i++) {
    shapes.push(shape({ x: -60 + i * 12, y: 20, z: -40, w: 10, h: 60, d: 10 }))
  }
  let casts = 0
  const geo = city(shapes)
  const counted = { ...geo, occluded(a, b) { casts++; return geo.occluded(a, b) } }
  const found = findWebAnchor({ geo: counted, position: pos, aim: AHEAD, street })
  assert.ok(found, 'no anchor among many towers')
  assert.ok(casts <= SEARCH.webSearchCount,
    `occlusion ran ${casts} times — the budget gate leaked`)
  // a wall blocking everything: no casts convert to candidates
  const wall = shape({ x: 0, y: 45, z: -12, w: 200, h: 70, d: 4 })
  const blocked = city([wall, ...shapes])
  assert.equal(findWebAnchor({ geo: blocked, position: pos, aim: AHEAD, street }), null)
})

test('corners come from the true footprint, not the AABB, on turned shapes', () => {
  // a quarter-turned 20x30 box: its real corners sit 15 off centre on X and
  // 10 on Z — the world AABB would claim 10 and 15
  const s = shape({ x: 10, y: 30, z: -40, w: 20, h: 40, d: 30, yaw: Math.PI / 2 })
  const corners = topCorners(s, { x: 0, y: 40, z: 0 })
  assert.equal(corners.length, 4)
  for (const c of corners) {
    assert.ok(Math.abs(Math.abs(c.x - 10) - 15) < 1e-6, `x offset ${c.x - 10} is the AABB's`)
    assert.ok(Math.abs(Math.abs(c.z + 40) - 10) < 1e-6, `z offset ${c.z + 40} is the AABB's`)
    assert.equal(c.y, 50)
  }
  // a round tower offers one rim point, toward the player
  const round = shape({ x: 0, y: 30, z: -40, w: 20, h: 40, d: 20, r: 10 })
  const rim = topCorners(round, { x: 0, y: 40, z: 0 })
  assert.equal(rim.length, 1)
  assert.ok(Math.abs(rim[0].x) < 1e-9)
  assert.ok(Math.abs(rim[0].z - (-30)) < 1e-9) // nearest rim point: z = -40 + 10
  assert.equal(rim[0].y, 50)
})

test('cars, trim, slopes, stairs and roofless shapes carry no web', () => {
  assert.equal(canCarryWeb(shape()), true)
  assert.equal(canCarryWeb(shape({ dynamic: true })), false)
  assert.equal(canCarryWeb(shape({ tag: 'trim' })), false)
  assert.equal(canCarryWeb(shape({ slope: .1 })), false)
  assert.equal(canCarryWeb(shape({ stairs: true })), false)
  assert.equal(canCarryWeb(shape({ roof: false })), false)
})

test('the ground under the player: rooftop, street, and open water', () => {
  const pos = { x: 0, y: 40, z: 0 }
  // standing-level rooftop below the player
  const roof = shape({ x: 0, y: 10, z: 0, w: 20, h: 60, d: 20 }) // top y=40
  const onRoof = groundAt(city([roof]), { x: 0, y: 40, z: 0 }, street)
  assert.equal(onRoof.groundY, 40)
  assert.equal(onRoof.heightAbove, 0)
  // over open water the street reads -Infinity: unbounded, arithmetic-safe
  const water = groundAt(city([]), { x: 0, y: 40, z: 0 }, () => -Infinity)
  assert.equal(water.groundY, -Infinity)
  assert.equal(water.heightAbove, 1e4)
  // plain street below
  const g = groundAt(city([]), { x: 0, y: 40, z: 0 }, street)
  assert.equal(g.groundY, STREET)
  // a dynamic solid under the player does not count as ground
  const tram = shape({ x: 0, y: 20, z: 0, w: 20, h: 40, d: 20, dynamic: true }) // top y=40
  const moving = groundAt(city([tram]), { x: 0, y: 40, z: 0 }, street)
  assert.equal(moving.groundY, STREET, 'the tram roof was counted as ground')
})

test('no city surface in reach means no web, and the mode stays idle', () => {
  const pos = { x: 0, y: 40, z: 0 }
  assert.equal(findWebAnchor({ geo: city([]), position: pos, aim: AHEAD, street }), null)
  assert.equal(findWebAnchor({ geo: null, position: pos, aim: AHEAD, street }), null)
})
