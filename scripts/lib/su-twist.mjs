// The §12 folded-twist candidate (task/su-twist-pelvis): the SU rips'
// Clown001 skins carry four REAL weighted twist bones per body — L/R
// Arm1_twist (mid-upper-arm) and L/R Arm2_twist (mid-forearm) — and the
// builder's MAP folds every one into its limb bone, so the layout's own
// twist joints (rig-layout.js: upperarm_twist, lowerarm_twist, one on
// each limb) ship weightless. Every twist driver — the retarget path's
// ForeTwist transfer (spider/bridge.js), shoes' lowerleg_twist skin, any
// future clip bank — moves empty bones on the imported casts, and the
// twist skin glues rigidly to the limb. Measured across the drop
// (scripts/su-twist-probe.mjs + the weighted-presence survey): 34,485 of
// 174,492 vertices touch a twist bone, 21,342 twist-dominant; the
// forearms split elbow/twist on 98 of 100 sources (both joints weighted);
// the upper arms carry their WHOLE skin on the twist on 56 of 100 (the
// exporter's convention — Arm1 names the chain but weighs nothing), both
// weighted on 41, twist bones absent on 3 (spiderham's mitt arms).
//
// This module returns the source-joint -> layout-twist map the builder
// splices over its fold, per side: every twist bone the skin actually
// WEIGHS maps onto its own layout joint — the joint then bakes its
// position from the source twist's bind (mid-arm, not the synthesized
// offset) and the bind audit covers it like any mapped bone. Under the
// shipped procedural path the rendering is unchanged (the twist joint is
// a rigid child of its limb — the same skinning matrix either way, the
// stretch audit measures it) — what changes is that the twist skin now
// follows twist drivers, exactly as it followed the source rig's own
// twist bones. Unweighted or absent twist names map nothing and the
// fold stands (spiderham, Little Venom).
const TWISTS=[['Arm1_twist','upperarm_twist'],['Arm2_twist','lowerarm_twist']]

// `weighted` — the set of source joint names the skin actually weighs
// (weight > 0). Returns the splice map (possibly empty).
export function twistJointMap(weighted,side){
  const map={}
  for(const [twist,joint] of TWISTS)
    if(weighted.has('Clown001'+side+twist))
      map['Clown001'+side+twist]=joint+'_'+side.toLowerCase()
  return map
}
