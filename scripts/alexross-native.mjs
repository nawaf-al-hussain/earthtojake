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
// skin islands, kept whole). The recipe (docs/NATIVE-MODELS.md §4b,
// scripts/miles-native.mjs the reference) adapted:
//   - nothing is dropped: this suit has no cape, no prop — every face is
//     body geometry (the >0.12 m faces are suit panels on thighs, chest,
//     head; the long thin ones are strip triangles normal to low-poly
//     game meshes). Dropping anything would punch holes;
//   - one atlas, two cells: head [0,.5]u, legs [.5,1]u, UVs remapped by
//     material;
//   - the layout skeleton is FIT to the mesh's own landmarks
//     (crotch = central-gap fraction per Y band, shoulders = widest band
//     above the crotch, neck just under the arm line);
//   - weights from geometry: per vertex the four nearest bone segments,
//     inverse-cube falloff, normalized; all-torso neighbours take the
//     smooth along-spine blend instead;
//   - no clips, marker node, meshopt, out/people/alexross.bin.
import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {Document,NodeIO,Logger} from '@gltf-transform/core'
import {ALL_EXTENSIONS} from '@gltf-transform/extensions'
import {prune,dedup,unpartition,meshopt} from '@gltf-transform/functions'
import {MeshoptEncoder,MeshoptDecoder} from 'meshoptimizer'
import sharp from 'sharp'
import * as T from 'three'
import {tree,names} from '../src/crowd/rig-layout.js'

const BASE='/home/z/my-project/earthtojake/extracted/alexross'
const OBJ=BASE+'/Alex Ross Spider Man.obj'
const HEAD=BASE+'/head.png'
const LEGS=BASE+'/legs.png'
// Falloff: the geodesic skinning below shapes its own curve (D0 half-support
// over mesh-surface distance, cube falloff) — see the v2 block.
// The uv remap keys on the material: head's texture in the atlas's left
// half, legs' in the right. This rip's OBJ V runs bottom-up per the OBJ
// spec (verified offline: mask-front and chest-front vertices sample the
// red webbing/emblem only under the standard row=(1-v)H interpretation —
// the v-down reading gives navy), so glTF's top-down V needs the flip;
// Miles's rip was exported pre-flipped, this one is not.
const FLIP_V=true
const REGION={head:0,legs:.5}
const remap=(mat,u,v)=>{
  const base=REGION[mat]??0
  return [base+u*.5,FLIP_V?1-v:v]
}

// --- OBJ parse ---
const obj=await readFile(OBJ,'utf8')
const V=[],UV=[],faces=[],mats=[]
let cur=null
for(const l of obj.split('\n')){
  const t=l.trim()
  if(t.startsWith('usemtl ')){cur=t.slice(7);if(!mats.includes(cur))mats.push(cur)}
  else if(t.startsWith('v ')){const p=t.split(/\s+/);V.push([+p[1],+p[2],+p[3]])}
  else if(t.startsWith('vt ')){const p=t.split(/\s+/);UV.push([+p[1],+p[2]])}
  else if(t.startsWith('f ')){
    const c=t.split(/\s+/).slice(1).map(s=>{const i=s.split('/');return [+i[0]-1,+i[1]-1]})
    for(let k=2;k<c.length;k++)faces.push({mat:cur,tri:[c[0],c[k-1],c[k]]})
  }
}
console.log('obj: verts',V.length,'uvs',UV.length,'tris',faces.length,'mats',mats.join(','))
if(mats.length!==2||!mats.includes('head')||!mats.includes('legs'))
  throw Error('Expected exactly the head+legs layers, got: '+mats.join(','))
const keep=faces
console.log('tris kept',keep.length,'(nothing dropped: no cape, no prop on this suit)')
if(!keep.length)throw Error('Nothing kept')

// --- Atlas: head [0,.5]u, legs [.5,1]u, one texture. ---
const atlas=await sharp({create:{width:1024,height:512,channels:3,background:'#000'}})
  .composite([
    {input:await sharp(HEAD).png().toBuffer(),left:0,top:0},
    {input:await sharp(LEGS).png().toBuffer(),left:512,top:0}])
  .jpeg({quality:92,mozjpeg:true,chromaSubsampling:'4:4:4'}).toBuffer()

