// Build the Alex Ross pack on the game's own rig.
//
//   node scripts/alexross-native.mjs
//
// Source: extracted/alexross/Alex Ross Spider Man.obj — the Spider-Man
// (Alex Ross) playable suit from Spider-Man: The Movie (Xbox, 2002), a
// STATIC OBJ mesh with no skeleton at all (OBJ stores no bones), two
// materials ('head' 512², 'legs' 512²) whose textures are island atlases,
// not body parts: 'head' paints head, torso and upper arms; 'legs' paints
// legs AND the two forearm/hand islands (the mesh's four connected
// components — torso+head, legs, forearm_l, forearm_r — are engine-welded
// skin islands, kept whole). The recipe (docs/NATIVE-MODELS.md §4b):
//   - nothing is dropped: this suit has no cape, no prop — every face is
//     body geometry (the >0.12 m faces are suit panels on thighs, chest,
//     head; the long thin ones are strip triangles normal to low-poly
//     game meshes). Dropping anything would punch holes;
//   - one atlas, two cells: head [0,.5]u, legs [.5,1]u, UVs remapped by
//     material;
//   - the layout skeleton is FIT to the mesh's own landmarks and the
//     skin comes from BoneDry's Geodesic Voxel Binding — per-bone
//     26-connected Dijkstra distances through the mesh's own interior
//     voxels, with Le & Hodgins centers of rotation. The straight-line
//     bleed through the armpit that stretched the arms under the old
//     four-nearest-segment weights cannot happen along a geodesic: a
//     chest vertex is far from the arm bones around the gap, however
//     close the bones sit in a straight line. The fit, the segments and
//     the vertex order live in scripts/lib/alexross-fit.mjs, shared with
//     scripts/alexross-bonedry.mjs (which regenerates the committed
//     extracted/alexross/bonedry-skin.glb; `npm run native` needs no
//     BoneDry install);
//   - the bind carries the relaxed A-pose droop the Biped-sourced packs
//     bake from their source rests, and the T-posed mesh is reposed onto
//     it by a bind-to-bind blend weighted by these same weights (§4b.4);
//   - no clips, marker node, meshopt, out/people/alexross.bin.
import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {Document,NodeIO,Logger} from '@gltf-transform/core'
import {ALL_EXTENSIONS} from '@gltf-transform/extensions'
import {prune,dedup,unpartition,meshopt} from '@gltf-transform/functions'
import {MeshoptEncoder,MeshoptDecoder} from 'meshoptimizer'
import sharp from 'sharp'
import * as T from 'three'
import {fitAlexross,remap} from './lib/alexross-fit.mjs'
import {readBoneDrySkin} from './lib/bonedry-skin.mjs'
import {surgeryCrotchWaist} from './lib/weight-surgery.mjs'

const BASE='/home/z/my-project/earthtojake/extracted/alexross'
const HEAD=BASE+'/head.png'
const LEGS=BASE+'/legs.png'
const BD_GLB=BASE+'/bonedry-skin.glb'

// --- Fit: OBJ, landmarks, piecewise skeleton, T-pose bind, segments. ---
const fit=await fitAlexross()
const {VT,UV,keep,base,oldLocal,oldWorld,tree,names}=fit
const order=names.slice()

// --- Atlas: head [0,.5]u, legs [.5,1]u, one texture. ---
const atlas=await sharp({create:{width:1024,height:512,channels:3,background:'#000'}})
  .composite([
    {input:await sharp(HEAD).png().toBuffer(),left:0,top:0},
    {input:await sharp(LEGS).png().toBuffer(),left:512,top:0}])
  .jpeg({quality:92,mozjpeg:true,chromaSubsampling:'4:4:4'}).toBuffer()

// --- Skin: the BoneDry geodesic-voxel bind. ---
// Read the committed bind back and splice it onto the layout joints: the
// bind was authored against exactly this fit (scripts/lib/alexross-fit.mjs
// is the one source of truth both sides import), but the reader still
// proves it — vertex count, per-vertex positions, joint vocabulary —
// instead of trusting a binary blob.
const srcW=await readBoneDrySkin(BD_GLB,VT,order)

