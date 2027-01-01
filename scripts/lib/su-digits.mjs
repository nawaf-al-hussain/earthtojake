// The §12 folded-digit-weights candidate (task/su-digits): the SU rips'
// Clown001 skins carry fifteen REAL weighted digit joints per hand —
// measured on Agent Venom: 26-43 vertices per proximal joint (the palm
// carries 143), every one of the thirty arm-digit joints across the drop
// in use — and the builder's MAP folds every one of them into `hand`, so
// the layout's synthesized finger chains carry no mesh weights and the
// procedural idle curl moves empty bones: the hands read mitten-still
// against rook's curled ones. This module orders the rip's five digit
// chains onto the layout's five finger chains off their own bind
// positions — the exporter's numbering is NOT trusted — and returns the
// source-joint -> layout-finger map the builder splices over its fold.
//
// The measured family pattern (Agent Venom + 1602 Spider-Man, both sides,
// identical to ~3 mm — the 57-joint Clown bind every healthy file shares
// to the millimetre, and the A-pose is symmetric): the thumb is the chain
// whose first joint sits nearest the palm (d1 .055 against .115-.123 for
// the four fingers); the four long chains fan across the hand plane and
// their first joints' file-Z spread orders them palmar-most first — index
// z +.083, middle +.036, ring +.022, pinky -.014 (the file is Z-up facing
// -Y before the builder's fix(); the spread direction is the same on both
// sides, so one rule serves hand_l and hand_r).
//
// Guards: a side missing any joint of any chain folds that side entirely —
// the builder keeps its digit->hand entries and the mitt behavior stands,
// exactly the shipped bytes. A present-but-unweighted chain still maps:
// the weight remap is per vertex and simply finds nothing to move, which
// is the same outcome the fold had, one bone later in the chain.
const PAD=n=>String(n).padStart(2,'0')
const GROUPS=['01','21','31','41','51']
export const FINGERS=['thumb','index','middle','ring','pinky']

// `bindP` maps source joint name -> THREE.Vector3 (the builder's fixed,
// family-fit frame; mirroring already applied). Returns null when the
// side cannot carry the mapping.
//
// Partial chains map (2027-01-02): the shipped guard required all five
// chains × three joints and folded four real rips to whole-hand mitts for
// no gain — spidervenom, spiderham, spidermanhomecoming and spidergwen2
// carry three or four usable chains with the distal phalanx absent (the
// rip's own export), and the guard threw the working fingers away with
// the broken one. A chain is usable when its PROXIMAL joint exists; the
// depths that exist map preservingly (a missing distal leaves its layout
// slot to the synthesized continuation, poseable and harmless); the
// geometry rules are per-chain, so a subset orders exactly as the full
// set did — thumb nearest the palm, the long chains palmar-most first.
// Any arm-digit joint an unusable group still carries folds to the hand
// explicitly, so it can never reach the head catch-all.
export function digitFingerMap(bindP,side){
  const palm=bindP['Clown001'+side+'ArmPalm']
  if(!palm)return null
  const groups=GROUPS.map(grp=>{
    const p=[1,2,3].map(k=>bindP['Clown001'+side+'ArmDigit'+PAD(+grp+k-1)])
    return {grp,p,present:[1,2,3].filter(k=>p[k-1])}
  })
  const usable=groups.filter(g=>g.present.includes(1))
  if(usable.length<2)return null
  const ranked=usable.map(g=>({
    grp:g.grp,d1:g.p[0].distanceTo(palm),z:g.p[0].z-palm.z,present:g.present}))
  // The thumb: nearest first joint, with the family's measured margin
  // (.055 vs .115+) — a tie would be a foreign rig, and the nearest is
  // still the least-wrong pick; the long chains order palmar-most first
  // onto index/middle/ring/pinky in that order.
  const thumb=ranked.reduce((a,b)=>b.d1<a.d1?b:a)
  // Chains carry their own present depths: a partial chain maps what
  // exists, preservingly — a missing distal leaves its layout slot to the
  // synthesized continuation.
  const assign=[thumb,...ranked.filter(o=>o!==thumb).sort((a,b)=>b.z-a.z)]
  const low=side.toLowerCase()
  const map={}
  assign.forEach((o,i)=>{
    for(const k of o.present)
      map['Clown001'+side+'ArmDigit'+PAD(+o.grp+k-1)]
        =FINGERS[i]+'_'+PAD(k)+'_'+low
  })
  // ranked objects are fresh, so membership goes by the group string —
  // an unusable group still carrying joints (depths 2-3 without the
  // proximal) folds those to the hand, never to the head catch-all.
  for(const o of groups)if(!assign.some(a=>a.grp===o.grp))
    for(const k of o.present)
      map['Clown001'+side+'ArmDigit'+PAD(+o.grp+k-1)]='hand_'+low
  return {map,assign,d1:ranked.map(r=>+r.d1.toFixed(4)),z:ranked.map(r=>+r.z.toFixed(4)),
    groups:assign.map(o=>o.grp),partial:usable.length<GROUPS.length}
}
