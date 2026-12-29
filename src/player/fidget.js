// Left standing long enough she stretches on her own, once, and settles. It
// draws through its own dance player, so none of emote mode comes with it:
// no HUD, no hushed radio, no borrowed arrow keys.
import { dance } from './dance.js'

export const PATIENCE = 24, LENGTH = 3.6

export function fidget(rig, player=dance(rig)) {
  let idle = 0, age = 0, on = false
  return function step(dt, action, speed, busy, reset) {
    const ground = !action || action.mode === 'ground'
    const resting = ground && speed < .1 && !busy && !action?.perched &&
      !action?.windup && !action?.beam && !action?.move
    idle = resting && !reset ? idle+dt : 0
    if (!on && idle > PATIENCE) { on = true; age = 0; player.play('stretch') }
    if (on) {
      age += dt
      // Anything else she is asked to do ends it at once.
      if (!resting || age > LENGTH) { on = false; idle = 0; player.play('') }
    }
    return player(dt, ground, speed, reset)
  }
}