// --- §5 attempt-8 consequence: the constrained weight surgery
// (scripts/lib/weight-surgery.mjs), right after the BoneDry splice.
// Rule 2 is the rule that fires here: alexross's worst swing edge is the
// WAIST mix — spine_01-dominant vertices whose leg spill flips side
// across the centreline (spine_01 40% + hip 23% + spine_02 23% +
// upperleg_l 14% vs its twin carrying upperleg_r 22%), so the 1.7 mm
// edge tears to ~10 cm in pose; 51 waist vertices re-own their dominant
// torso chain. Rule 1 measures 0 on alexross (its crotch was bound
// cleanly — the bilateral belt is miles's). SURGERY_BILAT /
// SURGERY_LEGSPILL gate the rules, 0 disables. ---
const surgeryStats=surgeryCrotchWaist(srcW,VT,order)
for(const e of surgeryStats.bilatExamples)
  console.log('surgery de-bilateral v'+e.v+' (own '+e.own+'): '+e.before+'  ->  '+e.after)
for(const e of surgeryStats.waistExamples)
  console.log('surgery waist re-own v'+e.v+': '+e.before+'  ->  '+e.after)
console.log('weight surgery: crotch de-bilateral '+surgeryStats.bilat+' vertices, waist re-own '+surgeryStats.waist)

// --- The bind's relax droop (§4b.4): the Biped-sourced packs bake their
// source's relaxed A-pose into the bind (upperarm ~7.7° under the arm
// line, forearm ~33°, hand ~31°, measured off gwen/ghost/iron). Their
// SOURCE meshes rest in that relaxed A-pose, so the bind and the mesh
// agree and the pose vocabulary's small bind-relative deltas read
// arms-down at idle. This rip is authored in a straight T-pose, so two
// things follow, both fixed here: the droop is authored into the bind as
// POSITIONS (identity local rotations, §2 — each arm-side joint slides
// along its segment direction at its fitted length), and the MESH itself
// is reposed onto the drooped bind by a bind-to-bind LBS blend further
// down, so the suit's rest reads relaxed arms the way every other pack's
// does. Miles's fit skipped both and idled half-raised — masked there by
// chibi arms; since fixed on his lane the same way. ---
const DROPE={UP:7.7,FORE:33.2,HAND:31.2},RADD=Math.PI/180
const segLen=(a,b)=>Math.hypot(b[0]-a[0],b[1]-a[1],b[2]-a[2])
// Snapshot every arm-side joint's true offset length from its tree parent
// BEFORE anything moves (the reposition walks parents first, so measuring
// live would compound the parent's own move into the child's length).
const armLen={}
for(const n of names){
  if(!/(upperarm|lowerarm|hand|thumb|index|middle|ring|pinky)/.test(n))continue
  const [parent]=tree[n]
  armLen[n]=segLen(base[parent],base[n])
}
for(const side of ['l','r']){
  const sx=side==='l'?1:-1
  const dir=deg=>{const a=deg*RADD;return [Math.cos(a)*sx,-Math.sin(a),0]}
  for(const n of names){
    if(!n.endsWith('_'+side))continue
    if(armLen[n]===undefined)continue
    const b=n.slice(0,-2)  // the segment INTO this joint decides its droop line
    let deg
    if(/^upperarm/.test(b))deg=DROPE.UP
    else if(/^lowerarm/.test(b))deg=DROPE.FORE
    else if(/^(hand|thumb|index|middle|ring|pinky)/.test(b))deg=DROPE.HAND
    else continue
    const from=base[tree[n][0]]
    const d=dir(deg)
    base[n]=[from[0]+d[0]*armLen[n],from[1]+d[1]*armLen[n],from[2]+d[2]*armLen[n]]
  }
}
const local={}
for(const n of names){
  const [parent]=tree[n]
  local[n]=base[n].slice()
  if(parent)for(let i=0;i<3;i++)local[n][i]-=base[parent][i]
}
const newWorld=order.map(name=>{
  const chain=[];let c=name
  while(c){chain.unshift(c);c=tree[c][0]}
  const m=new T.Matrix4().identity()
  for(const b of chain)m.multiply(new T.Matrix4().makeTranslation(...local[b]))
  return m
})