// --- Fit the layout skeleton to the mesh. ---
// The tree's joints in WORLD terms: local offsets accumulated down the
// chain (the tree stores per-parent offsets, metres, identity turns).
const W={}
for(const n of names){
  const [parent]=tree[n]
  const p=parent?W[parent]:[0,0,0]
  W[n]=[p[0]+tree[n][1],p[1]+tree[n][2],p[2]+tree[n][3]]
}
const rootName=n=>n.endsWith('_l')||n.endsWith('_r')?n.slice(0,-2):n
const ends=names.filter(n=>rootName(n).endsWith('_end'))
const low=Math.min(...ends.map(n=>W[n][1]))
const high=Math.max(...ends.map(n=>W[n][1]))
let minY=1e9,maxY=-1e9,minZ=1e9,maxZ=-1e9,minX=1e9,maxX=-1e9
for(const [x,y,z] of V){
  minY=Math.min(minY,y);maxY=Math.max(maxY,y)
  minZ=Math.min(minZ,z);maxZ=Math.max(maxZ,z)
  minX=Math.min(minX,x);maxX=Math.max(maxX,x)
}
// Normalize the MESH to the tree's own span, so the engine's body
// constants (aim targets, foot pivots, crouch heights) see a ~1.7m body.
const s=(high-low)/(maxY-minY)
console.log('mesh y',minY.toFixed(2),'..',maxY.toFixed(2),
  '| tree',low.toFixed(2),'..',high.toFixed(2),'| normalize x',s.toFixed(3))
if(!(s>.1&&s<1))throw Error('Implausible normalization '+s.toFixed(3))
const cx=(minX+maxX)/2,cz=(minZ+maxZ)/2
// Landmarks from the mesh's own geometry (§4b.3): the crotch is where the
// two legs stop being separate columns; the shoulders are the widest band
// above the crotch; the neck sits just under the arm line.
const H=maxY-minY
const BANDS=60
const widthOf=[],gapOf=[],yOf=[]
{
  const bins=Array.from({length:BANDS},()=>[])
  for(const [x,y] of V){
    const b=Math.min(BANDS-1,Math.max(0,Math.floor((y-minY)/H*BANDS)))
    bins[b].push(x)
  }
  for(let b=0;b<BANDS;b++){
    const xs=bins[b].sort((a,b)=>a-b)
    yOf[b]=minY+(b+.5)/BANDS*H
    widthOf[b]=xs.length?xs[Math.floor(xs.length*.95)]-xs[Math.floor(xs.length*.05)]:0
    gapOf[b]=xs.length?xs.filter(x=>Math.abs(x-(minX+maxX)/2)<H*.012).length/xs.length:0
  }
}
let crotchY=minY+H*.5
for(let b=BANDS-1;b>=0;b--){
  if(yOf[b]<minY+H*.35)break
  if(gapOf[b]<.06)crotchY=yOf[b]
}
let shoulderY=minY+H*.75,shoulderW=0
for(let b=0;b<BANDS;b++)if(yOf[b]>crotchY&&widthOf[b]>shoulderW){
  shoulderW=widthOf[b];shoulderY=yOf[b]}
let neckY=shoulderY-H*.015
console.log('landmarks: crotch',crotchY.toFixed(2),'shoulders',shoulderY.toFixed(2),
  'neck',neckY.toFixed(2),'(height',H.toFixed(2)+')')
console.log('crotch fraction',((crotchY-minY)/H).toFixed(2),
  'shoulder',((shoulderY-minY)/H).toFixed(2),'neck',((neckY-minY)/H).toFixed(2))
if(!(crotchY>minY+H*.3&&crotchY<minY+H*.65&&neckY>minY+H*.7&&neckY<maxY*.93))
  throw Error('Implausible landmarks: crotch '+((crotchY-minY)/H).toFixed(2)+
    ' neck '+((neckY-minY)/H).toFixed(2))
const VT=V.map(([x,y,z])=>[(x-cx)*s,(y-low)*s,(z-cz)*s])
const meshReach=(maxX-minX)/2*s

