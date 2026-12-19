// The bodywork of one of the elevated line's two services, built again as
// the player nears a line (island/approach.js): every vertex its trains
// share, as world/el.js made them at the start.
import {model} from '../rail/train.js'
import {line} from './plan.js'

export const carriages = ({service}) => model(service,false,line.floor).body
