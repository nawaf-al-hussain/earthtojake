// Produce the BoneDry geodesic-voxel skin for the Miles Morales rip.
//
//   node scripts/miles-bonedry.mjs
//
// The weight stage scripts/miles-native.mjs consumes — the same route as
// scripts/alexross-bonedry.mjs (see its header for why geodesic distance
// cures the straight-line armpit bleed): BoneDry's Geodesic Voxel Binding
// with Le & Hodgins centers of rotation, over the game's own fitted
// layout joints. The fit lives in scripts/lib/miles-fit.mjs, shared with
// the pack builder, so bind and pack cannot drift.
//
// Miles-specific: the floating web-cape is cut from the PACKED mesh by
// miles-native.mjs's cutCape, so the bind mesh here keeps only the faces
// that survive the cut — cape verts would sit in air, and their voxels
// would pollute the geodesic field. The bind GLB therefore carries a
// COMPACT vertex list (kept faces only, in source order) plus a
// compact->source map JSON; the pack builder splices weights back onto
// source vertices through it.
//
// What lands in the repo:
//   extracted/miles/<rip>/bonedry-skin.glb  — the skinned bind (committed)
//   extracted/miles/<rip>/bonedry-skin.json — the compact->source map
//   extracted/miles/<rip>/miles-bind.bd     — the exact BoneDry script
//
// Tool paths (owner-local, not in the repo):
//   SCULTA_BIN  default /home/z/my-project/tools/sculta/target/release/sculta
//   BONEDRY_BIN default /home/z/my-project/tools/bonedry/target/release/bonedry
import {execFileSync} from 'node:child_process'
import {mkdir,writeFile,copyFile,readFile} from 'node:fs/promises'
import {existsSync} from 'node:fs'
import {Document,NodeIO,Logger} from '@gltf-transform/core'
import {fitMiles} from './lib/miles-fit.mjs'

const ROOT='/home/z/my-project/earthtojake'
const EXTRACTED=ROOT+'/extracted/miles/M-FF_iOS_HERO_Miles_Morales_Spider-Man_Ultimate'
const WORK=ROOT+'/out/bonedry'
const SCULTA=process.env.SCULTA_BIN??'/home/z/my-project/tools/sculta/target/release/sculta'
const BONEDRY=process.env.BONEDRY_BIN??'/home/z/my-project/tools/bonedry/target/release/bonedry'
// ~1.3 cm voxels over the ~1.7 m body (GVB clamps to <=160).
const GVB_RES=128
const GVB_STIFFNESS=.5

for(const b of [SCULTA,BONEDRY])
  if(!existsSync(b))throw Error('Tool binary missing: '+b)

const fit=await fitMiles()
const {VT,keep,cutCape,segList}=fit
const kept=keep.filter(cutCape)
console.log('cape cut:',keep.length-kept.length,'faces of',keep.length)
if(!kept.length)throw Error('The cape cut removed every face')
await mkdir(WORK,{recursive:true})

// --- 1. sculta health gate (the OBJ converted and inspected — a gate,
// not a source; the pack keeps reading the OBJ directly). ---
{
  const conv=WORK+'/miles-sculta.glb'
  const out=execFileSync(SCULTA,['convert',EXTRACTED+'/M-FF_iOS_HERO_Miles_Morales_Spider-Man_Ultimate.obj',
    '--from-up','y','--to-up','y','-o',conv],{encoding:'utf8'})
  console.log('sculta:',out.trim())
  const rep=execFileSync(SCULTA,['inspect',conv],{encoding:'utf8'})
  console.log(rep.trim().split('\n').slice(0,4).join('\n'))
}

// --- 2. The bind mesh GLB: compact vertex list (only the kept faces'
// vertices, in source order) + kept indices; the compact->source map
// rides alongside as JSON. Y-up metres — BoneDry's importer converts to
// its internal Z-up on the way in. ---
const compact=Array.from(new Set(kept.flatMap(f=>f.tri.map(t=>t[0])))).sort((a,b)=>a-b)
const compactOf=new Map(compact.map((v,i)=>[v,i]))
const CP=compact.map(v=>VT[v])
console.log('bind mesh:',CP.length,'of',VT.length,'source vertices (cape verts dropped),',kept.length,'triangles')
const meshGlb=WORK+'/miles-mesh.glb'
{
  const doc=new Document()
  const buffer=doc.createBuffer('data')
  const pos=doc.createAccessor('pos').setType('VEC3')
    .setArray(new Float32Array(CP.flat())).setBuffer(buffer)
  const idx=doc.createAccessor('idx').setType('SCALAR')
    .setArray(CP.length<65536?new Uint16Array(kept.flatMap(f=>f.tri.map(t=>compactOf.get(t[0]))))
      :new Uint32Array(kept.flatMap(f=>f.tri.map(t=>compactOf.get(t[0]))))).setBuffer(buffer)
  const mesh=doc.createMesh('miles').addPrimitive(
    doc.createPrimitive().setAttribute('POSITION',pos).setIndices(idx).setMode(4))
  doc.createScene('miles').addChild(doc.createNode('mesh').setMesh(mesh))
  doc.setLogger(new Logger(Logger.Verbosity.ERROR))
  await writeFile(meshGlb,await new NodeIO().writeBinary(doc))
}