// Piecewise fit of the tree onto the measured landmarks: legs scale to the
// crotch, torso to the neck, head to the top — each segment independently.
const base={}
{
  const cN=((crotchY-minY)*s), nN=((neckY-minY)*s), sN=((shoulderY-minY)*s)
  const hip0=W['hip'][1]-low, foot0=W['foot_l'][1]-low, neck0=W['neck'][1]-low
  const headTop0=W['head_end'][1]-low
  const legS=(cN-foot0*1)/(hip0-foot0)
  const torS=(nN-cN)/(neck0-hip0)
  const headS=(high-neck0!==0?(high-nN)/(headTop0-neck0):1)
  console.log('piecewise: legs x'+legS.toFixed(2),'torso x'+torS.toFixed(2),
    'head x'+headS.toFixed(2))
  if(!(legS>.5&&legS<1.6&&torS>.5&&torS<1.8&&headS>.5&&headS<2.5))
    throw Error('Implausible piecewise scales')
  const yOfTree=y=>{
    if(y<=hip0)return foot0+(y-foot0)*legS
    if(y<=neck0)return cN+(y-hip0)*torS
    return nN+(y-neck0)*headS
  }
  for(const n of names){
    const [px,py,pz]=W[n]
    base[n]=[px,yOfTree(py),pz]
  }
}
for(const side of ['l','r']){
  const sign=side==='l'?1:-1
  const treeReach=Math.abs(base['middle_end_'+side][0]-base['shoulder_'+side][0])
  const k=meshReach/treeReach
  if(!(k>.7&&k<1.6))throw Error('Implausible arm stretch '+side+': '+k.toFixed(2))
  for(const n of names){
    if(!n.endsWith('_'+side))continue
    const b=n.slice(0,-2)
    if(!/^(shoulder|upperarm|lowerarm|hand|thumb|index|middle|ring|pinky|upperarm_twist|lowerarm_twist)/.test(b))continue
    const dx=base[n][0]-base['shoulder_'+side][0]
    base[n][0]=base['shoulder_'+side][0]+dx*k
  }
  console.log('arm stretch',side,(k*100).toFixed(0)+'%')
}
// The bind's arm chain carries the same relax droop the Biped-sourced packs
// bake from their source rests: gwen/ghost/iron all hold upperarm ~7.7°
// under the arm line, forearm ~33°, hand ~31° (measured off their baked
// binds: [0.163,-0.022], [0.176,-0.115], [0.22,-0.133] over their segment
// lengths). Their SOURCE meshes rest in that relaxed A-pose, so the bind
// and the mesh agree and the pose vocabulary's small bind-relative deltas
// read arms-down at idle. This rip is authored in a straight T-pose, so two
// things follow, both fixed below: the droop is authored into the bind as
// POSITIONS (identity local rotations, §2 — each arm-side joint slides
// along its segment direction at its fitted length), and the MESH itself is
// reposed onto the drooped bind by a bind-to-bind LBS blend, so the suit's
// rest reads relaxed arms the way every other pack's does. Miles's fit
// skipped both and idles half-raised — masked there by chibi arms; noted
// in TESTING.md.
// The T-pose fit's own worlds — the bind the authored mesh rests in —
// snapshotted before the droop moves anything.
const oldLocal={}
for(const n of names){
  const [parent]=tree[n]
  oldLocal[n]=base[n].slice()
  if(parent)for(let i=0;i<3;i++)oldLocal[n][i]-=base[parent][i]
}
const oldWorld=names.map(name=>{
  const chain=[];let c=name
  while(c){chain.unshift(c);c=tree[c][0]}
  const m=new T.Matrix4().identity()
  for(const b of chain)m.multiply(new T.Matrix4().makeTranslation(...oldLocal[b]))
  return m
})
// The T-pose fit's world positions, kept for the skinning stage: the weights
// must be measured where the MESH actually rests (the authored T-pose), not
// where the drooped bind will hang its joints — a drooped forearm's segment
// lies beside the WAIST in 3-space, and seeding fields there would weight
// torso vertices into the hand and strand the real forearm vertices. Skin
// weights are bind-independent (vertex→bone influence only), so this one
// set drives both the T→A repose below and the shipped skin.
const tposeW={}
names.forEach((name,i)=>{
  const m=oldWorld[i].elements
  tposeW[name]=[m[12],m[13],m[14]]
})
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
const order=names.slice()
const newWorld=order.map(name=>{
  const chain=[];let c=name
  while(c){chain.unshift(c);c=tree[c][0]}
  const m=new T.Matrix4().identity()
  for(const b of chain)m.multiply(new T.Matrix4().makeTranslation(...local[b]))
  return m
})

