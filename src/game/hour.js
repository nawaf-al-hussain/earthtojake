// The city's hour, as the Print page's Hour switch turns it (game/input/
// print.js): the evening on its round. The stock game stands at its own
// dusk — play.js's twilight ramps once, to where `state.night` says, and
// holds. With the switch on, the hour walks that same path again and
// again: the dusk deepens into full night over four minutes, the night
// holds for one, the light comes back over two, and the city rests at its
// own dusk for two before the round begins again. Every consumer of the
// dusk — the sky's stars and moon (render/sky.js), the paving's lamps
// (island/look/paving.js), the river (island/water/river.js), the signs
// (game/routes/columns.js), the printed pass's indigo air (render/
// finish.frag) — already reads the hour continuously, so the round is
// only a moving target on the path they all follow.
//
// A pure function of the game clock, and nothing else: a course run that
// restarts restarts its hour with it, and two runs of the same course
// draw the same evening — nothing here reads the wall clock or a random
// source, so a replay draws what the run drew.

// The round's four legs, in seconds of game time.
export const DUSK_IN = 240   // the dusk deepens into full night
export const NIGHT_HOLD = 60 // the night holds
export const DAWN_OUT = 120  // the light comes back
export const DUSK_REST = 120 // the city rests at its own dusk

// The whole round.
export const ROUND = DUSK_IN + NIGHT_HOLD + DAWN_OUT + DUSK_REST

// The one shaping curve, three times: slow to start, slow to settle, so
// every leg opens and closes gently and no hour ever snaps.
const ease = x => {
  x = Math.min(1, Math.max(0, x))
  return x * x * (3 - 2 * x)
}

// The hour at the game clock t, from 0 (the stock dusk) to 1 (full night).
// Beyond the round it wraps; before it — a negative clock, which a course
// start can hand over — it wraps the same way.
export function hourWave(t) {
  const clock = ((t % ROUND) + ROUND) % ROUND
  if (clock < DUSK_IN) return ease(clock / DUSK_IN)
  const past = clock - DUSK_IN
  if (past < NIGHT_HOLD) return 1
  if (past < NIGHT_HOLD + DAWN_OUT) return 1 - ease((past - NIGHT_HOLD) / DAWN_OUT)
  return 0
}
