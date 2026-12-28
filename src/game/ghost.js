import { Vector3 } from 'three'
import { createNib } from './fiber/nib.js'
import { createMarks } from './fiber/marks.js'
import { spool } from './fiber.js'
import { director } from '../player/phases.js'

// The ghost: a replay's runner, drawn in the city with the player's own
// pen. The rig is a person built on the cast bench like any other (the
// game's own character, wearing the player's outfit), posed by the same
// procedural engine the crowd's others stand in — the replay's pose byte
// names the mode, the spline carries the flight — and the web is the
// player's own spools and marks, fed from the recorded hands and anchors.
// Nothing here touches the motor: the ghost rides the run's own clock,
// which routes.step keeps.
export function createGhost({scene, u, make, outfit, routes}) {
  const TAU = Math.PI * 2
  let rig = null, web = null, shown = false
  // The synthetic action, as the motor holds one, so the solvers read it
  // the way they read the wire's others.
  const velocity = new Vector3()
  const anchor = new Vector3()
  const action = {mode: 'ground', age: 0, velocity, hand: 0, anchor: null,
    wall: null, support: null, grade: null, sample: null, impact: 0, tension: 0, dive: false, touchdown: Infinity, rise: 0, crest: 0,
    boundary: false, ascent: null, hoist: null, holdDist: 0, releaseRise: 0,
    move: null, moveAge: 0, flow: 0, slack: 0, releaseQuality: 0, releaseAge: Infinity, hang: 0, speed: 0, swivel: 0,
    cornerLeft: null, cornerRight: null, runWall: null, gliding: false, glide: 1, trickGate: false, trickAim: null}
  const view = director()
  const motor = {position: new Vector3(), action}

  function ensure() {
    if (rig) return
    rig = make()
    if (!rig) return
    rig.limits = null
    try { rig.wear(outfit?.()) } catch { /* the outfit is the rig's own then */ }
    scene.add(rig.root)
    rig.root.visible = false
    const nib = createNib({scene, u, low: true})
    web = {nib, marks: createMarks(nib), dye: {tint: [1, 1, 1]},
      reels: null}
    web.reels = [spool(nib, web.marks, 1, web.dye), spool(nib, web.marks, -1, web.dye)]
  }

  // One step of the replay's own life. The ghost exists only while a run
  // carries it: routes' specter holds the pose, or null, every frame.
  function step(t, dt) {
    const specter = routes().specter
    const pose = specter?.pose
    if (!pose) {
      if (shown) {
        rig.root.visible = false
        shown = false
        for (const reel of web?.reels ?? []) reel.reset()
        web?.marks.reset()
        web?.nib.flush()
      }
      return
    }
    ensure()
    if (!rig || !web) return
    // The rig rides the spline's own word.
    rig.root.position.set(pose.x, pose.y, pose.z)
    rig.root.rotation.y = pose.yaw * TAU
    motor.position.copy(rig.root.position)
    velocity.set(pose.vx, pose.vy, pose.vz)
    const held = pose.hand === 1 || pose.hand === 2
    action.mode = pose.mode
    action.hand = pose.hand === 2 ? -1 : held ? 1 : 0
    action.anchor = pose.anchor ? anchor.set(pose.anchor.x, pose.anchor.y, pose.anchor.z) : null
    action.tension = pose.mode === 'swing' ? .85 : 0
    action.age += dt
    action.moveAge += dt
    if (!shown) { action.age = 0; action.moveAge = 0 }
    shown = true
    rig.root.visible = true
    const speed = Math.min(30, Math.hypot(pose.vx, pose.vz))
    rig.update(t, dt, speed, false, view(action, dt, false))
    // Their line, from where the wrists now are: the same spools the
    // player's own web runs, fewer of each line's samples at this
    // distance's manners (the crowd's own fine).
    for (let i = 0; i < 2; i++) {
      const side = i ? -1 : 1
      const target = action.anchor && action.hand === side ? action.anchor : null
      web.reels[i].step(t, dt, rig.wrists[i], target, action, pose.yaw * TAU, u, 0, .4)
    }
    web.marks.step(t, dt, motor, rig, action.hand)
    web.nib.flush()
  }

  // Done with: off the scene, out of the GPU. The rig is the cast bench's
  // (kept, as any other person is); only the web is the ghost's own.
  function dispose() {
    if (!web) return
    web.nib.mesh.removeFromParent()
    web.nib.dispose?.()
    web = null
    shown = false
    if (rig) rig.root.visible = false
  }

  return {step, dispose}
}
