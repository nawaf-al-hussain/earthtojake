// The Manhattan landing's fine work made again, for where the scenery
// comes as the player nears it (island/approach.js). The landing is built
// as at the start, on a page that keeps only its meshes: its colliders,
// lights, lamps and ticks (made once, then) are thrown away.
import { placement } from '../crossing.js'
import { walk } from '../measures.js'
import { landing } from '../landing.js'

const nothing = new Proxy({},{get:() => () => {}})

// name: the mesh wanted. x, z, yaw: where the bridge stands (its first
// tower and bearing). end, civic: as the bridge gave its walk.
export function landingDetail({name,x,z,yaw,end,civic}) {
  const made = {}
  const ctx = {crossing:true,solid() {},tick() {},material() {},scene:{add:mesh => { made[mesh.name] = mesh.geometry }}}
  landing(ctx,walk(placement({x,z,yaw}),nothing,{end,civic}))
  return made[name]
}
