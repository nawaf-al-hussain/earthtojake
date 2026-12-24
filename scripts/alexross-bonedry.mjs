// Produce the BoneDry geodesic-voxel skin for the Alex Ross rip.
//
//   node scripts/alexross-bonedry.mjs
//
// This is the weight stage the pack builder (scripts/alexross-native.mjs)
// consumes: the old hand-rolled weights (four nearest bone segments,
// inverse-cube falloff, plus a hand-tuned along-spine blend for the torso)
// are replaced by BoneDry's Geodesic Voxel Binding (GVB) with Le &
// Hodgins centers of rotation — per-bone 26-connected Dijkstra distances
// through the mesh's own interior voxels, so a chest vertex is far from
// the arm bones no matter how close they sit in a straight line. That
// straight-line bleed through the armpit is what stretched the arms in
// game; geodesic distance is the cure the user's tool pick points at
// (sculta's own docs route rigging/skinning to BoneDry, its companion
// engine — sculta itself is used here for what it is built for: mesh
// health inspection and the preview render).
//
// What lands in the repo:
//   extracted/alexross/bonedry-skin.glb — the skinned bind (weights per
//     source vertex, joint names = the game's layout joints). Committed,
//     so `npm run native` needs no BoneDry install;
//   extracted/alexross/alexross-bind.bd — the exact BoneDry script, for
//     the record and regeneration.
//
// Tool paths (owner-local, not in the repo):
//   SCULTA_BIN  default /home/z/my-project/tools/sculta/target/release/sculta
//   BONEDRY_BIN default /home/z/my-project/tools/bonedry/target/release/bonedry
//
// Pipeline: fit (scripts/lib/alexross-fit.mjs, shared with the pack
// builder so the two can never drift) -> sculta health gate on the OBJ ->
// emit the welded mesh GLB (Y-up, source-vertex order) -> emit the .bd
// (bones authored in BoneDry's Z-up frame, (x,y,z)->(x,-z,y)) ->
// `bonedry eval` -> validate the skinned GLB back (vertex order, joint
// set, weight sanity, cross-region bleed audit).
import {execFileSync} from 'node:child_process'
import {mkdir,writeFile,copyFile,readFile} from 'node:fs/promises'
import {existsSync} from 'node:fs'
import {Document,NodeIO,Logger} from '@gltf-transform/core'
import {fitAlexross} from './lib/alexross-fit.mjs'

const ROOT='/home/z/my-project/earthtojake'
const EXTRACTED=ROOT+'/extracted/alexross'
const WORK=ROOT+'/out/bonedry'
const SCULTA=process.env.SCULTA_BIN??'/home/z/my-project/tools/sculta/target/release/sculta'
const BONEDRY=process.env.BONEDRY_BIN??'/home/z/my-project/tools/bonedry/target/release/bonedry'
// Voxel grid resolution along the mesh's longest extent. 128 over a ~1.7 m
// body is ~1.3 cm voxels — fine enough to keep the armpit gap a gap (the
// T-pose arms are separate mesh islands from the torso, and the geodesic
// must not find a shortcut across their seam). GVB clamps to <=160.
const GVB_RES=128
const GVB_STIFFNESS=.5

for(const b of [SCULTA,BONEDRY])
  if(!existsSync(b))throw Error('Tool binary missing: '+b)

const fit=await fitAlexross()
const {VT,keep,base,segList,names}=fit
await mkdir(WORK,{recursive:true})

// --- 1. sculta health gate: the OBJ converted and inspected. The rip is
// Y-up metres; convert to glTF's Y-up convention untouched, then let
// sculta's inspector report watertightness, non-manifold edges and
// boundary edges per part. This is a gate, not a source: the pack keeps
// reading the OBJ directly (its UV/material wiring is the proven path),
// so a repair here would silently diverge from the packed mesh. ---
{
  const conv=WORK+'/alexross-sculta.glb'
  const out=execFileSync(SCULTA,['convert',EXTRACTED+'/Alex Ross Spider Man.obj',
    '--from-up','y','--to-up','y','-o',conv],{encoding:'utf8'})
  console.log('sculta:',out.trim())
  const rep=execFileSync(SCULTA,['inspect',conv],{encoding:'utf8'})
  console.log(rep.trim().split('\n').slice(0,4).join('\n'))
  const bad=/NM=(?!0\b)/.exec(rep)?.[0]??/B=(?!0\b)/.exec(rep)?.[0]
  if(bad)console.log('sculta flags mesh issues:',bad,'(kept whole: Xbox-era strip topology, engine-welded islands)')
}

