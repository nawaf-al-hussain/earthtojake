// Two accents laid over every swing family's angles, before any bone moves.
// Through the bottom of the arc the body whips: chest down the line of
// travel, back arched, legs trailing with one knee folded. At the front of
// the arc the legs open: a kick through, a scissor or a drawn-up tuck. The
// torso and arms there are left to each family and its follow-through. Both
// are keyed to where the anchor is,
// so they follow the physics and vanish on a line hanging still.
import { mix, smooth, abs } from './atelier.js'

// How much of each accent a family takes — whip and open separately, so a
// held line can load through the bottom without giving away the leg shape
// that names it. The five originals and the speed line speak at full voice;
// the lazy hang and the cast's lines take softer shares, the pose takes
// (the sail, the compass) open more freely than the true lines (the kite,
// the swallow, the helix) whose legs are the read. A family added later
// stays silent until it is listed here.
const SHARE = [1, 1, 1, 1, 1, .8, .45, .4, .35, .35, .3, .45, .45, .35]
const OPEN_SHARE = [1, 1, 1, 1, 1, .8, .45, .4, .3, .3, .25, .5, .35, .3]

const WHIP = {lean:40, fold:-20, bend:4, longLift:-26, longKnee:16, longOpen:9, longToe:38,
  shortLift:2, shortKnee:74, shortOpen:12, shortToe:32, reach:-56, spread:42, elbow:14}
// Three ways for the legs to open, so the families stay apart at the front
// of the arc: a split kick, a long scissor, both knees drawn up.
const KICK = {longLift:62, longKnee:8, longOpen:12, longToe:36,
  shortLift:6, shortKnee:104, shortOpen:20, shortToe:30}
const SCISSOR = {longLift:40, longKnee:12, longOpen:30, longToe:38,
  shortLift:-32, shortKnee:40, shortOpen:34, shortToe:36}
const DRAW = {longLift:78, longKnee:96, longOpen:16, longToe:34,
  shortLift:44, shortKnee:122, shortOpen:26, shortToe:32}
const OPENS = [KICK, SCISSOR, KICK, DRAW, SCISSOR, DRAW, KICK, SCISSOR, KICK,
  KICK, SCISSOR, SCISSOR, SCISSOR, KICK]

// ahead: -1 at the back of the arc, 0 under the anchor, 1 out in front.
export function accents({ahead, speed, climb, hold, style}) {
  const share = (SHARE[style] ?? 0)*hold
  const spread = (OPEN_SHARE[style] ?? 0)*hold
  return {
    whip: .85*share*(1-smooth(.08,.62,abs(ahead)))*smooth(11,28,speed),
    open: .9*spread*smooth(.22,.72,ahead)*smooth(.5,6,climb)
  }
}

export function styleSwing(angles, context) {
  const {whip, open} = accents(context)
  for (const [shape, weight] of [[WHIP, whip], [OPENS[context.style] ?? KICK, open]]) {
    if (weight <= 0) continue
    for (const key in shape) angles[key] = mix(angles[key], shape[key], weight)
  }
  return angles
}
