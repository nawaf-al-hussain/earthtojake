// The fit stage of the Alex Ross native pipeline, shared by the two
// consumers that must agree on it:
//
//   scripts/alexross-bonedry.mjs — binds the mesh with BoneDry's geodesic
//     voxel skinning against these segments (the weight source);
//   scripts/alexross-native.mjs  — packs the game binary and must see the
//     same vertex order and the same bind the weights were computed for.
//
// One stage, two readers, so the weights and the pack can never drift
// apart: both import this file instead of carrying private copies.
//
// Stage contents (docs/NATIVE-MODELS.md §4b):
//   - OBJ parse: the Spider-Man (Alex Ross) playable suit from Spider-Man:
//     The Movie (Xbox, 2002), a STATIC OBJ mesh with no skeleton, two
//     materials ('head' 512², 'legs' 512²) whose textures are island
//     atlases, not body parts. The mesh's four connected components —
//     torso+head, legs, forearm_l, forearm_r — are engine-welded skin
//     islands, kept whole;
//   - nothing dropped: every face is body geometry, dropping any punches
//     holes;
//   - the layout skeleton is FIT to the mesh's own landmarks (crotch =
//     central-gap fraction per Y band, shoulders = widest band above the
//     crotch, neck just under the arm line), piecewise: legs to the
//     crotch, torso to the neck, head to the top, arms to the mesh's own
//     reach;
//   - the returned bind is the T-POSE fit (pre-droop): the mesh rests in
//     exactly this bind, which is the bind the skinning weights must be
//     computed against. The droop that relaxes the arms is authored later
//     by the pack builder (§4b.4), as a bind-to-bind blend weighted by
//     these same weights.
import {readFile} from 'node:fs/promises'
import * as T from 'three'
import {tree,names} from '../../src/crowd/rig-layout.js'

const BASE='/home/z/my-project/earthtojake/extracted/alexross'
const OBJ=BASE+'/Alex Ross Spider Man.obj'
// This rip's OBJ V runs bottom-up per the OBJ spec (verified offline: the
// mask-front and chest-front vertices sample the red webbing/emblem only
// under the standard row=(1-v)H interpretation — the v-down reading gives
// navy), so glTF's top-down V needs the flip; Miles's rip was exported
// pre-flipped, this one is not.
export const FLIP_V=true
// The uv remap keys on the material: head's texture in the atlas's left
// half, legs' in the right.
const REGION={head:0,legs:.5}
export const remap=(mat,u,v)=>{
  const base=REGION[mat]??0
  return [base+u*.5,FLIP_V?1-v:v]
}

export async function fitAlexross(){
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

  // --- The layout tree's joints in WORLD terms: local offsets accumulated
  // down the chain (the tree stores per-parent offsets, metres, identity
  // turns). ---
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
  // authored mesh rests in. The pack builder snapshots these BEFORE it
  // droops anything (§4b.4).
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

  // --- The skinning segments: each maps a body region to ONE layout joint
  // (the joint whose rotation moves it), endpoints in the T-pose bind.
  // This is exactly the bone set the weights are computed over — 22 bones:
  // the spine/head chain, and per side the arm and leg chains. Fingers,
  // twists, eye/jaw and the _end leaves carry nothing (the fingers are
  // welded into the forearm islands on this rip; the twists carry the same
  // frames as their parents at bind). ---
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

  return {V,UV,keep,mats,VT,s,cx,cz,low,high,meshReach,
    landmarks:{crotchY,shoulderY,neckY},
    base,oldLocal,oldWorld,segList,tree,names}
}
