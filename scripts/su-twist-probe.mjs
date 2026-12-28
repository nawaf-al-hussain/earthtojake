// The twist + weights probe for the SU rips (§12's remaining stiffness
// candidates, measured before any builder change):
//
//   1. Which source joints carry "twist" in their name, and what skin
//      weight rides each — the fold (su-native.mjs's MAP) currently glues
//      every twist vertex onto the limb bone, and the layout's own
//      twist joints (rig-layout.js) ship weightless.
//   2. How many vertices carry MORE than four influences, and how much
//      weight the top-4 cap drops — the JOINTS_1 question (three.js
//      0.180's GLTFLoader reads JOINTS_0 only, so the cap is the
//      renderer's constraint, not the builder's whim).
//
//   node scripts/su-twist-probe.mjs            # the whole drop
//   node scripts/su-twist-probe.mjs <id> ...   # specific ids (slugs)
//
import {readdirSync,readFileSync,existsSync} from 'node:fs'

const SRC=process.env.SU_SOURCE??'/home/z/my-project/upload/newchars/rips/all'
const wanted=process.argv.slice(2)

const dirs=[]
for(const ent of readdirSync(SRC,{withFileTypes:true}))
  if(ent.isDirectory()&&ent.name!=='textures')dirs.push(ent.name)

// Light skin reader: joint names + per-vertex (joint,weight) pairs.
// Source ids resolve through their accessor to the float/Name array —
// the same chain su-native.mjs's parseDae walks.
function skinOf(dae){
  const skin=dae.slice(dae.indexOf('<skin'),dae.indexOf('</skin>'))
  const sources={}
  for(const m of dae.matchAll(/<source[^>]*id="([^"]+)"[^>]*>([\s\S]*?)<\/source>/g)){
    const acc=m[2].match(/<accessor[^>]*?source="([^"]+)"/)
    if(!acc)continue
    const arrId=acc[1].replace(/^#/,'')
    const f=dae.match(new RegExp('<float_array[^>]*id="'+arrId+'"[^>]*>([^<]+)'))
    const n=dae.match(new RegExp('<Name_array[^>]*id="'+arrId+'"[^>]*>([^<]+)'))
    if(f)sources['#'+m[1]]=f[1].trim().split(/\s+/).map(Number)
    else if(n)sources['#'+m[1]]=n[1].trim().split(/\s+/)
  }
  const jnSrc=skin.match(/<input semantic="JOINT" source="([^"]+)"/)[1]
  const jn=sources[jnSrc].map(n=>String(n).trim())
  const vw=skin.slice(skin.indexOf('<vertex_weights'),skin.indexOf('</vertex_weights>'))
  const vcount=vw.match(/<vcount>([^<]+)<\/vcount>/)[1].trim().split(/\s+/).map(Number)
  const vIdx=vw.match(/<v>([^<]+)<\/v>/)[1].trim().split(/\s+/).map(Number)
  const wOff=+vw.match(/semantic="JOINT" source="[^"]+" offset="(\d+)"/)[1]
  const wtOff=+vw.match(/semantic="WEIGHT" source="[^"]+" offset="(\d+)"/)[1]
  const wStride=wtOff+1
  const wSrc=vw.match(/semantic="WEIGHT" source="([^"]+)"/)[1]
  const wArr=sources[wSrc]
  return {jn,vcount,vIdx,wOff,wtOff,wStride,wArr}
}

const agg={
  rips:0,skipped:0,verts:0,
  twistVerts:0,twistDominant:0,twistWeight:0,          // across all twist bones
  armTwistVerts:0,armTwistDominant:0,                  // Arm1_twist/Arm2_twist only
  reduced:0,                                           // rips whose Arm1 is missing (twist IS the joint)
  over4Verts:0,over4Heavy:0,lostWeight:0,lostWorst:0,  // >4 influences + top-4 loss
  inflMax:0,
  perTwist:{}                                          // bone name -> {verts,weight,dominant}
}
const overHist=new Array(12).fill(0)                   // histogram of influence counts
const reducedNames=[]