// --- Normals: area-weighted, accumulated per source vertex. ---
const nrmArr=new Float32Array(VT.length*3)
for(const {tri} of keep){
  const p0=VT[tri[0][0]],p1=VT[tri[1][0]],p2=VT[tri[2][0]]
  const ux=p1[0]-p0[0],uy=p1[1]-p0[1],uz=p1[2]-p0[2]
  const vx=p2[0]-p0[0],vy=p2[1]-p0[1],vz=p2[2]-p0[2]
  const nx=uy*vz-uz*vy,ny=uz*vx-ux*vz,nz=ux*vy-uy*vx
  for(const [vi] of tri){nrmArr[vi*3]+=nx;nrmArr[vi*3+1]+=ny;nrmArr[vi*3+2]+=nz}
}
for(let v=0;v<VT.length;v++){
  const l=Math.hypot(nrmArr[v*3],nrmArr[v*3+1],nrmArr[v*3+2])||1
  nrmArr[v*3]/=l;nrmArr[v*3+1]/=l;nrmArr[v*3+2]/=l
}

// --- Unweld: one mesh vertex per (source vertex, atlas uv) pair. ---
const slotOf=new Map(),P2=[],N2=[],U2=[],IX=[],posOf=[]
for(const {mat,tri} of keep)for(const [vi,ti] of tri){
  const [mu,mv]=remap(mat,UV[ti][0],UV[ti][1])
  const key=vi+'/'+mu.toFixed(4)+'/'+mv.toFixed(4)
  let slot=slotOf.get(key)
  if(slot===undefined){
    slot=P2.length/3
    slotOf.set(key,slot)
    P2.push(...VT[vi])
    N2.push(nrmArr[vi*3],nrmArr[vi*3+1],nrmArr[vi*3+2])
    U2.push(mu,mv)
    posOf.push(vi)
  }
  IX.push(slot)
}
const count=P2.length/3
console.log('unwelded ->',count,'mesh vertices')
// Weights follow the source vertex.
const newIdx=new Uint16Array(count*4),newWt=new Float32Array(count*4)
let lost=0
for(let v=0;v<count;v++){
  const top=srcW[posOf[v]]
  for(let k=0;k<4;k++){
    newIdx[v*4+k]=k<top.length?top[k][0]:0
    newWt[v*4+k]=k<top.length?top[k][1]:0
  }
  const sum=newWt[v*4]+newWt[v*4+1]+newWt[v*4+2]+newWt[v*4+3]
  if(Math.abs(sum-1)>.01)lost++
}
if(lost)throw Error(lost+' vertices lost weight in the rebind')
const slots=new Set(newIdx)
console.log('weighted',count,'vertices; slots now',slots.size,':',
  [...slots].map(i=>order[i]).join(' '))

