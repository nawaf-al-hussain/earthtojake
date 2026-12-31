// Left standing long enough she stretches on her own, once, and settles; the
// next long rest she checks her shooter, the one after she shakes it out, and
// so on by turns. It draws
// through its own dance player, so none of emote mode comes with it:
// no HUD, no hushed radio, no borrowed arrow keys.
import { dance } from './dance.js'

export const PATIENCE = 24, LENGTH = 3.6
const REPERTOIRE = [['stretch',LENGTH],['webcheck',3.1],['limber',3.4]]

export function fidget(rig, player=dance(rig)) {
  let idle = 0, age = 0, on = false, turn = 0, length = LENGTH
  return function step(dt, action, speed, busy, reset) {
    const ground = !action || action.mode === 'ground'
    const resting = ground && speed < .1 && !busy && !action?.perched &&
      !action?.windup && !action?.beam && !action?.move
    idle = resting && !reset ? idle+dt : 0
    if (!on && idle > PATIENCE) {
      const [id,time] = REPERTOIRE[turn++ % REPERTOIRE.length]
      on = true; age = 0; length = time; player.play(id)
    }
    if (on) {
      age += dt
      // Anything else she is asked to do ends it at once.
      if (!resting || age > length) { on = false; idle = 0; player.play('') }
    }
    return player(dt, ground, speed, reset)
  }
}
