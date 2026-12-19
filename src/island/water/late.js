// The pieces of the harbour whose full models come as the player nears
// them (../approach.js): the bridges up the river and the statue. Each is
// drawn in full only within its reach, and as its far blocks beyond. By
// name, as the harbour names them.
import {manhattanBridge,williamsburg} from './steel.js'
import {queensboro} from './queensboro.js'
import {liberty} from './liberty.js'

export const LATE = {
  'Manhattan Bridge':manhattanBridge,
  'Williamsburg Bridge':williamsburg,
  'Queensboro Bridge':queensboro,
  'Statue of Liberty':liberty
}

// The full model of one of them, as the harbour builds it at the start.
export const crossing = ({piece}) => LATE[piece]().near.geometry()
