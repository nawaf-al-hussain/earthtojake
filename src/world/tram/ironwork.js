// The ironwork of one of the air tram's stations or pylons, on its own:
// the vertices that are drawn only from close by. The tram builds these
// with the rest of the tower; where the scenery comes as the player nears
// it (the island's approach.js) a worker builds them again here, the same
// to the byte, and the colliders it would lay are left out.
import {Batch} from '../batch.js'
import {station} from './station.js'
import {pylon} from './pylon.js'

// The distance a tower's ironwork is drawn within, from the eye.
export const IRONWORK = {station:237,pylon:186}

// x, z, turn: where the tower stands and how it faces; terminal: a station
// (or a pylon); index: which of them; y: its cable height.
export function ironwork({x,z,turn,terminal,index,y}) {
  const shell = new Batch().push(x,0,z,turn), detail = new Batch().push(x,0,z,turn)
  const none = () => {}
  if (terminal) station(shell,detail,none,!!index,y)
  else pylon(shell,detail,none,index,y)
  return detail.pop().geometry()
}
