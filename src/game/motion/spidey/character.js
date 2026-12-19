// character.js — the SpiderFuser character: the owner-local skinned GLB,
// loaded when it is present, with a thin clip driver over the converted
// clips. IP posture (PLAN.md): no SpiderFuser art is committed — the GLB
// lives at the gitignored drop point below and is fetched at runtime; the
// loader reports 'proxy' honestly when it is absent, and the mode runs on
// the shared actor as before.
//
// The GLBs come from tools/spidey/export_fuser_glb.py (rig) and
// tools/spidey/bake_clips_glb.py (the 338 baked clips on the same rig —
// manifest alongside). The anim GLB carries both mesh and clips, so it is
// the primary path; the rig-only GLB is the fallback that still shows the
// character (idle pose, no motion).
//
// The clip driver mirrors the mode's state machine onto the mixer with the
// game's own baked clips:
//   - attached: the picked style clip (Swing1..13), looped — the bake holds
//     one cycle (loop:false in the manifest); a held swing may outlast it,
//     so the driver repeats the cycle, as the original's animator loops the
//     state until release.
//   - release: the style's SwingEnd* from the serialized `ends` table
//     (styles.json, the GetSwingEnd data), played once and held — the end
//     clips ARE the fall. The table's entry is chosen by the animator hand
//     float, mapped straight across the table (reconstruction: the
//     decompile's GetSwingEnd(data, hand) mapping is not visible).
//   - grounded: Sprint above the run pace, Idle below. The bake carries no
//     Run clip (the manifest marks it generic-skip — 0 frames), so Sprint
//     stands in for the fast ground loop, documented.
//   - airborne: Fall_Start once, then Fall_Front looped; landing: Land once.
// Every request walks a fallback chain against what actually baked, and a
// request the GLB cannot satisfy at all keeps the current clip.
//
// The full 1:1 FuserController layer machine (11 layers, 218 states) is the
// later locomotion phase; this driver is the honest interim that shows the
// converted clips on the converted rig.

import { Group, AnimationMixer, LoopOnce, LoopRepeat } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

// Where the owner drops the locally exported character (never committed;
// out/ is generated-only territory per AGENTS.md). mode.js re-exports this
// for its own docs/tests.
export const CHARACTER_PATHS = [
  'out/spidey/spider-fuser-anim.glb',
  'out/spidey/spider-fuser.glb',
]

// The clip requests, each with its fallback chain, first available wins.
// Names are the game's own (data/clips.json, the committed catalog).
const CLIP_FOR = {
  swing: style => [style], // the picked style's own clip
  end: clip => [clip, 'SwingEnd1', 'SwingEnd2'], // the table's pick, then a plain end
  groundFast: ['Sprint', 'Run', 'Idle'],
  groundSlow: ['Idle', 'Stand', 'Idle2'],
  airRise: ['Fall_Start', 'Air', 'Fall_Front'],
  airFall: ['Fall_Front', 'Air', 'Fall_Back'],
  land: ['Land', 'HeroLand', 'RollLand'],
}
// Ground pace that flips Idle to the fast loop. Between the game's jog (2.0)
// and sprint (9.0, params.json); a run the shared motor holds reads fast.
const RUN_PACE = 4.5

// How long a crossfade between clips takes. The styles carry a serialized
// startTransition (2 for Swing1) whose unit the dump does not define; the
// driver keeps one honest fixed fade instead of guessing it.
const FADE = 0.2

function pick(actions, names) {
  for (const n of names) if (actions[n]) return actions[n]
  return null
}

