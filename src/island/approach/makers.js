// What a worker builds for a part of the scenery that comes as the player
// nears it (approach.js): each maker gives the part's vertices from what
// its message holds, the same every time. They are the builders the
// scenery was made with at the start, which the workers hold already.
import {ironwork} from '../../world/tram/ironwork.js'
import {crossing} from '../water/late.js'
import {towerGalleries} from '../../world/bridge/tower/late.js'
import {landingDetail} from '../../world/bridge/landing/late.js'
import {carriages} from '../../world/el/late.js'

export const makers = {
  // The ironwork of an air tram station or pylon (world/tram.js).
  ironwork,
  // The full model of a bridge up the river, or the statue (water/index.js).
  crossing,
  // The tide walk and galleries of a Brooklyn Bridge tower
  // (world/bridge/tower.js).
  galleries:towerGalleries,
  // The fine work of the bridge's Manhattan landing
  // (world/bridge/landing.js).
  landing:landingDetail,
  // The bodywork of one service of the elevated lines' trains (world/el.js).
  carriages
}

export function make(message) {
  const maker = makers[message.maker]
  if (!maker) throw new Error('No maker for '+message.maker)
  return maker(message)
}