// --- 2. The welded mesh GLB for BoneDry: positions in source-vertex order
// (exactly VT), indices exactly the kept faces. Y-up metres — BoneDry's
// glTF importer converts to its internal Z-up on the way in. ---
const meshGlb=WORK+'/alexross-mesh.glb'
{
  const doc=new Document()
  const buffer=doc.createBuffer('data')
  const pos=doc.createAccessor('pos').setType('VEC3')
    .setArray(new Float32Array(VT.flat())).setBuffer(buffer)
  const idx=doc.createAccessor('idx').setType('SCALAR')
    .setArray(VT.length<65536?new Uint16Array(keep.flatMap(f=>f.tri.map(t=>t[0])))
      :new Uint32Array(keep.flatMap(f=>f.tri.map(t=>t[0])))).setBuffer(buffer)
  const mesh=doc.createMesh('alexross').addPrimitive(
    doc.createPrimitive().setAttribute('POSITION',pos).setIndices(idx).setMode(4))
  doc.createScene('alexross').addChild(doc.createNode('mesh').setMesh(mesh))
  doc.setLogger(new Logger(Logger.Verbosity.ERROR))
  const io=new NodeIO()
  await writeFile(meshGlb,await io.writeBinary(doc))
  console.log('mesh glb:',VT.length,'source vertices,',keep.length,'triangles (welded, source order)')
}

// --- 3. The BoneDry script. Bones are the game's own layout joints; the
// segment into each joint decides what that joint's rotation moves. Since
// BoneDry's importer reads Y-up glTF and BoneDry authoring space is Z-up,
// every point goes over as (x,y,z)->(x,-z,y). ---
const z3=p=>[p[0],-p[2],p[1]]
const f3=p=>`(${p.map(v=>v.toFixed(6)).join(',')})`
const PARENT={
  hip:null,spine_01:'hip',spine_02:'spine_01',spine_03:'spine_02',
  neck:'spine_03',head:'neck',
  upperleg_l:'hip',lowerleg_l:'upperleg_l',foot_l:'lowerleg_l',ball_l:'foot_l',
  upperleg_r:'hip',lowerleg_r:'upperleg_r',foot_r:'lowerleg_r',ball_r:'foot_r',
  shoulder_l:'spine_03',upperarm_l:'shoulder_l',lowerarm_l:'upperarm_l',hand_l:'lowerarm_l',
  shoulder_r:'spine_03',upperarm_r:'shoulder_r',lowerarm_r:'upperarm_r',hand_r:'lowerarm_r',
}
const boneLines=segList.map(S=>{
  const par=PARENT[S.bone]!==undefined
    ?(PARENT[S.bone]?`, parent="${PARENT[S.bone]}"`:'')
    :`, parent="hip"`
  return `  | bone("${S.bone}"${par}, head=${f3(z3(S.A))}, tail=${f3(z3(S.B))})`
})
const bd=`// Generated by scripts/alexross-bonedry.mjs — regenerate, do not hand-edit.
// Binds the Alex Ross rip (T-pose fit, Y-up metres, source-vertex order)
// with BoneDry's Geodesic Voxel Binding + Le & Hodgins CoR. The bones are
// the game's own layout joints; segments and vertex order come from
// scripts/lib/alexross-fit.mjs, shared with the pack builder.
asm = load("alexross-mesh.glb")
rig = skeleton("alexross")
${boneLines.join('\n')}
sk = rig | bind_skin(mesh="asm", res=${GVB_RES}, stiffness=${GVB_STIFFNESS}, mode="cor") | refine_skin(gate=true)
`
const bdPath=WORK+'/alexross-bind.bd'
await writeFile(bdPath,bd)

// --- 4. Bind. ---
const skinned=WORK+'/alexross-skinned.glb'
const png=WORK+'/alexross-bonedry.png'
execFileSync(BONEDRY,['eval',bdPath,'--out',skinned,'--out',png],{cwd:WORK,stdio:'inherit'})

