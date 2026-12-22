// The fit stage of the Miles Morales native pipeline, extracted from
// scripts/miles-native.mjs so the two consumers that must agree on it —
// scripts/miles-bonedry.mjs (the BoneDry geodesic-voxel bind) and
// scripts/miles-native.mjs (the pack builder) — import one source of
// truth, the same arrangement as scripts/lib/alexross-fit.mjs. The fit
// logic itself is miles-native.mjs's own, unchanged.
//
// Stage contents (docs/NATIVE-MODELS.md):
//   - OBJ parse: the Ultimate Spider-Man mobile HERO rip, a STATIC mesh
//     with no skeleton, three materials whose textures are misnamed
//     layers of one suit ('weapon' paints head and web-cape,
//     'accessories' the arms and web strands, 'body' the lower body);
//   - the floating web-cape is cut by geometry (kept = cutCape(faces)):
//     it spans high and wide — above the arm line, off centre — and
//     auto-weighted it follows the barely-moving torso bones;
//   - the layout skeleton is FIT to the mesh: this model is a mobile-game
//     chibi (a big head on a short torso), so piecewise — legs to the
//     crotch, torso to the neck, head to the top — then the arm chain
//     stretched to the mesh's T-pose reach;
//   - the returned bind is the T-POSE fit (pre-droop): the droop that
//     relaxes the arms is authored later by the pack builder (§4b.4),
//     as a bind-to-bind blend weighted by the skin.
import {readFile} from 'node:fs/promises'
import * as T from 'three'
import {tree,names} from '../../src/crowd/rig-layout.js'

const BASE='/home/z/my-project/earthtojake/extracted/miles/M-FF_iOS_HERO_Miles_Morales_Spider-Man_Ultimate'
const OBJ=BASE+'/M-FF_iOS_HERO_Miles_Morales_Spider-Man_Ultimate.obj'
// The uv remap keys on the material: body's texture in the atlas's left
// half, accessories' in the right.
// Atlas regions: weapon [0,.25]u, body [.25,.5]u, accessories [.5,.75]u.
const REGION={MFF_iOS_HER_MMO_ULT_W:0,MFF_iOS_HER_MMO_ULT_B:.25,
  MFF_iOS_HER_MMO_ULT_A:.5}  // A kept only for the remap; its faces are dropped
export const remap=(mat,u,v)=>{
  const base=REGION[mat]??0
  return [base+u*.25,v]  // this rip's UVs already run v-down
}

export async function fitMiles(){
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
  const keep=faces
  console.log('tris',keep.length)
  if(!keep.length)throw Error('Nothing kept')

  // --- Fit the layout skeleton to the mesh. ---
  const rootName=n=>n.endsWith('_l')||n.endsWith('_r')?n.slice(0,-2):n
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
    // Work in NORMALISED units.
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

  // The T-pose fit's local offsets and world matrices — the bind the
  // authored mesh rests in, snapshotted BEFORE the pack builder droops
  // anything (§4b.4).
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

  // --- The skinning segments: the same bone set the alexross route binds
  // — each maps a body region to ONE layout joint, endpoints in the
  // T-pose bind. Fingers, twists, eye/jaw and the _end leaves carry
  // nothing (this rip welds the hands into its arm geometry). ---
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
    return {bone:a,A:[A.x,A.y,A.z],B:[B.x,B.y,B.z]}
  })

  return {V,UV,keep:faces,mats,VT,cx,cz,s,low,high,minY,meshReach,
    landmarks:{crotchY,shoulderY,neckY},
    base,oldLocal,oldWorld,segList,tree,names,cutCape}
}