// --- Auto-weights v2: geodesic fields over the welded mesh. ---
// The first build weighted every vertex by EUCLIDEAN distance to the four
// nearest bone segments, and that bled across the surface wherever two body
// parts pass close in 3-space: with the arms drooped to the A-rest, each
// forearm sits centimetres from its thigh, so hand vertices picked up
// upperleg weight (walking dragged the hands), chest vertices picked up
// upperarm weight (raising the arm tore membranes off the torso), and
// shoulder-pad vertices mixed into the upperarm (rigid horns at the
// deltoid). Distance OVER THE MESH cannot jump a gap: a hand vertex's path
// to any thigh vertex travels the wrist→elbow→shoulder→torso way around, so
// the thigh's field arrives ~zero there. The walk happens on the
// position-welded mesh — the OBJ duplicates vertices at the island seams
// (raw v-records form 4 disconnected components; sculta's audit of the
// welded mesh reads 1125 verts, one watertight component, NM=0) — and the
// seams are exactly where fields must flow: the elbow ring joins the
// forearm island to the torso island, the hip ring joins the legs island.
// sculta (wrong-nebula/sculta) supplied that audit; the weighting here is
// ours, tuned to the joint-usage profile measured off the shipped gwen pack
// (scripts/weight_forensics.mjs): 22 weighted joints, no twist bones, no
// finger joints, influence profile ~49% 1-bone / 36% 2 / 15% 3 / 0% 4.
// --- Auto-weights v3: part ownership on the mesh's own islands. ---
// Two failed designs are on record here. (1) Euclidean nearest-segment
// weights bled across the surface wherever body parts pass close in 3-space
// — the drooped forearm brushes its thigh, chest skin brushes the arm line —
// and the game tore membranes at every raise. (2) Geodesic distance fields
// fixed the bleed but cannot reproduce a hand-authored map by field
// competition alone: the shoulder field swallowed chest skin (spine_03 mass
// 8 vs gwen 1626), the arms soaked up half the body, and hands landed
// asymmetric. What actually reproduces the shipped packs' shape is PARTS:
// the rip's own topology splits the body (raw v-records form 4 disconnected
// islands — torso+head, legs, forearm_l, forearm_r; sculta's weld audit:
// 1125 verts, watertight, NM=0 — the islands touch only at narrow seam
// rings), and each part owns its bone rigidly with narrow blend bands at the
// joints, which is exactly how gwen's Biped weights read: influence profile
// ~49% 1-bone / 36% 2 / 15% 3 / 0% 4 (scripts/weight_forensics.mjs), hands
// and fingers rigid to `hand`, no twist bones, torso spread along the spine
// arc. Parts also dodge a trap both earlier designs shared: weights must be
// measured where the MESH rests (the authored T-pose, tposeW), not where the
// drooped bind hangs its joints — a drooped forearm's segment lies beside
// the waist in 3-space. Skin weights are bind-independent, so this one set
// drives both the T→A repose below and the shipped skin.
const J=n=>order.indexOf(n)
const V3=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2])
const norm=(a,b)=>{const l=V3(a,b)||1;return [(b[0]-a[0])/l,(b[1]-a[1])/l,(b[2]-a[2])/l]}
const along=(p,o,n)=>(p[0]-o[0])*n[0]+(p[1]-o[1])*n[1]+(p[2]-o[2])*n[2]
// Joint planes through the T-pose fit's joints, facing down each chain.
// Tree-space positions (tposeW) against tree-space vertices (the weld below
// welds VT, the normalized mesh — the raw OBJ spans 2.18 m while the fitted
// tree spans 1.72 m, and mixing the two spaces misplaces every plane).
// The arm's boundary plane passes through the UPPERARM (deltoid) joint, not
// the shoulder joint: in this fit the shoulder joint sits nearly at the neck
// base (x≈0.03), and a plane there would claim half the chest and head.
const planes={}
for(const side of ['l','r']){
  planes['shoulder_'+side]={o:tposeW['upperarm_'+side],
    n:norm(tposeW['shoulder_'+side],tposeW['upperarm_'+side])}
  planes['elbow_'+side]={o:tposeW['lowerarm_'+side],
    n:norm(tposeW['lowerarm_'+side],tposeW['hand_'+side])}
  planes['wrist_'+side]={o:tposeW['hand_'+side],n:planes['elbow_'+side].n}
  planes['knee_'+side]={o:tposeW['lowerleg_'+side],
    n:norm(tposeW['upperleg_'+side],tposeW['lowerleg_'+side])}
  planes['ankle_'+side]={o:tposeW['foot_'+side],
    n:norm(tposeW['lowerleg_'+side],tposeW['foot_'+side])}
  planes['ball_'+side]={o:tposeW['ball_'+side],
    n:norm(tposeW['foot_'+side],tposeW['ball_'+side])}
}
const BAND=.035,SHOULDER_BAND=.09,ANKLE_BAND=.03,HIP_R=.11
// The spine polyline blend for torso skin: hip->spine_01->spine_02->spine_03
// ->neck spread by arc position (gwen's own torso masses read hip 730 /
// s1 377 / s2 160 / s3 1626 / neck 415 — a wide spread, no dead joints).
const spineBones=['hip','spine_01','spine_02','spine_03','neck']
const spinePts=spineBones.map(b=>new T.Vector3(...tposeW[b]))
const spineSeg=spinePts.slice(1).map((p,i)=>p.clone().sub(spinePts[i]))
const spineLen=spineSeg.map(s2=>s2.length())
const spineTotal=spineLen.reduce((a,b)=>a+b,0)
const spineArc=[0]
for(const l of spineLen)spineArc.push(spineArc[spineArc.length-1]+l)
const spineWeights=pt=>{
  // Inverse-square over euclidean distance to the five spine JOINT POINTS:
  // flesh bunches around its nearest joint (chest → spine_03, pelvis → hip,
  // abdomen → s1/s2, collar → neck), which is the shape of gwen's own torso
  // masses (hip 730 / s1 377 / s2 160 / s3 1626 / neck 415). An arc-projection
  // variant piled the collar region onto `neck` — a driven joint — and left
  // spine_03 dead; point falloff keeps every torso vertex on its own region.
  const ks=spineBones.map((b,i)=>[i,1/Math.pow(pt.distanceTo(spinePts[i])+.06,2)])
    .sort((a,b)=>b[1]-a[1]).slice(0,3) // the shipped 4-slot skin keeps 3
  const sum=ks.reduce((a,[,k])=>a+k,0)
  return ks.map(([i],k)=>[order.indexOf(spineBones[i]),ks[k][1]/sum])
    .filter(([,w],)=>w>0).sort((a,b)=>b[1]-a[1])
}
const mix2=(na,wa,nb,wb)=>[[J(na),wa],[J(nb),wb]]