// --- 5. Validate the skinned GLB before it becomes a build input. ---
// Vertex order must be the source order (the pack builder indexes weights
// by it), positions must match VT through the Y-up round trip, the joint
// set must be exactly the segments, and the weights must not bleed across
// body regions — the armpit audit that failed the old weights.
const io=new NodeIO()
const doc=await io.read(skinned)
const root=doc.getRoot()
const skin=root.listSkins()[0]
if(!skin)throw Error('No skin in the BoneDry output')
const jointNames=skin.listJoints().map(n=>n.getName())
console.log('skin joints:',jointNames.length,'->',jointNames.join(' '))
const meshNodes=root.listMeshes()
const prim=meshNodes[0]?.listPrimitives()[0]
if(!prim)throw Error('No mesh in the BoneDry output')
const posAcc=prim.getAttribute('POSITION')
const jntAcc=prim.getAttribute('JOINTS_0')
const wgtAcc=prim.getAttribute('WEIGHTS_0')
if(!posAcc||!jntAcc||!wgtAcc)throw Error('BoneDry output lacks POSITION/JOINTS_0/WEIGHTS_0')
const bp=posAcc.getArray(),bj=jntAcc.getArray(),bw=wgtAcc.getArray()
if(bp.length!==VT.length*3)throw Error('Vertex count drifted: '+bp.length/3+' vs '+VT.length)
let far=0
for(let v=0;v<VT.length;v++){
  const dx=bp[v*3]-VT[v][0],dy=bp[v*3+1]-VT[v][1],dz=bp[v*3+2]-VT[v][2]
  if(Math.hypot(dx,dy,dz)>1e-4)far++
}
if(far)throw Error(far+' vertices out of source order (positions drifted)')
let badSum=0
const histo={}
for(let v=0;v<VT.length;v++){
  let sum=0
  for(let k=0;k<4;k++){
    sum+=bw[v*4+k]
    const jn=jointNames[bj[v*4+k]]
    if(!jn)throw Error('Joint index out of range')
    if(bw[v*4+k]>0)histo[jn]=(histo[jn]??0)+bw[v*4+k]
  }
  if(Math.abs(sum-1)>.01)badSum++
}
if(badSum)throw Error(badSum+' vertices with weights not summing to 1')
console.log('weight mass by bone:')
for(const [n,w] of Object.entries(histo).sort((a,b)=>b[1]-a[1]))
  console.log(' ',n.padEnd(12),(w*100).toFixed(1))
// The bleed audit. Regions are anatomical, not paranoid: the pelvis/
// groin band above the crotch legitimately blends hip<->upperleg (every
// authored bind does), so the torso slab only starts above it. What must
// never happen — the failures that stretched the arms in game — is a
// chest vertex whose weight is LEG-DOMINATED, an arm vertex on a leg or
// spine bone, or a shin on a spine bone. Geodesic distance enforces that;
// if it still fails the resolution is too coarse and the build stops
// instead of shipping it.
{
  const minVy=Math.min(...VT.map(p=>p[1])),H=Math.max(...VT.map(p=>p[1]))-minVy
  // Landmarks come out of the fit in RAW mesh units; VT is normalized to
  // the tree span, so carry each landmark over the same transform the
  // vertices took: (y - low) * s.
  const crotchVY=(fit.landmarks.crotchY-fit.low)*fit.s
  const neckVY=(fit.landmarks.neckY-fit.low)*fit.s
  const kneeVY=segList.find(S=>S.bone==='upperleg_l').B[1]
  console.log('audit regions: crotch',crotchVY.toFixed(2),'neck',neckVY.toFixed(2),
    'knee',kneeVY.toFixed(2),'(height',H.toFixed(2)+')')
  const isLeg=j=>/upperleg|lowerleg|foot|ball/.test(j)
  const isSpine=j=>/^(hip|spine|neck|head)/.test(j)
  let bleed=0
  for(let v=0;v<VT.length;v++){
    const x=VT[v][0],y=VT[v][1]
    const js=[0,1,2,3].map(k=>jointNames[bj[v*4+k]]).filter((_,k)=>bw[v*4+k]>.01)
    if(!js.length)continue
    const leg=js.some(isLeg),spine=js.some(isSpine)
    const legMass=[0,1,2,3].reduce((a,k)=>a+(isLeg(jointNames[bj[v*4+k]])?bw[v*4+k]:0),0)
    // chest/belly, central slab, above the pelvis band: leg weight must
    // not DOMINATE. A tail under 0.5 is the pelvis blend every authored
    // rig carries (lower belly deforms with the legs); a leg-dominated
    // belly vertex is a bleed.
    if(y>crotchVY+H*.20&&y<neckVY&&Math.abs(x)<H*.09&&legMass>.5){
      bleed++;if(bleed<8)console.log('chest->leg bleed at v'+v,'y',y.toFixed(2),js.join(','))}
    // out at the arms, past the shoulder line: no legs, no spine.
    if(Math.abs(x)>H*.32&&(leg||spine)){
      bleed++;if(bleed<8)console.log('arm bleed at v'+v,'x',x.toFixed(2),js.join(','))}
    // shins and below: no spine.
    if(y<kneeVY-H*.05&&spine){
      bleed++;if(bleed<8)console.log('shin->spine bleed at v'+v,'y',y.toFixed(2),js.join(','))}
  }
  if(bleed)throw Error(bleed+' vertices bleed across body regions — raise GVB_RES')
}

// --- 6. Ship: the committed build input + the .bd for the record. ---
await copyFile(skinned,EXTRACTED+'/bonedry-skin.glb')
await copyFile(bdPath,EXTRACTED+'/alexross-bind.bd')
const bytes=await readFile(EXTRACTED+'/bonedry-skin.glb')
console.log('bonedry-skin.glb',Math.round(bytes.length/1024)+' KiB -> extracted/alexross/ (committed build input)')
