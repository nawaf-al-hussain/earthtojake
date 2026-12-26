// §5 attempt-8 consequence — constrained weight surgery
// (task/weight-surgery). The §5 knee forensics proved the mesh tearing is
// owned by geodesic bleed across near-touching regions, not by the
// translation-only repose: the worst ~0.7 mm degenerate crotch edges carry
// BOTH legs' weights on one vertex (e.g. lowerleg_l 37% + lowerleg_r 30%
// + upperleg_r 21% + upperleg_l 11%), and the rigid counterfactual does
// not eliminate the tearing because bilateral weights ride along under
// any frame convention. This module re-owns exactly that bleed, by
// signature, before the knee re-grade and the pack write:
//
//   RULE 1 — crotch de-bilateral. A source vertex whose weights carry
//     >= SURGERY_BILAT (default 0.08, 0 disables) on BOTH leg chains is a
//     geodesic-bleed vertex: the surface point sits on ONE thigh, and the
//     opposite chain rode in across the near-touch. Ownership goes to the
//     vertex's own side by x sign (the same convention the knee re-grade
//     uses: x >= 0 is left). Measured on miles: 679 of 2010 source
//     vertices are bilateral, and every near-coincident pair (< 4 mm, the
//     unwelded duplicates behind the 0.7 mm degenerate edges) agrees under
//     x-sign ownership — 293/293 — so the pair follows one chain together
//     and the edge holds. The opposite chain's entries are dropped and the
//     vertex renormalized on what remains (own leg chain + hip/spine).
//
//   RULE 2 — waist re-own. A torso-dominant vertex (dominant bone
//     spine/chest/neck/head) carrying leg-chain mass <= SURGERY_LEGSPILL
//     (default 0.35, 0 disables) is the waist mix the §5 record names
//     (spine_01+hip+both-legs): alexross's worst swing edge is exactly a
//     waist pair whose leg spill FLIPS side across the centreline
//     (spine_01 40% + upperleg_l 14% vs its twin spine_01 36% +
//     upperleg_r 22%), so the 1.7 mm edge tears to ~10 cm in pose. The
//     leg mass is dropped (both sides) and the vertex re-owns its dominant
//     torso chain. The 0.35 floor keeps genuine thigh-root blends
//     (leg-dominant or heavy-leg hip vertices) untouched. Measured on
//     alexross: 51 waist vertices; miles: 0.
//
//   RULE 3 — cross-chain (arm<->leg) spill: SURVEYED, NO TARGETS. The §5
//     counterfactual's 8.6 cm arms-only carry displacement is a property
//     of the counterfactual's own construction, not of the packs: at a 5%
//     threshold, zero BoneDry vertices carry arm mass on a leg-dominant
//     vertex or leg mass on an arm-dominant vertex (miles and alexross
//     both). Not implemented — recorded here so the survey survives.
//
// Deterministic, offline, no dependencies: operates on the top-4 lists
// readBoneDrySkin returned, sums renormalized to exactly 1 (the builders'
// rebind assertion requires |sum-1| <= 0.01), lists re-sorted descending,
// and only ever SHRINKS (the GLB carries at most 4 influences).
//
//   const stats = surgeryCrotchWaist(srcW, V, order, gates?)  // mutates srcW
//
//   V      the fit's per-source-vertex positions (side ownership needs
//          only the x sign, any sign-consistent fit array)
//   order  the rig-layout joint names, in pack order
//   gates  optional {bilat, legspill} defaults per builder; the
//          SURGERY_BILAT / SURGERY_LEGSPILL env vars override them (set
//          the env to re-test a disabled rule without a code edit)
//   stats  {bilat: n, waist: n, bilatExamples: [...], waistExamples: [...]}
//
// MEASURED VERDICTS (task/weight-surgery, 2026-12-26, forensics recipe on
// the 2026-12-26 mainline, `node scripts/knee-forensics.mjs <id>`):
//
//   RULE 2 (waist re-own, alexross): CONFIRMED — worst swing edge x5.78
//     -> x4.00, the waist tear class leaves the top of the ranking (the
//     residual x4.00 is a pre-existing same-bone arm edge, not waist);
//     other-cross x1.80 -> x2.14, knee x0.99 -> x0.98, ground control
//     unchanged x5.61. 51 vertices re-owned.
//
//   RULE 1 (crotch de-bilateral, miles): REFUTED — lands DISABLED. Own-
//     side ownership maximizes the cross-panel disagreement at the 0.7 mm
//     contact slivers: worst swing edge x26.64 -> x100.51 (0.7 mm ->
//     66.9 cm on lowerleg_l 77% vs lowerleg_r 61%), ALL 94 other-cross
//     edges tear > 1.15 at mean x13.0 where the bilateral field held them
//     at mean x1.146 (248 edges), and the ground control breaks its
//     committed-audit provenance (x7.26 -> x28.68). The §5 record's
//     "bilateral weights own the tearing" was half right: the bilateral
//     field tears where it DISAGREES (the even-split/inversion islands),
//     but it is also the only thing keeping the two thigh panels coherent
//     across the contact. No partial ownership change can win: wherever
//     the field steps, the step tears by the pose's leg divergence
//     (~67 cm at the crotch in the swing), and a smooth full re-derivation
//     of the falloff is the lost BoneDry generator's job. Miles's residual
//     tear is therefore contact-seam-MESH-owned (the 0.7 mm cross-panel
//     slivers themselves) plus the bind's incoherent falloff — the weight
//     layer is exhausted; the follow-up lane is mesh-level (separate the
//     cross-panel slivers in the builders' kept-faces step) or a full
//     coherent-field rebind.
const isLeg=n=>/^(upperleg|lowerleg|foot|ball|toe)/.test(n)
const isTorso=n=>/^(spine|chest|neck|head)/.test(n)
const legSide=n=>n.endsWith('_l')?'l':(n.endsWith('_r')?'r':null)

