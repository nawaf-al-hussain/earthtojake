// The start of a course a player made: an orb like the others, in gold.
// The clock waits while the player is inside it and runs from the moment
// they leave it (routes.js). It is not drawn while they are inside, in the
// maker or in a race, so the start looks as the cities' own do; from
// outside it shows where the course begins.
import { shell } from '../routes/spheres.js'
import { RADIUS } from './code.js'

export const gold = {deep:[.55,.32,.02],hot:[1.25,.9,.25],core:[1.45,1.3,.75]}

// Give a shell these colours. A shell takes the race's own as it is shown,
// so these go on after each show.
export function colour(s,c) {
  s.uniforms.deep.value.fromArray(c.deep)
  s.uniforms.hot.value.fromArray(c.hot)
  s.uniforms.core.value.fromArray(c.core)
}

// Whether a body with its feet at `p` has its middle, a metre up, inside
// the orb at `o`, as the race has it.
export const inside = (o,p) => !!o && Math.hypot(p.x-o.x,p.y+1-o.y,p.z-o.z) < RADIUS

// The gold orb, shown at `o` while the body with its feet at `p` is outside
// it, else hidden.
export function startOrb(ctx) {
  const s = shell(ctx)
  s.mesh.name = 'Course start'
  return {mesh:s.mesh,
    show(o,p) {
      s.show(o && p && !inside(o,p) ? {x:o.x,y:o.y,z:o.z,r:RADIUS} : null,1,.85)
      if (!s.mesh.visible) return
      colour(s,gold)
      s.uniforms.body.value.set(p.x,p.y+1,p.z)
    },
    dispose() {
      ctx.scene.remove(s.mesh)
      s.mesh.geometry.dispose()
      s.mesh.material.dispose()
    }}
}
