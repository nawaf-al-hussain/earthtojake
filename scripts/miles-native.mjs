// Build the Miles Morales pack on the game's own rig.
//
//   node scripts/miles-native.mjs
//
// Source: extracted/miles/.../..._Ultimate.obj + .mtl — a STATIC mesh with
// no skeleton at all (OBJ stores no bones), three materials (body,
// accessories, weapon). The recipe (docs/NATIVE-MODELS.md) adapted for an
// unrigged source:
//   - the weapon prop is dropped (nothing to rig it to);
//   - body and accessories share one atlas: the accessory texture is
//     upscaled and pasted beside the body's, its UVs remapped;
//   - the layout skeleton is FIT to the mesh: uniform height scale from the
//     tree's foot-to-head span, then the arm chain stretched to the mesh's
//     T-pose reach;
//   - weights come from geometry: per vertex the four nearest bone
//     segments, inverse-cube falloff, normalized;
//   - no clips, marker node, meshopt, out/people/miles.bin.
import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {Document,NodeIO,Logger} from '@gltf-transform/core'
import {ALL_EXTENSIONS} from '@gltf-transform/extensions'
import {prune,dedup,unpartition,meshopt} from '@gltf-transform/functions'
import {MeshoptEncoder,MeshoptDecoder} from 'meshoptimizer'
import sharp from 'sharp'
import * as T from 'three'
import {tree,names} from '../src/crowd/rig-layout.js'

const BASE='/home/z/my-project/earthtojake/extracted/miles/M-FF_iOS_HERO_Miles_Morales_Spider-Man_Ultimate'
const OBJ=BASE+'/M-FF_iOS_HERO_Miles_Morales_Spider-Man_Ultimate.obj'
const BODY=BASE+'/M-FF_iOS_HERO_Miles_Morales_Spider-Man_Ultimate_Body_D.png'
const ACC=BASE+'/M-FF_iOS_HERO_Miles_Morales_Spider-Man_Ultimate_Accessories_D.png'
// Falloff: inverse cube over distance with a floor, over the four nearest
// segments. Tight enough to keep limbs rigid, loose enough to leave no
// stranded bands between regions.
const FLOOR=.045,POWER=3,NEAREST=4
// The uv remap keys on the material: body's texture in the atlas's left
// half, accessories' in the right.
// Atlas regions: weapon [0,.25]u, body [.25,.5]u, accessories [.5,.75]u.
const REGION={MFF_iOS_HER_MMO_ULT_W:0,MFF_iOS_HER_MMO_ULT_B:.25,
  MFF_iOS_HER_MMO_ULT_A:.5}  // A kept only for the remap; its faces are dropped
