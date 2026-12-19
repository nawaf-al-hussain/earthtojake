import { annex } from '../street/map.js'
import { rooms } from './park/site.js'
import { terrain } from './park/terrain.js'
import { ground } from './park/ground.js'
import { features } from './park/features.js'
import { west, north, deck } from './park/plan.js'
import { tide, pool, afloat } from './park/basin.js'
import { rings } from './park/rings.js'
export { parkGrove } from './park/plan.js'

// A raised park, four blocks by three. The through streets carry on
// underneath, so the lawns, the lake and the wood are one piece of ground.
export function* park(ctx) {
  const site = rooms(ctx,annex.park.west,annex.park.north)
  site.ctx = ctx
  terrain(site)
  ground(site)
  features(site)
  // Water of its own level, for the motor, down to the bed and no lower:
  // the streets run on underneath.
  ctx.pond = {level:deck+tide,floor:deck+pool-.2,at:(x,z) => afloat(x-west,z-north)}
  rings(ctx)
  yield* site.finish()
}
