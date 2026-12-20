// Whether a course a player made can be raced in a city: the check a link's
// course meets as it arrives (index.js), and the one the Worker runs on a
// course before it goes on the city's list (worker/community.js), so the
// list never holds a course the game would turn away. It needs nothing of
// the city built: its edges, the heights, the orbs' spacing and the start's
// room from them (place.js). The maker checks the buildings as each orb is
// placed.
import { SPACING } from './code.js'
import { admit, edgesOf } from './place.js'
import { CLEAR } from './layout.js'

// Each city's edges as its build leaves them on the stage: Sunset City's
// three districts (world.js) and the island's box round its tiles, 500 m
// past them east and west and 700 m north and south (island/index.js), so
// the Worker needs neither city. A test keeps them the same.
export const stages = {
  sunset:{expanded:true,borough:true,crossing:true},
  manhattan:{crossing:true,edges:[['x',-6378,1],['x',15662,-1],['z',-3364,1],['z',3350,-1]]}
}

// Why a course (decoded, code.js) cannot be raced in `city`, or null:
// 'broken' for none, 'city' for another city's, else admit()'s reason.
// `within`: the city's edges, from the built city in the game.
export function refuse(course,city,within = stages[city] && edgesOf(stages[city])) {
  if (!course) return 'broken'
  if (course.city !== city || !within) return 'city'
  return admit(course,within,{spacing:SPACING,clear:CLEAR})
}
