// character.js — the SpiderFuser character: the baked clip driver.
//
// The decompiled clips are RECONSTRUCTED now (bake v2, scripts/bake_v2.py):
// the game's own baked 6D hand/foot IK targets anchor an exact per-frame
// limb solve, the spine rides the avatar's runtime axes (preQ*R*postQ^-1),
// and every pose transfers to glTF through the verified F*R*F mirror
// (validated against the exported GLB's own rests). The driver plays those
// clips through a three AnimationMixer — the SpiderFuser animation system,
// mutually exclusive from the classic game's procedural one (which stays
// untouched on the classic path).
//
// Why clips and not the old procedural pose layer: the previous bake's
// muscle->bone math was wrong in three compounding ways (value mapping,
// composition, mirror), so the clips shattered the rig and the driver
// shelved them, posing bones by hand — a different animation system than
// SpiderFuser's. The v2 bake removes every approximated layer, so the
// character now moves exactly as the release moves.
//
// IP posture (PLAN.md): no SpiderFuser art is committed — the GLB lives at
// the gitignored drop point below and is fetched at runtime; the loader
// reports 'proxy' honestly when it is absent, and the mode runs on the
// shared actor as before.

import { Group, AnimationMixer, LoopOnce, LoopRepeat } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

// Where the owner drops the locally exported character (never committed;
// out/ is generated-only territory per AGENTS.md). mode.js re-exports this
// for its own docs/tests.
export const CHARACTER_PATHS = [
  'out/spidey/spider-fuser-anim.glb',
  'out/spidey/spider-fuser.glb',
]

// How fast clip changes crossfade (s). Short enough to keep the action
// readable, long enough to hide the state-machine seams.
const FADE = 0.18

// The state -> candidate clip chains (first present wins). Grounded speeds
// mirror the shared motor's readout: the release jogs at ~2, sprints at ~9
// (data/params.json), so the walk band sits between them.
const CLIP_FOR = {
  sprint: ['CombatRun', 'Sprint', 'Run', 'Walk'],
  walk: ['Walk', 'Walk2', 'Walk1'],
  idle: ['Idle', 'Stand', 'Idle2', 'Idle2'],
  land: ['Land', 'HeroLand', 'RollLand'],
  rise: ['Jump_Low', 'Jump_High', 'Fall_Start', 'Air'],
  fall: ['Fall_Front', 'Fall_Back', 'AirDown', 'Air'],
}
const SWING_FALLBACK = ['Swing14', 'Swing1', 'Swing2', 'Swing3']

const isSwing = s => /^Swing\d+$/.test(s || '')
const isEnd = s => /^SwingEnd/.test(s || '')

// Which state drives which clip this tick. Pure so the tests can pin the
// mapping without a GLB: attached rides the picked style's own swing clip,
// the release rides the picked end, grounded states mirror the motor.
export function clipFor(state = {}, has = () => true) {
  const pick = names => names.find(has) || null
  if (state.end && isEnd(state.end) && has(state.end)) return state.end
  if (state.attached) {
    if (state.style && isSwing(state.style) && has(state.style)) return state.style
    return pick(SWING_FALLBACK)
  }
  if (state.action === 'land') return pick(CLIP_FOR.land)
  if (state.action === 'air' || state.action === 'jump') {
    return (state.vy ?? 0) > 1 ? pick(CLIP_FOR.rise) : pick(CLIP_FOR.fall)
  }
  if (state.action === 'ground') {
    const speed = state.speed ?? 0
    if (speed > 6) return pick(CLIP_FOR.sprint)
    if (speed > 1.2) return pick(CLIP_FOR.walk)
    return pick(CLIP_FOR.idle)
  }
  return pick(CLIP_FOR.idle)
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

  let mixer = null
  let current = null
  const byName = new Map()

  function playImpl(name, { once = false } = {}) {
    if (!mixer || !name || name === current) return
    const next = byName.get(name)
    if (!next) return
    next.reset()
    next.setLoop(once ? LoopOnce : LoopRepeat, once ? 1 : Infinity)
    next.clampWhenFinished = once
    if (current && byName.has(current)) next.crossFadeFrom(byName.get(current), FADE, false)
    next.play()
    current = name
  }

  function driveImpl(state = {}) {
    if (!mixer) return
    const has = n => byName.has(n)
    playImpl(clipFor(state, has))
  }

  function updateImpl(dt = 0) {
    mixer?.update(dt)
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
        if (gltf.animations?.length) {
          mixer = new AnimationMixer(gltf.scene)
          for (const clip of gltf.animations) {
            byName.set(clip.name, mixer.clipAction(clip))
          }
          character.actions = Object.fromEntries(byName)
          character.mixer = mixer
          character.drive = driveImpl
        }
        character.source = 'glb'
        root.visible = true
        character.update = updateImpl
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

export default { createCharacter, CHARACTER_PATHS, clipFor }