const num=(name,dflt)=>{
  const v=Number(process.env[name]??dflt)
  if(!(v>=0&&v<=1))throw Error('Implausible '+name+' '+v)
  return v
}

const finish=ws=>{
  const out=ws.filter(([,w])=>w>0.0005)
  const sum=out.reduce((a,[,w])=>a+w,0)
  if(!(sum>0))return null
  return out.map(([i,w])=>[i,w/sum]).sort((a,b)=>b[1]-a[1])
}

const wstr=(ws,order)=>ws.map(([i,w])=>order[i]+' '+(w*100).toFixed(0)+'%').join(', ')

export function surgeryCrotchWaist(srcW,V,order,gates={}){
  const BILAT=num('SURGERY_BILAT',gates.bilat??0.08)
  const LEGSPILL=num('SURGERY_LEGSPILL',gates.legspill??0.35)
  const stats={bilat:0,waist:0,bilatExamples:[],waistExamples:[]}
  for(let v=0;v<srcW.length;v++){
    const ws=srcW[v]
    if(!ws?.length)continue
    // leg-chain totals per side, and the dominant bone's chain
    let L=0,R=0,leg=0,dom='',dw=-1
    for(const [i,w] of ws){
      const b=order[i]
      if(isLeg(b)){leg+=w;const s=legSide(b);if(s==='l')L+=w;else if(s==='r')R+=w}
      if(w>dw){dw=w;dom=b}
    }
    let out=ws
    // RULE 1 — the crotch signature: BOTH legs' chains on one vertex.
    if(BILAT>0&&L>=BILAT&&R>=BILAT){
      const own=V[v][0]>=0?'l':'r'
      // drop opposite-side leg entries; keep everything else as-is
      const kept=ws.filter(([i])=>{
        const b=order[i],s=legSide(b)
        return !(s&&s!==own)
      })
      const fin=finish(kept)
      if(fin&&fin.length<ws.length){
        if(stats.bilatExamples.length<3)
          stats.bilatExamples.push({v,before:wstr(ws,order),after:wstr(fin,order),own})
        out=fin
        stats.bilat++
      }
    }
    // RULE 2 — the waist signature: torso-dominant vertex with leg spill.
    if(LEGSPILL>0){
      let leg2=0,dom2='',dw2=-1
      for(const [i,w] of out){
        const b=order[i]
        if(isLeg(b))leg2+=w
        if(w>dw2){dw2=w;dom2=b}
      }
      if(isTorso(dom2)&&leg2>0.001&&leg2<=LEGSPILL){
        const kept=out.filter(([i])=>!isLeg(order[i]))
        const fin=finish(kept)
        if(fin){
          if(stats.waistExamples.length<3)
            stats.waistExamples.push({v,before:wstr(out,order),after:wstr(fin,order)})
          out=fin
          stats.waist++
        }
      }
    }
    srcW[v]=out
  }
  return stats
}
