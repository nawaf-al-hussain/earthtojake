// A course a player made, in the shape of the cities' own (routes/course.js),
// so the race runs it as it runs theirs: the same spheres, the same pass
// through them, the same clock, splits and best time kept in the browser.
import { RADIUS, nameOf } from './code.js'
import { topSpeed, pace } from '../routes/course.js'

// How far outside an orb's painted edge a pass still counts, as the cities'.
export const MARGIN = 3

// `made`: {start, orbs, code} from the link or the maker. `city`: the city's
// own course, for its north. `label`: the name the clock shows. `titled`:
// whether the title card shows as it starts, as on a page's load, and
// `named`: what gives the course's name for it, if it has one.
export function raceOf(made,city,{label = 'Course',titled = true,named = null} = {}) {
  const rings = made.orbs.map(o=>[o.x,o.y,o.z,RADIUS,'sphere'])
  return {
    version:'made-'+nameOf(made.code),
    title:'Player course',
    physics:city.physics,
    north:city.north,
    // The start is an orb like the rest: the player appears at its middle
    // and the clock runs from the moment their middle leaves it, as it does
    // from leaving the summit roof on the cities' own (routes.js).
    start:{x:made.start.x,y:made.start.y,z:made.start.z,r:RADIUS,orb:true},
    rings,
    legs:[{name:label,end:rings.length-1}],
    margin:MARGIN,
    titled,
    named,
    // Spheres are entered from any side: no way through to face.
    facing:()=>[0,1]
  }
}

// The Worker's floors for a finish of a published course, as the cities'
// own are made (routes/course.js): no leg faster than the flat gap between
// the edges a pass counts at, at their top speed, and no run faster than
// their pace over all of them. They turn away only a run no one could fly.
export function floors(made) {
  const from = [made.start,...made.orbs].map(o=>({...o,r:RADIUS}))
  const fastest = made.orbs.map((o,i)=>Math.floor(100*Math.max(0,
    Math.hypot(o.x-from[i].x,o.z-from[i].z)-RADIUS-from[i].r-2*MARGIN)/topSpeed))
  return {rings:made.orbs,fastest,fastestRun:Math.floor(fastest.reduce((a,b)=>a+b,0)*topSpeed/pace)}
}