// Weld: one graph vertex per unique position, in TREE space (VT) so the
// joint planes and the vertices share one coordinate system.
const weldOf=new Array(V.length)
const weldPos=[]
{
  const map=new Map()
  for(let i=0;i<V.length;i++){
    const k=Math.round(VT[i][0]*1e5)+','+Math.round(VT[i][1]*1e5)+','+Math.round(VT[i][2]*1e5)
    let w=map.get(k)
    if(w===undefined){w=weldPos.length;weldPos.push(VT[i]);map.set(k,w)}
    weldOf[i]=w
  }
}
const nbrs=weldPos.map(()=>[])
for(const {tri} of keep){
  const [a,b,c]=tri.map(([vi])=>weldOf[vi])
  if(a!==b){nbrs[a].push(b);nbrs[b].push(a)}
  if(b!==c){nbrs[b].push(c);nbrs[c].push(b)}
  if(c!==a){nbrs[c].push(a);nbrs[a].push(c)}
}
for(const l of nbrs){const s=[...new Set(l)];l.length=0;for(const x of s)l.push(x)}
console.log('welded',weldPos.length,'positions (sculta audit: 1125, one component)')
console.log('  weld bbox y',Math.min(...weldPos.map(p=>p[1])).toFixed(2),
  '..',Math.max(...weldPos.map(p=>p[1])).toFixed(2),
  'x',Math.min(...weldPos.map(p=>p[0])).toFixed(2),
  '..',Math.max(...weldPos.map(p=>p[0])).toFixed(2))

