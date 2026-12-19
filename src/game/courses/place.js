// Where a course can go in the city that is built: inside its edges, in
// the open air and above its streets and water. It asks the game's own
// collision (motion/geometry.js through the motor, and motion/body.js for
// floors and room to stand), so it agrees with what the player meets.
import { body } from '../motion/body.js'
import { annex, mills } from '../../world/street/map.js'
import { LOW, FEET } from './code.js'

const STREET = -19.2, WATER = -22.2
// How far inside the city's edges an orb's centre keeps, the start's too.
export const INSET = 20
// The highest an orb may hang: room over a player on the tallest roof,
// where the maker opens. The air pushes a climb back down up there
// (motion/wind.js), so the maker's own finished run shows it can be reached.
export const CEILING = 550
// How far over the floor beneath it, or the water, an orb's centre keeps:
// no more than a standing body's middle, a metre up, which is where an orb
// placed by one goes, to the decimetre.
export const LIFT = .9
// The island's tiles, in metres a side, as island/format.js has them (a
// test keeps the two the same), written here so as to leave the island's
// own module out of the maker's.
export const TILE = 256

// The edges the movement keeps the player inside, as motion/wind.js draws
// them: [axis, limit, +1 for a lower bound or -1]. A world can give its
// own (the island); the old city is its main rectangle and, with its
// inland quarter, a second one joined to the far edge, a T.
export function edgesOf({expanded,borough,crossing,edges:own}) {
  const east = crossing || borough ? 953 : expanded ? 380 : 219
  const north = crossing || borough ? 1218 : expanded ? 553 : 260
  const base = own ?? [['x',24-east,1],['x',east,-1],['z',crossing ? -1272 : -134,1],['z',north,-1]]
  const inland = borough && !own ? [['x',mills.avenues[0]+1,1],['x',annex.avenues.at(-1)-1,-1],
    ['z',north-1,1],['z',annex.crossings.at(-1)-1,-1]] : null
  const inside = (box,x,z,inset) => box.every(([axis,limit,sign])=>((axis === 'x' ? x : z)-limit)*sign >= inset)
  return (x,z,inset = 0) => inside(base,x,z,inset) || !!inland && inside(inland,x,z,inset)
}

// The city's own checks, for the maker. `ctx`: the stage, as the city left
// it; `motor`: the game's motor, whose `geo` holds the city's solids.
export function world(ctx,motor) {
  const waterAt = ctx.crossing ? ctx.waterAt || ((x,z) => z < -135 && z > -662) : null
  const feet = body(motor.geo,waterAt)
  const within = edgesOf(ctx)

  // What a point stands over: the floor's height, or the water's, or null
  // below the street. A floor that moves (a car, a tram) says so.
  function under(x,y,z) {
    const floor = feet.below(x,y,z,y-LOW+40)
    if (floor?.s?.dynamic) return {y:floor.y,water:false,moving:true}
    if (floor) return {y:floor.y,water:false}
    if (waterAt?.(x,z)) return {y:WATER,water:true}
    return y >= STREET ? {y:STREET,water:false} : null
  }

  // Why an orb cannot hang there, or null: past the city's edges, too high,
  // too near the street, a roof or the water under it, or inside something
  // solid (where a body could not be with its middle at the orb's).
  function orb(p) {
    if (!within(p.x,p.z,INSET)) return 'edge'
    if (p.y > CEILING) return 'high'
    if (p.y < STREET+LIFT) return 'low'
    const floor = under(p.x,p.y,p.z)
    if (!floor || p.y-floor.y < LIFT) return 'low'
    // A hand's width up, as its point is kept only to the decimetre.
    if (!feet.clear(p.x,p.y-FEET+.1,p.z)) return 'solid'
    return null
  }

  return {within,under,orb,clear:feet.clear}
}

// Why a course from a link cannot be raced in this city, or null: a check
// of what needs no buildings at hand, the city's edges and the heights,
// the orbs' spacing and the start's distance from them. The maker checks
// the buildings as each orb is placed. The start orb keeps the orbs'
// heights, or for a link made while the start was a place to stand, those
// a standing body's middle had: from a metre under the street's own height
// (as such links were checked) to the highest roof, a metre up.
export function admit(made,within,{spacing,clear}) {
  const points = [made.start,...made.orbs]
  for (const p of points) if (!within(p.x,p.z,INSET)) return 'edge'
  for (const o of made.orbs) if (o.y > CEILING || o.y < STREET+LIFT) return 'height'
  if (made.start.y > CEILING+FEET || made.start.y < STREET-1+FEET) return 'height'
  for (let i = 0; i < made.orbs.length; i++) {
    const a = made.orbs[i]
    if (Math.hypot(a.x-made.start.x,a.y-made.start.y,a.z-made.start.z) < clear) return 'start'
    for (let j = i+1; j < made.orbs.length; j++) {
      const b = made.orbs[j]
      if (Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z) < spacing) return 'near'
    }
  }
  return null
}
