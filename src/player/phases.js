// The motor says what Rook is doing. This is the one place that decides
// which set of poses draws it. The solvers in movement.js and acrobat.js
// only ever see a mode they already know, plus the name of a move.
//
// A move is the finer state within a mode. The motor names it in
// `action.move` and counts its seconds in `action.moveAge`. Wiring a new
// one is a row in this table and a pose to draw it.
//
//   move     drawn as  by                        the motor also sets
//   zip      air       acrobat dash()            anchor (where the burst ends, unseen), hand
//   point    swing     acrobat zip(), arriving   anchor (the perch), hand
//   corner   swing     acrobat swing(), banked   anchor (the corner), hand, tension
//   launch   jump      acrobat spring()          velocity
//   wallrun  air       acrobat wallrun()         runWall (the wall's normal), velocity
//   glide    air       acrobat glide()           gliding (the wing is out), glide (fuel 0-1)
//   perch    ground    the wind-up crouch
//   skid     ground    movement, braking legs    velocity
//   roll     land      acrobat tumble()          velocity
//   scamper  air       acrobat scamper()         ascent (the wall's normal, unseen), runUp
const onFoot = a => a.mode==='ground' || a.mode==='land'
const aloft = a => a.mode==='air' || a.mode==='jump' || a.mode==='swing'
const onLine = a => !!a.anchor && aloft(a)
export const moves = {
  zip:    {as:'air', when:onLine},
  point:  {as:'swing', when:onLine},
  corner: {as:'swing', when:onLine},
  launch: {when:a=>a.mode==='jump' || a.mode==='air'},
  wallrun:{when:a=>a.mode==='air' && !!a.runWall},
  glide:  {when:a=>!!a.gliding && aloft(a) && !onLine(a)},
  perch:  {when:onFoot},
  skid:   {when:onFoot},
  roll:   {when:onFoot},
  scamper:{as:'air', when:()=>false}
}

// The move in play, or null when the name is unknown or out of place.
export function moveOf(action) {
  const name = action.move
  return name && Object.hasOwn(moves,name) && moves[name].when(action) ? name : null
}

// How a touchdown is taken, by the speed of the fall and the speed along
// the roof at contact, both in metres per second. Shared with the sound.
export function landingOf(impact,speed) {
  if (impact<27) return impact<9 ? 'step' : 'crouch'
  return speed>6.5 ? 'roll' : 'three'
}

// In the offline capture build, ?rehearse=zip (or point, corner, launch,
// perch, skid, roll, glide) plays a move over ordinary swinging, so its
// poses can be looked at without the motor performing it.
const rehearsal = ((typeof __CAPTURE__!=='undefined' && __CAPTURE__) ||
  (typeof __TEST__!=='undefined' && __TEST__)) &&
  new URLSearchParams(globalThis.location?.search ?? '').get('rehearse')
function rehearse(action) {
  switch (rehearsal) {
    case 'zip': case 'point': case 'corner':
      return action.mode==='swing' && action.anchor && action.hoist==null
    case 'launch': return action.mode==='jump' && action.age<.5
    case 'perch': return action.mode==='ground' && !action.velocity?.lengthSq()
    case 'skid': return onFoot(action) && Math.hypot(action.velocity.x,action.velocity.z)>9
    case 'roll': return action.mode==='land'
    case 'glide': return aloft(action) && !onLine(action)
    case 'scamper': return true
  }
  return false
}

// A view of the action for the solvers: the same fields, with the mode a
// move is drawn as, the move itself and its age.
export function director() {
  let source, view, last = null, perched = false
  return (action,dt,reset) => {
    if (!action) return action
    if (action!==source) {
      source = action
      view = Object.create(action)
      last = null
    }
    const staged = rehearsal && rehearse(action)
    // The wing is the motor's truth: it never names the move, so the
    // director derives it from the flag once the named moves are heard.
    // A rehearsal borrows the flag with a full tank, since a plain air
    // action carries none.
    const named = staged ? null : moveOf(action)
    const move = staged ? rehearsal : named || (moves.glide.when(action) ? 'glide' : null)
    if (staged && move==='glide') { view.gliding = true; view.glide ??= 1 }
    // The scamper's rehearsal holds the free run's own marks, so its
    // drawing is looked at without the motor performing it.
    if (staged && move==='scamper') {
      view.ascent ??= {x:0,y:0,z:1}
      view.runUp = true
    }
    view.mode = move && moves[move].as || action.mode
    const age = reset || move!==last ? 0 : view.moveAge+dt
    // Only a move the motor itself named carries the motor's age; the
    // glide counts from the tick its wing opened.
    view.moveAge = named && action.moveAge>=0 ? action.moveAge : age
    // Pulled to a point and left alone, she stays down on it, ready to
    // spring, until she is asked to move. The rehearsal's staged perch
    // holds the same pose, so it can be looked at without the motor's
    // zip — the staged flag is boolean, so the move name is the test.
    const v = action.velocity
    if (reset || !onFoot(action) || v && Math.hypot(v.x,v.z)>1) perched = false
    else if (last==='point' && !move) perched = true
    else if (move==='perch') perched = true
    view.move = last = move
    view.windup = action.windup || move==='perch' || perched
    view.perched = perched
    return view
  }
}