// --- Repose: blend the authored T-pose mesh onto the drooped bind. ---
// Per vertex p' = Σ w·(newBind × oldBind⁻¹)·p — the standard bind-to-bind
// blend, weighted by the skin this build just wrote, so the arms fold down
// along the same smooth falloff that will animate them. Normals ride the
// blend's rotation (transformDirection) and renormalize. Torso and leg
// bones did not move between the two binds, so their vertices pass through
// untouched; only arm-weighted vertices move.
const oldInv=oldWorld.map(m=>m.clone().invert())
const bind2bind=order.map((name,i)=>newWorld[i].clone().multiply(oldInv[i]))
const VP=new Float32Array(P2.length),VN=new Float32Array(N2.length)
const pv=new T.Vector3(),nv=new T.Vector3(),acc=new T.Matrix4()
const el=new Array(16).fill(0)
for(let v=0;v<count;v++){
  el.fill(0)
  for(let k=0;k<4;k++){
    const w=newWt[v*4+k]
    if(w<=0)continue
    const m=bind2bind[newIdx[v*4+k]].elements
    for(let j=0;j<16;j++)el[j]+=w*m[j]
  }
  acc.fromArray(el)
  VP[v*3]=pv.fromArray(P2,v*3).applyMatrix4(acc).x
  VP[v*3+1]=pv.y;VP[v*3+2]=pv.z
  nv.fromArray(N2,v*3).transformDirection(acc)
  VN[v*3]=nv.x;VN[v*3+1]=nv.y;VN[v*3+2]=nv.z
}
let moved=0
for(let v=0;v<count;v++){
  if(Math.abs(VP[v*3]-P2[v*3])>.01||Math.abs(VP[v*3+1]-P2[v*3+1])>.01||
    Math.abs(VP[v*3+2]-P2[v*3+2])>.01)moved++
}
console.log('reposed',moved,'of',count,'vertices onto the relaxed bind')
if(!moved)throw Error('The repose moved nothing — the arm droop did not reach the mesh')

// --- Assemble the glTF document. ---
await Promise.all([MeshoptEncoder.ready,MeshoptDecoder.ready])
const doc=new Document()
const root=doc.getRoot()
const buffer=doc.createBuffer('data')
const accPos=doc.createAccessor('pos').setType('VEC3').setArray(VP).setBuffer(buffer)
const accNrm=doc.createAccessor('nrm').setType('VEC3').setArray(VN).setBuffer(buffer)
const accUv=doc.createAccessor('uv').setType('VEC2').setArray(new Float32Array(U2)).setBuffer(buffer)
const accIdx=doc.createAccessor('idx').setType('SCALAR')
  .setArray(count<65536?new Uint16Array(IX):new Uint32Array(IX)).setBuffer(buffer)
const idxNew=doc.createAccessor('joints').setType('VEC4').setArray(newIdx).setBuffer(buffer)
const wtNew=doc.createAccessor('weights').setType('VEC4').setArray(newWt).setBuffer(buffer)
const material=doc.createMaterial('suit')
const tex=doc.createTexture('suit').setImage(atlas).setMimeType('image/jpeg')
material.setBaseColorTexture(tex).setBaseColorFactor([1,1,1,1])
const mesh=doc.createMesh('alexross').addPrimitive(
  doc.createPrimitive().setAttribute('POSITION',accPos)
    .setAttribute('NORMAL',accNrm).setAttribute('TEXCOORD_0',accUv)
    .setAttribute('JOINTS_0',idxNew).setAttribute('WEIGHTS_0',wtNew)
    .setIndices(accIdx).setMaterial(material).setMode(4))
const nodes={}
for(const name of order){
  const n=doc.createNode(name)
  n.setTranslation([local[name][0],local[name][1],local[name][2]])
  nodes[name]=n
}
for(const name of order){
  const [parent]=tree[name]
  if(parent)nodes[parent].addChild(nodes[name])
}
const ibmOut=new Float32Array(order.length*16)
order.forEach((name,i)=>newWorld[i].clone().invert().toArray(ibmOut,i*16))
const ibmNew=doc.createAccessor('binds').setType('MAT4').setArray(ibmOut).setBuffer(buffer)
const skinNew=doc.createSkin('rig').setInverseBindMatrices(ibmNew)
for(const name of order)skinNew.addJoint(nodes[name])
const scene=doc.createScene('alexross')
scene.addChild(nodes.root)
// The mesh node carries the character's name: the native player keeps it
// on the player's root for the UI (src/player/native/index.js).
scene.addChild(doc.createNode('Alex Ross').setMesh(mesh).setSkin(skinNew))
doc.setLogger(new Logger(Logger.Verbosity.ERROR))
await doc.transform(prune(),dedup(),unpartition(),
  meshopt({encoder:MeshoptEncoder,level:'high',quantizePosition:16,quantizeNormal:12,quantizeTexcoord:15}))
