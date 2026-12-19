// A tower's tide walk and galleries made again, for where the scenery
// comes as the player nears it (island/approach.js): the same batch the
// tower fills at the start, with its masonry, lamps, colliders and lights
// (made once, then) thrown away.
import { Matrix4 } from 'three'
import { Batch } from '../../batch.js'
import { galleries } from '../tower.js'

const nothing = new Proxy({},{get:() => () => {}})

// frame: the bridge's placement, as a matrix's sixteen numbers. s, skew:
// the tower's chainage and the skew of its plan.
export function towerGalleries({frame,s,skew}) {
  const m = new Matrix4().fromArray(frame)
  return galleries(new Batch().push(m),nothing,nothing,m,s,skew).geometry()
}