export function createCharacter({ scene = null, fetchImpl = null,
  paths = CHARACTER_PATHS, makeLoader = null } = {}) {
  const fetcher = fetchImpl ?? (typeof fetch === 'function' ? fetch : null)
  const root = new Group()
  root.visible = false
  if (scene) scene.add(root)

  const character = {
    source: 'proxy',
    root,
    mixer: null,
    actions: {},
    ready: null,
    drive() {},
    update() {},
    follow() {},
    face() {}, // the proxy turns nothing: the shared actor keeps its own facing
  }

  // The clip driver, closed over the mixer state. Rebound onto `character`
  // once a GLB lands.
  let current = null // the action playing now
  let endAction = null // the release clip, held until it finishes

  function play(action, { loop = LoopRepeat, fade = FADE } = {}) {
    if (!action) return
    if (action === current) {
      // A clamped one-shot asked for again (landing on Land twice) replays;
      // anything still running keeps running.
      if (action.loop === LoopOnce &&
          action.time >= action.getClip().duration - 1e-3) action.reset().play()
      else return
    }
    const prev = current
    action.setLoop(loop)
    action.reset()
    if (loop === LoopOnce) action.clampWhenFinished = true
    action.play()
    if (prev && fade > 0 && prev.isRunning() && prev !== action) {
      prev.fadeOut(fade)
      action.fadeIn(fade)
    }
    current = action
  }

  function driveImpl(state = {}) {
    const A = character.actions
    if (!Object.keys(A).length) return
    // A release clip owns the body until it has played out (or feet touch).
    if (endAction) {
      const done = endAction.loop === LoopOnce &&
        endAction.time >= endAction.getClip().duration - 1e-3
      if (!done && state.action !== 'ground' && state.action !== 'land') {
        if (current !== endAction) play(endAction, { loop: LoopOnce })
        return
      }
      endAction = null
    }
    if (state.end) {
      // The release tick: the serialized ends table's clip, once, held.
      const action = pick(A, CLIP_FOR.end(state.end))
      if (action) {
        endAction = action
        play(action, { loop: LoopOnce })
        return
      }
    }
    if (state.attached && state.style) {
      play(pick(A, CLIP_FOR.swing(state.style)))
      return
    }
    if (state.action === 'ground') {
      play(pick(A, (state.speed ?? 0) > RUN_PACE ? CLIP_FOR.groundFast : CLIP_FOR.groundSlow))
      return
    }
    if (state.action === 'air') {
      // rising (v > 0) reads as the jump-out fall; otherwise the fall loop
      const rising = (state.vy ?? 0) > 1
      play(pick(A, rising ? CLIP_FOR.airRise : CLIP_FOR.airFall))
      return
    }
    if (state.action === 'land') {
      play(pick(A, CLIP_FOR.land), { loop: LoopOnce })
      return
    }
    play(pick(A, CLIP_FOR.groundSlow))
  }

  async function load() {
    for (const path of paths) {
      try {
        if (!fetcher) throw new Error('spidey: no fetch available')
        const res = await fetcher(path)
        if (!res.ok) throw new Error('spidey: ' + path + ' -> ' + res.status)
        const buf = await res.arrayBuffer()
        const loader = makeLoader ? makeLoader() : new GLTFLoader()
        const gltf = await loader.parseAsync(buf, '')
        root.add(gltf.scene)
        character.mixer = new AnimationMixer(gltf.scene)
        // Only clips that actually baked carry tracks with a duration; the
        // manifest's generic-skip entries decode to nothing and are skipped.
        for (const clip of gltf.animations) {
          if (clip && clip.duration > 0) character.actions[clip.name] = character.mixer.clipAction(clip)
        }
        character.source = 'glb'
        root.visible = true
        character.drive = driveImpl
        character.update = dt => character.mixer?.update(dt)
        character.follow = (position, yaw = null, quaternion = null) => {
          root.position.copy(position)
          if (quaternion) root.quaternion.copy(quaternion)
          else if (yaw != null && Number.isFinite(yaw)) root.rotation.y = yaw
        }
        // The swing facing: slerp the root toward the arc's target at the
        // weight the mode computes (moveBlend * 7 * dt, UpdateSwing). three
        // keeps rotation and quaternion in sync, so the yaw mirror above and
        // this slerp hand the same field over cleanly.
        character.face = (targetQuat, weight) => {
          root.quaternion.slerp(targetQuat, Math.max(0, Math.min(1, weight)))
        }
        return 'glb'
      } catch {
        // next path; a 404 on the drop point is the honest proxy outcome
      }
    }
    return 'proxy'
  }

  character.ready = load()
  // The proxy keeps whatever follow the mode needs on the root itself: the
  // mode's own position/quaternion path drives the shared actor, so the
  // proxy follow is a no-op by design.
  return character
}

export default { createCharacter, CHARACTER_PATHS }