for(const name of dirs){
  const id=name.toLowerCase().replace(/&/g,'and').replace(/[^a-z0-9]+/g,'-')
    .replace(/^-+|-+$/g,'')
  if(wanted.length&&!wanted.includes(id))continue
  const dir=SRC+'/'+name
  const daes=readdirSync(dir).filter(f=>f.endsWith('.dae'))
  if(daes.length!==1){agg.skipped++;continue}
  const dae=readFileSync(dir+'/'+daes[0],'utf8')
  if(!dae.includes('<skin')){agg.skipped++;continue}
  agg.rips++
  let S
  try{S=skinOf(dae)}catch{agg.skipped++;agg.rips--;continue}
  const {jn,vcount,vIdx,wOff,wtOff,wStride,wArr}=S
  if(!jn.some(n=>/Arm1\b|Arm1_/.test(n))&&!jn.some(n=>/Arm1_twist/.test(n))){}
  if(!jn.some(n=>/Clown001[LR]Arm1$/.test(n))){agg.reduced++;reducedNames.push(id)}
  let cursor=0
  for(let v=0;v<vcount.length;v++){
    const n=vcount[v];agg.verts++
    if(n>agg.inflMax)agg.inflMax=n
    if(n<overHist.length)overHist[n]++
    const acc={}
    for(let k=0;k<n;k++){
      const j=vIdx[cursor+k*wStride+wOff], w=wArr[vIdx[cursor+k*wStride+wtOff]]
      const nm=jn[j]??('idx'+j)
      acc[nm]=(acc[nm]??0)+w
    }
    cursor+=n*wStride
    const ent=Object.entries(acc).sort((a,b)=>b[1]-a[1])
    const total=ent.reduce((a,[,w])=>a+w,0)
    if(n>4){
      agg.over4Verts++
      const lost=total-ent.slice(0,4).reduce((a,[,w])=>a+w,0)
      if(lost>.01)agg.over4Heavy++
      agg.lostWeight+=lost
      if(lost>agg.lostWorst)agg.lostWorst=lost
    }
    const twists=ent.filter(([nm])=>/twist/i.test(nm))
    if(twists.length){
      agg.twistVerts++
      const tw=twists.reduce((a,[,w])=>a+w,0)
      agg.twistWeight+=tw
      if(twists.some(([nm])=>ent[0][0]===nm))agg.twistDominant++
      if(twists.some(([nm])=>/Arm[12]_twist/.test(nm))){
        agg.armTwistVerts++
        if(twists.some(([nm])=>ent[0][0]===nm&&/Arm[12]_twist/.test(nm)))agg.armTwistDominant++
      }
      for(const [nm,w] of twists){
        const t=agg.perTwist[nm]??(agg.perTwist[nm]={verts:0,weight:0,dominant:0,rips:new Set()})
        t.verts++;t.weight+=w
        if(ent[0][0]===nm)t.dominant++
        t.rips.add(id)
      }
    }
  }
}

console.log('rips read',agg.rips,'| skipped',agg.skipped,'| vertices',agg.verts)
console.log('--- twist bones in the drop ---')
const rows=Object.entries(agg.perTwist).sort((a,b)=>b[1].verts-a[1].verts)
for(const [nm,t] of rows)console.log(' ',nm,'verts',t.verts,'weight',t.weight.toFixed(1),
  'dominant',t.dominant,'rips',t.rips.size)
console.log('vertices touching any twist bone:',agg.twistVerts,
  '| twist-dominant:',agg.twistDominant,
  '| total twist weight:',agg.twistWeight.toFixed(1))
console.log('vertices touching Arm1/Arm2_twist:',agg.armTwistVerts,
  '| arm-twist-dominant:',agg.armTwistDominant)
console.log('reduced rigs (no Clown001?Arm1 — the twist IS the shoulder joint):',
  agg.reduced, reducedNames.join(','))
console.log('--- influence counts (per vertex) ---')
overHist.forEach((c,n)=>{if(c)console.log(' ',n,'influences:',c,'vertices')})
console.log('vertices with >4 influences:',agg.over4Verts,
  '| losing >0.01 weight under the top-4 cap:',agg.over4Heavy,
  '| total lost weight:',agg.lostWeight.toFixed(3),
  '| worst single-vertex loss:',agg.lostWorst.toFixed(4))