scene.addChild(doc.createNode('native-person'))
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({'meshopt.encoder':MeshoptEncoder,'meshopt.decoder':MeshoptDecoder})
const bytes=Buffer.from(await io.writeBinary(doc))
const end=20+bytes.readUInt32LE(12)
const descriptor=JSON.parse(bytes.subarray(20,end).toString())
const bin=bytes.subarray(end+8)
if(descriptor.meshes.length!==1||descriptor.skins?.length!==1||
  descriptor.animations?.length)throw Error('Unexpected native pack')
if(!descriptor.nodes.some(n=>n.name==='native-person'))throw Error('No marker node')
const jnOut=descriptor.skins[0].joints.map(i=>descriptor.nodes[i].name)
if(jnOut.length!==order.length||!jnOut.includes('hip'))throw Error('Unexpected joints: '+jnOut.length)
// --- Mesh-node reconstruction: the quantized vertices must decode to metres ---
// meshopt() stores POSITION as normalized int16 mapped onto the mesh's own
// bounding box, and the reconstruction transform has to live ON THE MESH
// NODE: the page's shader skins bindMatrix*position against meter-space
// bones, and GLTFLoader takes the bind matrix from the mesh node's world
// transform. Without the node transform the page skins [-1,1] vertices
// against metre bones - measured live on the shipped pack: geometry y span
// [-1,1], scene scale (1,1,1), hip bones at metre heights - so every
// animated translation sheared the half-scale mesh. That was the
// "deformed and buggy" the reports traced. Same fix as
// miles-native.mjs — reading the
// REPOSED positions (VP), since those are what meshopt quantized.
{
  const posAcc=descriptor.accessors[descriptor.meshes[0].primitives[0].attributes.POSITION]
  if(!posAcc.normalized||posAcc.componentType!==5122)
    throw Error('POSITION is not normalized int16; the reconstruction below does not apply')
  const NORM_MAX=32767
  const qMin=posAcc.min,qMax=posAcc.max
  const rMin=[0,0,0],rMax=[0,0,0]
  for(let a=0;a<3;a++){
    let lo=Infinity,hi=-Infinity
    for(let i=0;i<count;i++){
      const v=VP[i*3+a]
      if(v<lo)lo=v
      if(v>hi)hi=v
    }
    rMin[a]=lo;rMax[a]=hi
  }
  const K=[0,1,2].map(a=>(rMax[a]-rMin[a])*NORM_MAX/(qMax[a]-qMin[a]))
  const C=[0,1,2].map(a=>rMin[a]-K[a]*qMin[a]/NORM_MAX)
  const kSpread=Math.max(...K)/Math.min(...K)
  if(!(kSpread<1.02&&K[0]>.2&&K[0]<2))
    throw Error('Implausible quantization mapping K '+K.map(k=>k.toFixed(4)).join('/')+
      ' spread '+kSpread.toFixed(3))
  const meshIdx=descriptor.nodes.findIndex(n=>n.mesh!==undefined)
  const meshNode=descriptor.nodes[meshIdx]
  if(meshNode.scale||meshNode.translation)
    throw Error('Mesh node already carries a transform')
  meshNode.scale=K.map(k=>+k.toFixed(7))
  meshNode.translation=C.map(c=>+c.toFixed(7))
  console.log('mesh node reconstruction: scale',meshNode.scale.map(k=>k.toFixed(4)).join('/'),
    'translation',meshNode.translation.map(c=>c.toFixed(3)).join('/'))
}
const index=Buffer.from(JSON.stringify({paintings:[],descriptor}))
const header=Buffer.alloc(4)
header.writeUInt32LE(index.length)
const pack=Buffer.concat([header,index,bin])
await mkdir('out/people',{recursive:true})
await writeFile('out/people/alexross.bin',pack)
console.log('Native alexross pack',Math.round(pack.length/1024)+' KiB,',
  jnOut.length,'joints, no clips, marker node set')