// Raw v-record components: the rip's four skin islands. The welded graph is
// one component (the islands share their seam-ring positions), so the island
// identity has to come from the pre-weld graph.
const rawNbr=V.map(()=>new Set())
for(const {tri} of keep)for(const [vi] of tri)for(const [vj] of tri)if(vi!==vj)rawNbr[vi].add(vj)
const compId=V.map(()=>-1)
let compN=0
for(let i=0;i<V.length;i++){
  if(compId[i]>=0)continue // assigned
  if(!rawNbr[i].size){compId[i]=-2;continue} // unreferenced by any face
  // referenced vert, unassigned: BFS its island
  const stack=[i],id=compN++
  compId[i]=id
  while(stack.length){
    const c=stack.pop()
    for(const n of rawNbr[c])if(compId[n]<0){compId[n]=id;stack.push(n)}
  }
}
const compStat=[]
for(let i=0;i<V.length;i++){
  if(compId[i]<0)continue
  const s=compStat[compId[i]]??={n:0,x:0,y:0,y0:1e9,y1:-1e9}
  s.n++;s.x+=V[i][0];s.y+=V[i][1]
  s.y0=Math.min(s.y0,V[i][1]);s.y1=Math.max(s.y1,V[i][1])
}
const compLabel=compStat.map(s=>{
  const cx=s.x/s.n,cy=s.y/s.n
  if(Math.abs(cx)>.3&&cy>.6)return cx>0?'forearm_l':'forearm_r'
  if(cy<.7)return 'legs'
  return 'torso'
})
console.log('islands:',compStat.map((s,i)=>compLabel[i]+' '+s.n+
  ' y['+s.y0.toFixed(2)+'..'+s.y1.toFixed(2)+']').join(', '))
if(compStat.length!==4||new Set(compLabel).size!==4||
  !compLabel.includes('torso')||!compLabel.includes('legs')||
  !compLabel.includes('forearm_l')||!compLabel.includes('forearm_r'))
  throw Error('Expected the rip\'s four islands (torso, legs, forearm_l, forearm_r)')
const labelsOfW=weldPos.map(()=>new Set())
for(let i=0;i<V.length;i++)if(compId[i]>=0)labelsOfW[weldOf[i]].add(compLabel[compId[i]])