const remap=(mat,u,v)=>{
  const base=REGION[mat]??0
  return [base+u*.25,v]  // this rip's UVs already run v-down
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
// The three materials are layers of ONE suit with misnamed textures: the
// 'weapon' texture covers head and web-cape, 'accessories' the arms and
// web strands, 'body' the lower body. All stay for now; after the fit the
// floating web-cape is cut by geometry (below): it spans high and wide —
// above the arm line, off centre — and auto-weighted it follows the
// barely-moving torso bones instead of anything it touches.
const keep=faces
console.log('tris',keep.length)
if(!keep.length)throw Error('Nothing kept')

// --- Atlas: body [0,.5]u, accessories [.5,1]u, one texture. ---
const WEAPON=BASE+'/M-FF_iOS_HERO_Miles_Morales_Spider-Man_Ultimate_Weapon_D.png'
const atlas=await sharp({create:{width:1024,height:256,channels:3,background:'#000'}})
  .composite([
    {input:await sharp(WEAPON).resize(256,256,{fit:'fill'}).png().toBuffer(),left:0,top:0},
    {input:await sharp(BODY).resize(256,256,{fit:'fill'}).png().toBuffer(),left:256,top:0},
    {input:await sharp(ACC).resize(256,256,{fit:'fill'}).png().toBuffer(),left:512,top:0}])
  .jpeg({quality:92,mozjpeg:true,chromaSubsampling:'4:4:4'}).toBuffer()

// --- Fit the layout skeleton to the mesh. ---
// The tree's vertical extent in WORLD terms: accumulate the local offsets
// down the tree, then measure foot end to head end.
const rootName=n=>n.endsWith('_l')||n.endsWith('_r')?n.slice(0,-2):n
// The tree's joints in WORLD terms: local offsets accumulated down the
// chain (the tree stores per-parent offsets, metres, identity turns).
const W={}
for(const n of names){
  const [parent]=tree[n]
  const p=parent?W[parent]:[0,0,0]
  W[n]=[p[0]+tree[n][1],p[1]+tree[n][2],p[2]+tree[n][3]]
}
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
// constants (aim targets, foot pivots, crouch heights) see a ~1.7m body:
// the raw OBJ is 3.9 units tall and would play as a giant.
const s=(high-low)/(maxY-minY)
console.log('mesh y',minY.toFixed(2),'..',maxY.toFixed(2),
  '| tree',low.toFixed(2),'..',high.toFixed(2),'| normalize x',s.toFixed(3))
if(!(s>.1&&s<1))throw Error('Implausible normalization '+s.toFixed(3))
const cx=(minX+maxX)/2,cz=(minZ+maxZ)/2
// Landmarks from the mesh's own geometry: this model is a mobile-game
// chibi (a big head on a short torso), so a uniform fit bends the mesh
// where its chest is not. The crotch is where the two legs stop being
// separate columns; the neck is the width minimum above the shoulders.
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
// The crotch: the highest band below the mesh's middle where the central
// gap is still wide (the legs are separate columns below it).
let crotchY=minY+H*.5
for(let b=BANDS-1;b>=0;b--){
  if(yOf[b]<minY+H*.35)break
  if(gapOf[b]<.06)crotchY=yOf[b]
}
// The shoulders: in a T-pose the arm span is the widest band anywhere
// above the crotch (this model's head is wider than its shoulders, so a
// windowed max would find the head instead).
let shoulderY=minY+H*.75,shoulderW=0
for(let b=0;b<BANDS;b++)if(yOf[b]>crotchY&&widthOf[b]>shoulderW){
  shoulderW=widthOf[b];shoulderY=yOf[b]}
// The neck: for a T-pose chibi there is no pinch above the arm line (the
// head bulges below it), so the neck sits just under the shoulders — the
// tree's own neck and shoulder are nearly level too.
let neckY=shoulderY-H*.015
console.log('landmarks: crotch',crotchY.toFixed(2),'shoulders',shoulderY.toFixed(2),
  'neck',neckY.toFixed(2),'(height',H.toFixed(2)+')')
console.log('crotch fraction',((crotchY-minY)/H).toFixed(2),
  'shoulder',((shoulderY-minY)/H).toFixed(2),'neck',((neckY-minY)/H).toFixed(2))
if(!(crotchY>minY+H*.3&&crotchY<minY+H*.65&&neckY>minY+H*.7&&neckY<maxY*.93))
  throw Error('Implausible landmarks: crotch '+((crotchY-minY)/H).toFixed(2)+
    ' neck '+((neckY-minY)/H).toFixed(2))
const VT=V.map(([x,y,z])=>[(x-cx)*s,(y-low)*s,(z-cz)*s])
// Cut the floating web-cape: faces high above the arm line and far off
// centre. The arms sit just under the line and connect to the shoulders;
// the head is central; only the cape matches.
const cutCape=f=>{
  // The cape and its strands read as degenerate triangles: huge edges, or
  // long thin slivers chained into lines (the strands from the hands are
  // many small triangles, so a per-face size test alone misses them). The
  // body mesh is compact and near-equilateral.
  const pts=f.tri.map(([vi])=>[(V[vi][0]-cx)*s,(V[vi][1]-minY)*s,(V[vi][2]-cz)*s])
  const edge=(a,b)=>Math.hypot(pts[a][0]-pts[b][0],pts[a][1]-pts[b][1],pts[a][2]-pts[b][2])
  const es=[edge(0,1),edge(1,2),edge(0,2)].sort((a,b)=>a-b)
  if(es[2]>.12)return false
  if(es[2]>Math.max(.04,es[0]*10))return false
  const ax=pts.reduce((a,p)=>a+Math.abs(p[0]),0)/3,
    ay=pts.reduce((a,p)=>a+p[1],0)/3
  return !(ax>.30&&ay>1.58)
}
const meshReach=(maxX-minX)/2*s

// Piecewise fit of the tree onto the measured landmarks: legs scale to the
// crotch, torso to the neck, head to the top — each segment independently.
const base={}
{
  const span=(a,b)=>a-b
  const legK=(crotchY*s-(low*s))!==undefined?1:1  // landmarks below are pre-normalised
  // Work in NORMALISED units (divide the mesh landmarks by s).
  const cN=(crotchY-minY)/H*0+((crotchY-minY)*s), // normalised crotch y
    nN=((neckY-minY)*s), sN=((shoulderY-minY)*s)
  const hip0=W['hip'][1]-low, foot0=W['foot_l'][1]-low, neck0=W['neck'][1]-low
  const headTop0=W['head_end'][1]-low
  const legS=(cN-foot0*1)/(hip0-foot0)
  const torS=(nN-cN)/(neck0-hip0)
  const headS=(high-neck0!==0?(high-nN)/(headTop0-neck0):1)
  console.log('piecewise: legs x'+legS.toFixed(2),'torso x'+torS.toFixed(2),
    'head x'+headS.toFixed(2))
  if(!(legS>.5&&legS<1.6&&torS>.5&&torS<1.8&&headS>.5&&headS<2.5))
    throw Error('Implausible piecewise scales')
  const yOfTree=y=>{ // map a tree y (world, foot at ~0) to the fit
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
// Knee pivot at this rip's own crease. The piecewise leg scale parks the
// tree's knee in mid-shank, so every deep bend rotated the shin around a
// pivot below its own crease - the crouch audit tore upperleg->lowerleg.
// Move the knee to an anatomical fraction of the fitted leg (crotch->foot);
// total leg length is untouched (thigh grows what the shank loses), so the
// engine's foot constants still see the same body. MILES_KNEE tunes the
// fraction. Same fix as alexross-native.mjs, measured there first
// (scripts/native-stretch-audit.mjs, true-space crouch 7.96x -> 1.46x).
{
  const KN=Number(process.env.MILES_KNEE||0.55)
  if(!(KN>.45&&KN<.68))throw Error('Implausible MILES_KNEE '+KN)
  const crotchN=(crotchY-low)*s
  for(const side of ['l','r']){
    const target=base['foot_'+side][1]+KN*(crotchN-base['foot_'+side][1])
    const dy=target-base['lowerleg_'+side][1]
    if(!(Math.abs(dy)>.005&&Math.abs(dy)<.15))
      throw Error('Implausible knee shift '+(dy/s*100).toFixed(1)+'cm raw')
    base['lowerleg_'+side][1]=target
    console.log('knee pivot: '+side+' dy '+(dy*100).toFixed(1)+'cm bind ('+KN+
      ' of the '+((crotchN-base['foot_'+side][1])*100).toFixed(0)+'cm crotch->foot)')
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

// --- Auto-weights: distance to mapped bone segments. ---
const P3=n=>new T.Vector3(...base[n])
const SEG=[
  ['hip','spine_01'],['spine_01','spine_02'],['spine_02','spine_03'],
  ['spine_03','neck'],['neck','head'],['head','head_end'],
]
for(const side of ['l','r']){
  SEG.push(['shoulder_'+side,'upperarm_'+side],
    ['upperarm_'+side,'lowerarm_'+side],
    ['lowerarm_'+side,'hand_'+side],
    ['hand_'+side,'middle_end_'+side],
    ['upperleg_'+side,'lowerleg_'+side],
    ['lowerleg_'+side,'foot_'+side],
    ['foot_'+side,'ball_'+side],
    ['ball_'+side,null])
}
const segList=SEG.map(([a,b])=>{
  const A=P3(a)
  let B
  if(b)B=P3(b)
  else{
    // The toe reaches past the ball joint: along foot->ball, a bit further.
    const F=P3('foot_'+a.slice(-1))
    B=A.clone().add(A.clone().sub(F).multiplyScalar(.9))
  }
  return {bone:a,A,B,line:B.clone().sub(A)}
})
const distSeg=(p,S)=>{
  const w=p.clone().sub(S.A)
  const t=Math.min(1,Math.max(0,w.dot(S.line)/S.line.lengthSq()))
  return p.distanceTo(S.A.clone().addScaledVector(S.line,t))
}
// The spine polyline for the torso blend: hip->spine_01->spine_02->spine_03
// ->neck. A vertex whose four nearest segments are all torso ones would
// otherwise pile onto hip and chest only, folding the whole bend into one
// joint (spine_02 carries nothing) — so torso vertices get weights spread
// along the chain by arc position instead.
const spineBones=['hip','spine_01','spine_02','spine_03','neck']
const spinePts=spineBones.map(b=>new T.Vector3(...base[b]))
const spineSeg=spinePts.slice(1).map((p,i)=>p.clone().sub(spinePts[i]))
const spineLen=spineSeg.map(s2=>s2.length())
const spineTotal=spineLen.reduce((a,b)=>a+b,0)
const spineArc=[0]
for(const l of spineLen)spineArc.push(spineArc[spineArc.length-1]+l)
const torsoSegIdx=spineBones.slice(0,-1).map(b=>segList.findIndex(S=>S.bone===b))
const isTorso=ds=>ds.every(([,i])=>torsoSegIdx.includes(i))
const spineWeights=pt=>{
  const w=pt.clone().sub(spinePts[0])
  let t=0
  for(let i=0;i<spineLen.length;i++){
    const along=Math.min(spineLen[i],Math.max(0,w.dot(spineSeg[i])/spineLen[i]))
    t+=along
    if(along<spineLen[i])break
  }
  const frac=t/spineTotal
  const ks=spineArc.map((a,i)=>[i,Math.max(0,1-Math.abs(frac-a/spineTotal)/.45)])
  const ws=ks.map(([,k])=>k*k)
  const sum=ws.reduce((a,b)=>a+b,0)
  return ks.map(([i],k)=>[order.indexOf(spineBones[i]),ws[k]/sum])
    .filter(([,w],)=>w>0).sort((a,b)=>b[1]-a[1])
}
let torsoPath=0,segPath=0
const kept=keep.filter(cutCape)
console.log('cape cut:',keep.length-kept.length,'faces of',keep.length)
const srcW=VT.map((p,v)=>{
  const pt=new T.Vector3(...p)
  const ds=segList.map((S,i)=>[distSeg(pt,S),i]).sort((a,b)=>a[0]-b[0]).slice(0,NEAREST)
  if(isTorso(ds)){torsoPath++;return spineWeights(pt)}
  segPath++
  const ws=ds.map(([d])=>1/Math.pow(d+FLOOR,POWER))
  const sum=ws.reduce((a,b)=>a+b,0)
  return ds.map(([,i],k)=>[order.indexOf(segList[i].bone),ws[k]/sum])
})

// --- Knee re-grade: make the thigh/shank handover span the pivot. ---
// The geometric weights interlace at the knee: adjacent sculpt rows
// alternate upperleg/lowerleg dominance around the old mid-shank pivot,
// and under the crouch those rows tear off each other. Re-grade: for every
// vertex that actually blends thigh-side and shank-side mass, re-split
// that mass by height against the crease this build fitted (a smooth
// logistic in y) - the same fix a rigger paints by hand on a bad knee
// blend, and the same fix alexross-native.mjs measures first. MILES_KNEE
// _BAND tunes the falloff (raw metres); 0 disables the pass.
{
  const BAND=Number(process.env.MILES_KNEE_BAND??0.05)*s
  if(!(BAND>=0&&BAND<.15))throw Error('Implausible MILES_KNEE_BAND '+BAND)
  if(BAND>0){
    const isSide=(n,bones)=>{
      const b=n.slice(0,-2),sd=n.slice(-1)
      return (sd==='l'||sd==='r')&&bones.includes(b)?sd:null
    }
    let graded=0
    for(let vi=0;vi<srcW.length;vi++){
      const ws=srcW[vi]
      if(!ws?.length)continue
      const sd=V[vi][0]>0?'l':'r'
      let tm2=0,sm=0
      for(const [i,w] of ws){
        const b=order[i]
        if(isSide(b,['upperleg','upperleg_twist'])===sd)tm2+=w
        else if(isSide(b,['lowerleg','lowerleg_twist'])===sd)sm+=w
      }
      if(tm2<=.004||sm<=.004)continue
      const sig=1/(1+Math.exp((VT[vi][1]-base['lowerleg_'+sd][1])/BAND))
      const out=ws.map(([i,w])=>{
        const b=order[i]
        if(isSide(b,['upperleg','upperleg_twist'])===sd)return [i,w*(1-sig)]
        if(isSide(b,['lowerleg','lowerleg_twist'])===sd)return [i,w*sig]
        return [i,w]
      }).filter(([,w])=>w>.0005)
      const sum=out.reduce((a,[,w])=>a+w,0)
      if(!(sum>0))continue
      graded++
      srcW[vi]=out.map(([i,w])=>[i,w/sum]).sort((a,b)=>b[1]-a[1])
    }
    console.log('knee re-grade: '+graded+' blend vertices re-split around the crease')
  }
}

// --- Normals: area-weighted, accumulated per source vertex. ---
const nrm=new Float32Array(V.length*3)
for(const {tri} of kept){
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
for(const {mat,tri} of kept)for(const [vi,ti] of tri){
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
console.log('weight paths: spine-blend',torsoPath,'segment',segPath)
const slots=new Set(newIdx)
console.log('weighted',count,'vertices; slots now',slots.size,':',
  [...slots].map(i=>order[i]).join(' '))

// --- Assemble the glTF document. ---
await Promise.all([MeshoptEncoder.ready,MeshoptDecoder.ready])
const doc=new Document()
const root=doc.getRoot()
const buffer=doc.createBuffer('data')
const accPos=doc.createAccessor('pos').setType('VEC3').setArray(new Float32Array(P2)).setBuffer(buffer)
const accNrm=doc.createAccessor('nrm').setType('VEC3').setArray(new Float32Array(N2)).setBuffer(buffer)
const accUv=doc.createAccessor('uv').setType('VEC2').setArray(new Float32Array(U2)).setBuffer(buffer)
const accIdx=doc.createAccessor('idx').setType('SCALAR')
  .setArray(count<65536?new Uint16Array(IX):new Uint32Array(IX)).setBuffer(buffer)
const idxNew=doc.createAccessor('joints').setType('VEC4').setArray(newIdx).setBuffer(buffer)
const wtNew=doc.createAccessor('weights').setType('VEC4').setArray(newWt).setBuffer(buffer)
const material=doc.createMaterial('suit')
const tex=doc.createTexture('suit').setImage(atlas).setMimeType('image/jpeg')
material.setBaseColorTexture(tex).setBaseColorFactor([1,1,1,1])
const mesh=doc.createMesh('miles').addPrimitive(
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
const scene=doc.createScene('miles')
scene.addChild(nodes.root)
scene.addChild(doc.createNode('Miles Morales').setMesh(mesh).setSkin(skinNew))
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
// alexross-native.mjs, which carries the full write-up.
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
      const v=P2[i*3+a]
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
await writeFile('out/people/miles.bin',pack)
console.log('Native miles pack',Math.round(pack.length/1024)+' KiB,',
  jnOut.length,'joints, no clips, marker node set')
