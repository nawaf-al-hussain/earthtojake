// Bind normalization: re-aims every pack rig's bind limb directions onto the
// Carla-class convention the procedural solvers were tuned on.
//
// Why: movement() poses every limb with ABSOLUTE frames — arm(), the swing
// pose and the idle all aim in the chest frame with constants tuned against
// the rook pack's bind (arms 45° out-down, thighs plumb, measured on the
// tam-class people packs). The limb directions themselves ride the bind:
// skeleton() decomposes each joint's place from the bind, and the rendered
// limb direction is the solver's aim composed with that bind-derived child
// place. The native pipeline (scripts/ghost-native.mjs, su-native.mjs)
// builds the layout tree from the RIP's own bind positions — Spider-Man
// Unlimited rips ship arms abducted 54-71° (Carla: 45°) and TASM2 ships a
// wide-stride thigh bind (20° vs 1.6°) — so every aim inherits the
// difference: idle arms pinned out toward the armpits, swing legs splayed,
// one figure to the next reading differently by its rip's bind. Measured
// with the offline poser (scripts/analyze-pose.mjs): idle arm angle =
// bind angle − ~28° on every pack, before this pass.
//
// The pass walks the bind parents-first, measures each limb bone's own
// segment (toward its named child) from the parent's ORIGINAL bind position,
// turns it onto the canonical direction with a shortest-arc rotation, and
// carries the composed turn rigidly down the subtree (twists, hands,
// fingers). The invariant that keeps multi-error chains (leg chains, where
// thigh AND shin both splay) honest: a child's offset is measured from the
// parent's old position and rotated by the joint's LOCAL seg only — the
// accumulated total rides the bind quaternions (the frames) and never the
// position re-aims. Measuring from an already-moved parent, or rotating
// offsets by the accumulated turn, applies each ancestor's re-aim twice and
// inflates segments (measured: TASM2's toe ×3.2, shin +12%, ankles crossed).
// The bind's inverse (the skin's IBM) is rebuilt so the skinning stays
// exact at the new bind. Carla-class binds measure near-identity deltas and
// pass through untouched.
//
// The re-aim STOPS at the ankle: the foot subtree (foot, ball, toes) keeps
// its authored bind quats. movement()'s foot pose is an absolute aim composed
// with the bind's world quat (skeleton(): goal = aim ∘ q), tuned against the
// rook's authored foot — so an untouched foot quat renders the authored,
// level sole on every pack. Letting the leg's accumulated turn ride into the
// foot rolls the sole by that whole turn (measured: TASM2's rendered foot
// frame swings 43° at idle — the "feet wider" regression; gwen/venom ~15°),
// while the ankle absorbing the leg's tip as its own flexion keeps the sole
// level and the skin continuous. The foot's POSITION still follows the
// re-aimed shin (the offset rides the shin's own seg), so the ankle stays on
// the canon leg line.
import * as T from 'three'

const CANON = {
  upperarm_l: [0.1982, -0.1982, 0], lowerarm_l: [0.2131, -0.2131, 0.1405],
  hand_l: [0.049, -0.0507, 0.066], upperleg_l: [-0.015, -0.548, 0],
  lowerleg_l: [-0.0113, -0.4216, -0.0307],
  upperarm_r: [-0.1977, -0.1977, 0], lowerarm_r: [-0.2065, -0.2065, 0.1362],
  hand_r: [-0.0473, -0.0499, 0.0676], upperleg_r: [0.0064, -0.5493, 0],
  lowerleg_r: [0.0049, -0.421, -0.0307]
}
const CANON_CHILD = {upperarm: 'lowerarm', lowerarm: 'hand', hand: 'index_01',
  upperleg: 'lowerleg', lowerleg: 'foot'}

// `bones` the rig's joints (parented), `bind` the world bind matrices in the
// same order. `inverses`, if given (the skin's boneInverses), is rebuilt to
// match — call before the rig is posed or rendered.
export function normalizeBind(bones, bind, inverses = null) {
  const idx = new Map(bones.map((b, i) => [b, i]))
  const kids = new Map(bones.map(b => [b, []]))
  const roots = []
  for (const b of bones) {
    const p = b.parent && idx.has(b.parent) ? b.parent : null
    if (p) kids.get(p).push(b)
    else roots.push(b)
  }
  const parts = i => {
    const p = new T.Vector3(), q = new T.Quaternion(), s = new T.Vector3()
    bind[i].decompose(p, q, s)
    return {p, q, s}
  }
  const I = new T.Quaternion()
  const walk = (b, newP, oldP, delta) => {          // oldP = b's ORIGINAL bind position
    let total = delta
    const base = b.name.replace(/_[lr]$/, '')
    const side = b.name.slice(-1)
    const childName = CANON_CHILD[base] + '_' + side
    const child = (kids.get(b) ?? []).find(c => c.name === childName)
    const canon = CANON[b.name]
    let seg = null
    if (canon && child && oldP) {
      const ci = idx.get(child)
      const cur = parts(ci).p.clone().sub(oldP)     // measure from the OLD position
      if (cur.lengthSq() > 1e-10) {
        seg = new T.Quaternion().setFromUnitVectors(cur.normalize(),
          new T.Vector3(...canon).normalize())
        total = seg.clone().multiply(delta.clone())
      }
    }
    for (const c of kids.get(b) ?? []) {
      const ci = idx.get(c)
      const {p: pc, q: qc, s: sc} = parts(ci)
      // The ankle stops the turn: the foot subtree keeps its authored quats
      // (its position still follows the re-aimed shin via this bone's seg).
      const stop = c.name.replace(/_[lr]$/, '') === 'foot'
      const local = canon ? (seg ?? I) : delta      // LOCAL seg for positions…
      const childNewP = newP.clone()
        .add(pc.clone().sub(oldP).applyQuaternion(local))    // …placed from the NEW position
      bind[ci].compose(childNewP, stop ? qc : total.clone().multiply(qc), sc)
      walk(c, childNewP, pc.clone(), stop ? I : total)
    }
  }
  for (const r of roots) {
    const {p} = parts(idx.get(r))
    walk(r, p.clone(), p.clone(), new T.Quaternion())
  }
  if (inverses) for (let i = 0; i < bind.length; i++)
    inverses[i].copy(bind[i]).invert()
}