// Part ownership per welded vertex. Order: forearm islands (their own
// components), then the legs island (midline split, then knee/ankle/ball
// planes), then the torso island (shoulder planes, then head/neck band, then
// the spine-arc blend). Rigid interiors, blend bands across every joint —
// the gwen shape.
const weldW=weldPos.map((p,w)=>{
  const labels=labelsOfW[w]
  // --- forearm islands = the HANDS (the rip's small islands hang at
  // shoulder height, wrist→fingertips): the wrist ring takes a lowerarm/hand
  // crease, everything beyond the wrist plane rides the hand, gwen-style ---
  for(const side of ['l','r']){
    if(!labels.has('forearm_'+side))continue
    const aW=along(p,planes['wrist_'+side].o,planes['wrist_'+side].n)
    if(aW>0)return [[J('hand_'+side),1]] // palm+fingers ride the hand
    return mix2('lowerarm_'+side,.5,'hand_'+side,.5) // the wrist ring itself
  }
  // --- legs island: left/right columns, knee / ankle / ball planes ---
  if(labels.has('legs')){
    const side=p[0]>=0?'l':'r'
    const aB=along(p,planes['ball_'+side].o,planes['ball_'+side].n)
    const aA=along(p,planes['ankle_'+side].o,planes['ankle_'+side].n)
    const aK=along(p,planes['knee_'+side].o,planes['knee_'+side].n)
    if(aB>0)return [[J('ball_'+side),1]] // toe cap bends with the ball
    if(aA>=0){ // foot proper
      if(aA<ANKLE_BAND)return mix2('lowerleg_'+side,.5-.5*aA/ANKLE_BAND,
        'foot_'+side,.5+.5*aA/ANKLE_BAND)
      return [[J('foot_'+side),1]]
    }
    if(Math.abs(aK)<BAND){ // knee crease straddling the plane
      const t=(aK+BAND)/(2*BAND)
      return mix2('upperleg_'+side,1-t,'lowerleg_'+side,t)
    }
    if(aA>-ANKLE_BAND){ // just above the ankle plane: lowerleg/foot crease
      const t=1+aA/ANKLE_BAND
      return mix2('lowerleg_'+side,1-.5*t,'foot_'+side,.5*t)
    }
    if(aK>BAND)return [[J('lowerleg_'+side),1]] // shin proper
    // thigh proper, with the hip ownership band at the top of the column;
    // pelvis flesh above the hip joint line belongs to the spine blend
    if(p[1]>tposeW['upperleg_'+side][1]+.04)return spineWeights(new T.Vector3(...p))
    const dH=V3(p,tposeW['upperleg_'+side])
    if(dH<HIP_R){
      const t=Math.min(1,Math.max(0,(HIP_R-dH)/.06))
      return mix2('hip',.7*t,'upperleg_'+side,1-.7*t)
    }
    return [[J('upperleg_'+side),1]]
  }
  // --- torso island: arm sleeves (the whole shoulder→wrist sleeve lives
  // here — the two small islands are the HANDS: y-span 0.09 m at shoulder
  // height), head, spine blend ---
  for(const side of ['l','r']){
    const aS=along(p,planes['shoulder_'+side].o,planes['shoulder_'+side].n)
    if(aS<=0)continue
    const aE=along(p,planes['elbow_'+side].o,planes['elbow_'+side].n)
    const aW=along(p,planes['wrist_'+side].o,planes['wrist_'+side].n)
    if(aW>-BAND){ // sleeve end meeting the hand island at the wrist ring
      const t=1+aW/BAND
      return mix2('lowerarm_'+side,1-.5*t,'hand_'+side,.5*t)
    }
    if(Math.abs(aE)<BAND){ // elbow crease straddling the plane
      const t=(aE+BAND)/(2*BAND)
      return mix2('upperarm_'+side,1-t,'lowerarm_'+side,t)
    }
    if(aE>0){ // forearm part of the sleeve
      return [[J('lowerarm_'+side),1]]
    }
    if(aS<SHOULDER_BAND){ // deltoid top: gwen keeps some mass on `shoulder`,
      // and near the collar line her sleeve verts soak into spine_03 (her
      // collar-side sleeve reads spine_03 .63 / shoulder .24 / upperarm .13)
      // — without that anchor the dive fold tears the collar off the sleeve.
      const t=aS/SHOULDER_BAND
      const collar=Math.max(0,Math.min(1,(p[1]-(tposeW['neck'][1]-.18))/.18))
      const w3=.5*collar, rest=1-w3
      return [[J('spine_03'),w3],
        [J('shoulder_'+side),rest*(.5-.5*t)],
        [J('upperarm_'+side),rest*(.5+.5*t)]]
    }
    return [[J('upperarm_'+side),1]]
  }
  // Head ownership needs a lateral bound, not just a height: the suit's
  // shoulder pads peak beside the jaw and a height-only cut made the pad tops
  // rigid-`head`, so in a dive the sleeve dragged the pad off the mask (the
  // x9.09 audit edge). Head = the skull's own footprint; everything above the
  // neck line outside it is collar and rides the spine blend, which is
  // exactly the gradient gwen's collar carries (spine_03/neck, her worst
  // dive edge x3.04).
  const dy=p[1]-tposeW['neck'][1]
  const inHead=Math.abs(p[0])<.10&&Math.abs(p[2]-tposeW['head'][2])<.13
  if(inHead&&dy>BAND)return [[J('head'),1]]
  if(inHead&&dy>0)return mix2('neck',.5-.5*dy/BAND,'head',.5+.5*dy/BAND)
  return spineWeights(new T.Vector3(...p))
})
// Coarse-mesh corrective pass: this rip carries 2246 triangles over a whole
// body, so the skin's edges run ~5-11 cm and a blend band narrower than the
// local edge lets a rigid-rigid edge straddle a joint crease — the audit's
// 13.65× knee tear (gwen, 6× denser, worst is 1.64×). Walk the welded graph:
// wherever two ADJACENT vertices are rigid on DIFFERENT bones, both become
// that bone pair's 50/50 mix, so no crease edge ever spans two rigid bones.
// Two passes settle the boundary into fully mixed seams.
for(let it=0;it<2;it++){
  const fixes=[]
  weldW.forEach((w,wid)=>{
    if(w.length!==1)return
    const jA=w[0][0]
    for(const n of nbrs[wid]){
      const nw=weldW[n]
      if(nw.length===1&&nw[0][0]!==jA){fixes.push([wid,n,jA,nw[0][0]]);break}
    }
  })
  for(const [wid,n,jA,jB] of fixes){
    weldW[wid]=[[jA,.5],[jB,.5]]
    weldW[n]=[[jA,.5],[jB,.5]]
  }
  if(!fixes.length)break
  console.log('crease pass',it+1,'mixed',fixes.length,'rigid-rigid pairs')
}
// One light Laplacian pass over the welded graph, now that the parts are
// right: it only softens boundaries (a rigid vert surrounded by its own bone
// keeps its exact weights) and turns the hard head↔sleeve / pad↔chest edges
// into the gradient gwen's Biped output carries — her worst dive edge reads
// x3.04 across a spine_03/shoulder/upperarm gradient, while a rigid head next
// to a sleeve vert tore x10.38 in the same pose.
{
  const A=.22
  const before=weldW.map(w=>w)
  weldW.forEach((w,wid)=>{
    const ns=nbrs[wid]
    if(!ns.length)return
    const acc={}
    for(const [j,ww] of w)acc[j]=(acc[j]??0)+ww*(1-A)
    for(const n of ns){
      for(const [j,ww] of before[n])acc[j]=(acc[j]??0)+ww*A/ns.length
    }
    const list=Object.entries(acc).map(([j,ww])=>[+j,ww])
      .sort((a,b)=>b[1]-a[1]).slice(0,4)
    const sum=list.reduce((a,[,ww])=>a+ww,0)
    weldW[wid]=list.map(([j,ww])=>[j,ww/sum])
  })
}
const srcW=VT.map((_,v)=>weldW[weldOf[v]])
const infHist=[0,0,0,0,0]
for(const w of srcW)infHist[Math.min(4,w.length)]++
console.log('influence histogram (1..4):',infHist.slice(1).join(' '),
  '| gwen reference: 5461 3980 1716 0')