// --- 3. The BoneDry script — bones authored in BoneDry's Z-up frame,
// (x,y,z)->(x,-z,y). ---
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
const bd=`// Generated by scripts/miles-bonedry.mjs — regenerate, do not hand-edit.
// Binds the Miles Morales rip (T-pose fit, Y-up metres, kept-face compact
// vertex order) with BoneDry's Geodesic Voxel Binding + Le & Hodgins CoR.
// The bones are the game's own layout joints; segments and vertex order
// come from scripts/lib/miles-fit.mjs, shared with the pack builder.
asm = load("miles-mesh.glb")
rig = skeleton("miles")
${boneLines.join('\n')}
sk = rig | bind_skin(mesh="asm", res=${GVB_RES}, stiffness=${GVB_STIFFNESS}, mode="cor") | refine_skin(gate=true)
`
const bdPath=WORK+'/miles-bind.bd'
await writeFile(bdPath,bd)

// --- 4. Bind. ---
const skinned=WORK+'/miles-skinned.glb'
const png=WORK+'/miles-bonedry.png'
execFileSync(BONEDRY,['eval',bdPath,'--out',skinned,'--out',png],{cwd:WORK,stdio:'inherit'})

// --- 5. Validate the skinned GLB, then ship. ---
const io=new NodeIO()
const doc=await io.read(skinned)
const root=doc.getRoot()
const skin=root.listSkins()[0]
if(!skin)throw Error('No skin in the BoneDry output')
const jointNames=skin.listJoints().map(n=>n.getName())
console.log('skin joints:',jointNames.length,'->',jointNames.join(' '))
const prim=root.listMeshes()[0]?.listPrimitives()[0]
if(!prim)throw Error('No mesh in the BoneDry output')
const bp=prim.getAttribute('POSITION').getArray()
const bj=prim.getAttribute('JOINTS_0').getArray()
const bw=prim.getAttribute('WEIGHTS_0').getArray()
if(bp.length!==CP.length*3)throw Error('Vertex count drifted: '+bp.length/3+' vs '+CP.length)
let far=0
for(let i=0;i<CP.length;i++){
  const dx=bp[i*3]-CP[i][0],dy=bp[i*3+1]-CP[i][1],dz=bp[i*3+2]-CP[i][2]
  if(Math.hypot(dx,dy,dz)>1e-4)far++
}
if(far)throw Error(far+' vertices out of compact order (positions drifted)')
let badSum=0
const histo={}
for(let i=0;i<CP.length;i++){
  let sum=0
  for(let k=0;k<4;k++){
    sum+=bw[i*4+k]
    const jn=jointNames[bj[i*4+k]]
    if(!jn)throw Error('Joint index out of range')
    if(bw[i*4+k]>0)histo[jn]=(histo[jn]??0)+bw[i*4+k]
  }
  if(Math.abs(sum-1)>.01)badSum++
}
if(badSum)throw Error(badSum+' vertices with weights not summing to 1')
console.log('weight mass by bone:')
for(const [n,w] of Object.entries(histo).sort((a,b)=>b[1]-a[1]))
  console.log(' ',n.padEnd(12),(w*100).toFixed(1))
// The bleed audit — anatomical regions as in alexross: the pelvis band
// legitimately blends hip<->upperleg; what must never happen is a chest
// vertex whose weight is LEG-DOMINATED, an arm vertex on a leg or spine
// bone, or a shin on a spine bone.
{
  const H=Math.max(...VT.map(p=>p[1]))-Math.min(...VT.map(p=>p[1]))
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
  for(let i=0;i<CP.length;i++){
    const x=CP[i][0],y=CP[i][1]
    const js=[0,1,2,3].map(k=>jointNames[bj[i*4+k]]).filter((_,k)=>bw[i*4+k]>.01)
    if(!js.length)continue
    const leg=js.some(isLeg),spine=js.some(isSpine)
    const legMass=[0,1,2,3].reduce((a,k)=>a+(isLeg(jointNames[bj[i*4+k]])?bw[i*4+k]:0),0)
    // chest/belly, central slab, above the pelvis band: leg weight must
    // not DOMINATE (a tail under 0.5 is the pelvis blend every authored
    // rig carries); a leg-dominated belly vertex is a bleed.
    if(y>crotchVY+H*.20&&y<neckVY&&Math.abs(x)<H*.09&&legMass>.5){
      bleed++;if(bleed<8)console.log('chest->leg bleed at compact',i,'y',y.toFixed(2),js.join(','))}
    if(Math.abs(x)>H*.32&&(leg||spine)){
      bleed++;if(bleed<8)console.log('arm bleed at compact',i,'x',x.toFixed(2),js.join(','))}
    if(y<kneeVY-H*.05&&spine){
      bleed++;if(bleed<8)console.log('shin->spine bleed at compact',i,'y',y.toFixed(2),js.join(','))}
  }
  if(bleed)throw Error(bleed+' vertices bleed across body regions — raise GVB_RES')
}

// --- 6. Ship: the committed build input + map + the .bd for the record. ---
await copyFile(skinned,EXTRACTED+'/bonedry-skin.glb')
await writeFile(EXTRACTED+'/bonedry-skin.json',JSON.stringify({compact}))
await copyFile(bdPath,EXTRACTED+'/miles-bind.bd')
const bytes=await readFile(EXTRACTED+'/bonedry-skin.glb')
console.log('bonedry-skin.glb',Math.round(bytes.length/1024)+' KiB + map JSON -> extracted/miles/ (committed build inputs)')
