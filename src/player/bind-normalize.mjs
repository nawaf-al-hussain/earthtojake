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
// segment (toward its named child), turns it onto the canonical direction
// with a shortest-arc rotation, and carries the composed turn rigidly down
// the subtree (twists, hands, fingers). The bind's inverse (the skin's IBM)
// is rebuilt so the skinning stays exact at the new bind. Carla-class binds
// measure near-identity deltas and pass through untouched.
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
  const walk = (b, here, delta) => {
    let total = delta
    const base = b.name.replace(/_[lr]$/, '')
    const side = b.name.slice(-1)
    const childName = CANON_CHILD[base] + '_' + side
    const child = (kids.get(b) ?? []).find(c => c.name === childName)
    const canon = CANON[b.name]
    if (canon && child && here) {
      const ci = idx.get(child)
      const {p: pc} = parts(ci)
      const cur = pc.clone().sub(here)
      if (cur.lengthSq() > 1e-10) {
        const seg = new T.Quaternion().setFromUnitVectors(cur.normalize(),
          new T.Vector3(...canon).normalize())
        total = seg.multiply(delta.clone())
      }
    }
    for (const c of kids.get(b) ?? []) {
      const ci = idx.get(c)
      const {p: pc, q: qc, s: sc} = parts(ci)
      const off = pc.clone().sub(here).applyQuaternion(total)
      bind[ci].compose(here.clone().add(off), total.clone().multiply(qc), sc)
      walk(c, here.clone().add(off), total)
    }
  }
  for (const r of roots) {
    const {p} = parts(idx.get(r))
    walk(r, p.clone(), new T.Quaternion())
  }
  if (inverses) for (let i = 0; i < bind.length; i++)
    inverses[i].copy(bind[i]).invert()
}