const boneMass={}
for(const w of srcW)for(const [j,ww] of w)boneMass[order[j]]=(boneMass[order[j]]??0)+ww
console.log('bone mass:',Object.entries(boneMass).sort((a,b)=>b[1]-a[1])
  .map(([n,m])=>n+' '+(m|0)).join(', '))

// --- Normals: area-weighted, accumulated per source vertex. ---
const nrm=new Float32Array(V.length*3)
for(const {tri} of keep){
  const p0=VT[tri[0][0]],p1=VT[tri[1][0]],p2=VT[tri[2][0]]
  const ux=p1[0]-p0[0],uy=p1[1]-p0[1],uz=p1[2]-p0[2]
  const vx=p2[0]-p0[0],vy=p2[1]-p0[1],vz=p2[2]-p0[2]
  const nx=uy*vz-uz*vy,ny=uz*vx-ux*vz,nz=ux*vy-uy*vx
  for(const [vi] of tri){nrm[vi*3]+=nx;nrm[vi*3+1]+=ny;nrm[vi*3+2]+=nz}
}
for(let v=0;v<V.length;v++){
  const l=Math.hypot(nrm[v*3],nrm[v*3+1],nrm[v*3+2])||1
  nrm[v*3]/=l;nrm[v*3+1]/=l;nrm[v*3+2]/=l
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
    N2.push(nrm[vi*3],nrm[vi*3+1],nrm[vi*3+2])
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
const index=Buffer.from(JSON.stringify({paintings:[],descriptor}))
const header=Buffer.alloc(4)
header.writeUInt32LE(index.length)
const pack=Buffer.concat([header,index,bin])
await mkdir('out/people',{recursive:true})
await writeFile('out/people/alexross.bin',pack)
console.log('Native alexross pack',Math.round(pack.length/1024)+' KiB,',
  jnOut.length,'joints, no clips, marker node set')
