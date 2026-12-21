// Build a native character pack from a standard .glb character source.
//
//   node scripts/native-from-gltf.mjs <source.glb> <id>
//
// Written for the Miles rescue: the Fortnite Miles skin (arms-out A-pose,
// 177 Epic joints, clean weights). The recipe is Gwen's (NATIVE-MODELS.md)
// with one new step in front: the mesh is UNPOSED onto the game's own
// layout tree through the source's own skin — each vertex rides its mapped
// joints from the source rest frame to the layout rest frame — so an
// A-pose source lands on the standard skeleton with its natural pose kept
// (the motion system's poses are tuned around that rest). Three repairs
// this source forced: the wing cut's reach test only ever touches
// accessory-weighted geometry — bare hands survive it; corrupt rest
// frames (the whole hand chain reads 2.3 m off) keep their vertices in
// place instead of trusting the frames; and the standard leg chain
// overstretches his real proportions, so the leg joints reseat to the
// source's own lengths (same names, his metres, feet planted). The hand
// NODES reseat onto the measured mesh (arm chain, hand, ball/toe — the
// leg chain already did), so every pivot sits where the body is and no
// blended weight shears under motion, while the natural bake stays.
//
// The source weights are used ONLY for the unpose; the pack's weights are
// the same source weights folded onto the mapped layout joints — Epic's
// weights are hand-quality, so remapping beats any auto-weighting.
import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {Document,NodeIO,Logger} from '@gltf-transform/core'
import {ALL_EXTENSIONS} from '@gltf-transform/extensions'
import {prune,dedup,unpartition,meshopt} from '@gltf-transform/functions'
import {MeshoptEncoder,MeshoptDecoder} from 'meshoptimizer'
import sharp from 'sharp'
import * as T from 'three'
import {tree,names} from '../src/crowd/rig-layout.js'

const [SRC,ID]=process.argv.slice(2)
if(!SRC||!ID)throw Error('usage: native-from-gltf.mjs <source.glb> <id>')

// --- Read the source. ---
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS)
const srcDoc=await io.readBinary(new Uint8Array(await readFile(SRC)))
const srcRoot=srcDoc.getRoot()
const skin=srcRoot.listSkins()[0]
if(!skin)throw Error('The source has no skin')
const joints=skin.listJoints()
// Rest frames from the RAW descriptor forest (authoritative, upright):
// this file's inverse binds are a botched export — some rows sit in a
// -90°-rotated frame — so nothing here trusts them. The vertices are
// plain posed geometry, and the node rest worlds are the frames that
// match what the viewer shows.
const buf=await readFile(SRC)
const jsonLen=buf.readUInt32LE(12)
const rawJson=JSON.parse(buf.subarray(20,20+jsonLen).toString())
const rawJoints=rawJson.skins[0].joints
if(rawJoints.length!==joints.length)throw Error('Skin joint count mismatch')
const rawName=i=>rawJson.nodes[i].name
joints.forEach((j,i)=>{
  if(rawName(rawJoints[i])!==j.getName())throw Error('Joint order disagrees at '+i+
    ': raw '+rawName(rawJoints[i])+' vs list '+j.getName())
})
const rawWorld=[],rawParent=[]
{
  for(let i=0;i<rawJson.nodes.length;i++)
    for(const c of rawJson.nodes[i].children??[])rawParent[c]=i
  const M=i=>{
    if(rawWorld[i])return rawWorld[i]
    const nd=rawJson.nodes[i]
    const m=new T.Matrix4().compose(
      new T.Vector3(...(nd.translation??[0,0,0])),
      new T.Quaternion(...(nd.rotation??[0,0,0,1])),
      new T.Vector3(...(nd.scale??[1,1,1])))
    if(rawParent[i]!==undefined)m.premultiply(M(rawParent[i]))
    rawWorld[i]=m.clone()
    return m
  }
  for(let i=0;i<rawJson.nodes.length;i++)M(i)
}
const B=rawJoints.map(i=>rawWorld[i])
console.log('source:',joints.length,'joints,',srcRoot.listMeshes().length,'meshes')
console.log('rest audit: pelvis',
  new T.Vector3().setFromMatrixPosition(B[2]).toArray().map(x=>+x.toFixed(2)).join(','),
  ' head',
  new T.Vector3().setFromMatrixPosition(B[joints.findIndex(j=>j.getName().replace(/_\d+$/,'').toLowerCase()==='head')])
    .toArray().map(x=>+x.toFixed(2)).join(','))
{
  const hipY=new T.Vector3().setFromMatrixPosition(B[2]).y
  if(hipY<.5||hipY>1.2)throw Error('Pelvis height implausible: '+hipY.toFixed(2))
}

// --- Layout tree world frames (pure standard, identity turns). ---
const W={}
for(const n of names){
  const [parent,x,y,z]=tree[n]
  const p=parent?W[parent]:new T.Vector3(0,0,0)
  W[n]=p.clone().add(new T.Vector3(x,y,z))
}
// --- His own leg proportions. The standard chain (hip .95, thigh .42,
// shin .42) is a fraction longer than this source's real legs (.924 /
// .389 / .425); riding the mesh onto it stretched the thighs 8% and sank
// the feet below the ground — the legs read long. Measure the source's
// actual chain and reseat the layout's leg joints before any unpose: the
// same joint names, his lengths, feet planted at the ground. Arms and
// spine stay standard. ---
{
  const strip={}
  rawJoints.forEach(ni=>{
    const raw=rawJson.nodes[ni].name||''
    const key=raw.replace(/_\d+$/,'').toLowerCase()
    const prev=strip[key]
    if(!prev||raw.length<prev.raw.length)strip[key]={raw,ni}
  })
  const wOf=k=>strip[k]
    ?new T.Vector3().setFromMatrixPosition(rawWorld[strip[k].ni]):null
  const pelvis=wOf('pelvis'),thigh=wOf('thigh_l'),calf=wOf('calf_l'),
    foot=wOf('foot_l'),ball=wOf('ball_l'),
    thighTwist=wOf('thigh_twist_01_l'),calfTwist=wOf('calf_twist_01_l')
  const drop=thigh&&pelvis?thigh.y-pelvis.y:null
  const upLeg=thigh&&calf?thigh.distanceTo(calf):null
  const loLeg=calf&&foot?calf.distanceTo(foot):null
  const sane=v=>v!==null&&isFinite(v)
  if(sane(drop)&&sane(upLeg)&&sane(loLeg)&&
    pelvis.y>.5&&pelvis.y<1.2&&drop>-.2&&drop<0&&
    upLeg>.25&&upLeg<.55&&loLeg>.25&&loLeg<.55){
    const frac=(top,joint,len)=>joint&&top?Math.max(.2,Math.min(.8,
      (top.y-joint.y)/Math.max(len,.01))):.2/.42
    const upFrac=frac(thigh,thighTwist,upLeg),loFrac=frac(calf,calfTwist,loLeg)
    W['hip'].set(0,pelvis.y,0)
    for(const s of [1,-1]){
      const S=s>0?'l':'r'
      W['upperleg_'+S].set(.09*s,pelvis.y+drop,0)
      W['upperleg_twist_'+S].set(.09*s,pelvis.y+drop-upLeg*upFrac,0)
      W['lowerleg_'+S].set(.09*s,pelvis.y+drop-upLeg,0)
      W['lowerleg_twist_'+S].set(.09*s,pelvis.y+drop-upLeg-loLeg*loFrac,0)
      W['foot_'+S].set(.09*s,pelvis.y+drop-upLeg-loLeg,0)
      W['ball_'+S].set(.09*s,pelvis.y+drop-upLeg-loLeg-.06,.13)
      W['foot_end_'+S].set(.09*s,pelvis.y+drop-upLeg-loLeg-.06,.2)
    }
    console.log('leg proportions: hip .95->'+pelvis.y.toFixed(3),
      'thigh .42->'+upLeg.toFixed(3),'shin .42->'+loLeg.toFixed(3),
      'drop .05->'+(-drop).toFixed(3))
  }else
    console.log('leg proportions: source chain implausible — standard kept')
}
const LW={}
for(const n of names)LW[n]=new T.Matrix4().makeTranslation(W[n].x,W[n].y,W[n].z)

// --- Joint map: Epic names (with _NN decorations) -> layout joints. ---
const MAP={}
const FACE=/brow|cheek|lip|nose|jaw|eye|teeth|tongue|faceattach|earpiece|fx_/
const RIGID=/cape|backpack|charm|attach/
const LIMBS=['upperarm','lowerarm','hand','thumb','index','middle','ring','pinky',
  'upperarm_twist','lowerarm_twist','upperleg','lowerleg','foot','ball']
const DEFORM={wrist_dn:'lowerarm',wrist_up:'lowerarm',elbow:'lowerarm',
  tricep:'upperarm',upperarm:'upperarm',pec:'spine_03',lat:'spine_03',
  groin:'hip',glute:'hip',knee:'lowerleg',calf:'lowerleg',thigh:'upperleg',
  forearm:'lowerarm'}
for(let i=0;i<joints.length;i++){
  const raw=joints[i].getName()
  const n=raw.replace(/_\d+$/,'')          // strip the uniqueness suffix
  const low=n.toLowerCase()
  let out=null
  if(raw==='GLTF_created_0_rootJoint'||low==='root')out='root'
  else if(low==='pelvis')out='hip'
  else if(/^spine_0[123]$/.test(low))out=low
  else if(/^spine_0[45]$/.test(low))out='spine_03'
  else if(low==='neck_01')out='neck'
  else if(low==='neck_02'||low==='head')out='head'
  else if(FACE.test(low))out='head'
  else if(RIGID.test(low))out='spine_03'
  else{
    const side=/_l$/.test(low)?'l':/_r$/.test(low)?'r':null
    if(!side)throw Error('Joint without a side and no fold rule: '+raw)
    // decoration digits also ride INSIDE the name: twist_01_l, thumb_02_l
    const baseWide=low.slice(0,-2)
    const fm=baseWide.match(/^(thumb|index|middle|ring|pinky)_(0[123])$/)
    if(fm){out=fm[1]+'_'+fm[2]+'_'+side}
    else{
    const base=baseWide.replace(/_(\d\d)$/,'')
    if(base==='clavicle')out='shoulder_'+side
    else if(base==='thigh')out='upperleg_'+side
    else if(base==='calf')out='lowerleg_'+side
    else if(base==='calf_twist')out='lowerleg_twist_'+side
    else if(base==='thigh_twist')out='upperleg_twist_'+side
    else if(LIMBS.includes(base))out=base+'_'+side
    else if(/^(thumb|index|middle|ring|pinky)_metacarpal$/.test(base))out='hand_'+side
    else if(base.startsWith('deform_')){
      let d=base.slice(7).replace(/_base$/,'')
      let target=DEFORM[d]
      while(!target&&/_(aim|in|out|bk|fr|up|dn)$/.test(d)){
        d=d.replace(/_(aim|in|out|bk|fr|up|dn)$/,'')
        target=DEFORM[d]
      }
      if(!target)throw Error('Deform joint the table misses: '+raw)
      out=target==='spine_03'||target==='hip'?target:target+'_'+side
    }
    }
  }
  if(!out)throw Error('Joint the MAP misses: '+raw)
  MAP[i]=out
}
console.log('mapped',joints.length,'joints onto',
  new Set(Object.values(MAP)).size,'layout joints')
const missing=[...new Set(Object.values(MAP))].filter(n=>!names.includes(n))
if(missing.length)throw Error('Mapped onto names the layout lacks: '+missing.join(','))

// --- Where each slot's skin really sits: per-slot vertex centroids of the
// raw mesh (dominant weight). The node rest frames of this export are
// botched — the whole hand chain reads 2.3 m off — so the mesh itself, not
// the descriptor forest, is the authority on where the character's parts
// are in the source pose. ---
const C=new Map(),Cn=new Map()
for(const mesh of srcRoot.listMeshes())
  for(const prim of mesh.listPrimitives()){
    const pIn=prim.getAttribute('POSITION').getArray()
    const jIn=prim.getAttribute('JOINTS_0').getArray()
    const wIn=prim.getAttribute('WEIGHTS_0').getArray()
    const n=prim.getAttribute('POSITION').getCount()
    for(let i=0;i<n;i++){
      let dom=-1,dw=0
      for(let k=0;k<4;k++){
        const j=jIn[i*4+k],w=wIn[i*4+k]
        if(w>dw){dw=w;dom=j}
      }
      if(dom<0||dw<.5)continue
      // twist joints split every limb segment; pool them into their base
      // slot so the measured segment is whole
      let key=MAP[dom].replace(/^(upperarm|lowerarm)_twist(_[lr])$/,'$1$2')
      const acc=C.get(key)??new T.Vector3()
      acc.x+=pIn[i*3]*dw;acc.y+=pIn[i*3+1]*dw;acc.z+=pIn[i*3+2]*dw
      C.set(key,acc);Cn.set(key,(Cn.get(key)??0)+1)
    }
  }
const centroid=k=>{
  const c=C.get(k),n=Cn.get(k)
  return c&&n>=30?c.multiplyScalar(1/n):null
}
console.log('centroid samples:',[...Cn.entries()]
  .filter(([,n])=>n>=10).map(([k,n])=>k+':'+n).slice(0,20).join(' '))

// --- The limb chains reseat their NODES onto the baked mesh — the same
// repair the legs got, completed. The game's procedural poses are deltas
// around each pack's own rest, so the mesh keeps the natural source pose
// (identity unpose for its corrupt frames). But vertices carry blended
// weights across each chain, and a pivot chain that does not follow the
// baked limbs shears those blends under any rotation — the old pack hid
// it as rubbery arms; with hands restored it reads as elongated hands,
// and the standard ball/toe offsets did it to the feet. So the arm
// pivots land on the measured arm (deltoid at the clavicle end along the
// measured axis, twists at the measured mid-segments, elbow between the
// upper- and forearm centroids, wrist at the hand), and ball/toe take
// the measured ball position. No vertex moves. ---
for(const s of ['l','r']){
  const S=s==='l'?1:-1
  const cu=centroid('upperarm_'+s),cl=centroid('lowerarm_'+s),
    ch=centroid('hand_'+s)
  const a2=cu&&cl?cu.distanceTo(cl):null,a3=cl&&ch?cl.distanceTo(ch):null
  const dir12=cu&&cl?cl.clone().sub(cu).normalize():null
  const armOK=cu&&cl&&ch&&a2>.1&&a2<.45&&a3>.08&&a3<.4&&
    S*dir12.x>.1&&dir12.y<0
  const handStd=W['hand_'+s]
  if(armOK&&ch.distanceTo(handStd)<.9&&S*ch.x<S*handStd.x&&ch.y<handStd.y){
    const sh=W['shoulder_'+s],dir23=ch.clone().sub(cl).normalize()
    W['upperarm_'+s].set(sh.x+dir12.x*.13,sh.y+dir12.y*.13,sh.z+dir12.z*.13)
    W['upperarm_twist_'+s].copy(cu)
    W['lowerarm_'+s].copy(cu).add(cl).multiplyScalar(.5)
    W['lowerarm_twist_'+s].copy(cl).addScaledVector(dir23,a3*.48)
    W['hand_'+s].copy(ch)
    const d=ch.clone().sub(handStd)
    for(const f of ['thumb','index','middle','ring','pinky'])
      for(const p of ['_01','_02','_03','_end']){
        const w=W[f+p+'_'+s];if(w)w.add(d)
      }
    console.log('arm reseat',s+': elbow',W['lowerarm_'+s].toArray().map(x=>+x.toFixed(2)).join(','),
      'hand',ch.toArray().map(x=>+x.toFixed(2)).join(','))
  }else if(ch&&ch.distanceTo(handStd)<.9&&S*ch.x<S*handStd.x&&ch.y<handStd.y){
    // arm centroids implausible but the hand measured — reseat the hand
    // alone so at least the wrist pivots at the true hand
    const d=ch.clone().sub(handStd)
    W['hand_'+s].copy(ch)
    for(const f of ['thumb','index','middle','ring','pinky'])
      for(const p of ['_01','_02','_03','_end']){
        const w=W[f+p+'_'+s];if(w)w.add(d)
      }
    console.log('arm reseat',s+': arm centroids implausible — hand node only,',
      'at',ch.toArray().map(x=>+x.toFixed(2)).join(','))
  }else
    console.log('arm reseat',s+': centroids',cu?'-':'upperarm',cl?'-':'lowerarm',
      ch?'-':'hand','missing or implausible — standard kept')
  // ball/toe: the measured ball of the foot, not the standard offsets
  const fb=centroid('ball_'+s),f=W['foot_'+s]
  if(fb&&fb.distanceTo(f)<.45&&fb.y<f.y){
    const toe=fb.clone().sub(f).normalize()
    W['ball_'+s].copy(fb)
    W['foot_end_'+s].copy(fb).addScaledVector(toe,.07)
    console.log('foot reseat',s+': ball',fb.toArray().map(x=>+x.toFixed(2)).join(','))
  }else
    console.log('foot reseat',s+': ball centroid missing or implausible — standard kept')
}
// the reseat moved nodes after LW was built — refresh the layout frames
for(const n of names)LW[n].makeTranslation(W[n].x,W[n].y,W[n].z)

// --- Unpose matrices: source rest frame -> layout rest frame. ---
// Vertices blend weights across each chain, so a neighbour's unpose
// drags every mixed vertex by weight x translation: the feet tore
// because foot verts carry calf-twist weight against their own identity
// frames — half a pose left, half stayed, and the soles ripped into
// flaps. So the whole leg chain stays identity outright (the mesh is
// authored where it should be, the pivots are reseated onto it), and
// any other slot whose frame displaces further than a third of a hand
// also stays put — no blend anywhere can pull more than a couple of
// centimetres. That keeps the bake in the natural source pose the
// motion system was tuned against.
const LEGSLOT=/^(upperleg|lowerleg|foot|ball)(_|$)/
const U=joints.map((_,i)=>{
  if(LEGSLOT.test(MAP[i]))return new T.Matrix4()
  const rest=rawWorld[rawJoints[i]]
  const u=LW[MAP[i]].clone().multiply(rest.clone().invert())
  if(Math.hypot(u.elements[12],u.elements[13],u.elements[14])>=.12)
    return new T.Matrix4()
  return u
})
{
  let mag=0,who=''
  U.forEach((u,i)=>{
    const m=Math.hypot(u.elements[12],u.elements[13],u.elements[14])
    if(m>mag){mag=m;who=joints[i].getName()}
  })
  console.log('max unpose translation',mag.toFixed(2),'on',who)
  if(mag>1)throw Error('An unpose frame is implausibly far: '+who)
}
// Calibration: a joint whose unpose displaces its own vertices further than
// a hand's width carries a frame this file never honoured (flipped or
// foreign rotation) — identity for those, same as the far-translation case.
{
  const samples=joints.map(()=>[])
  for(const mesh of srcRoot.listMeshes())
    for(const prim of mesh.listPrimitives()){
      const pIn=prim.getAttribute('POSITION').getArray()
      const jIn=prim.getAttribute('JOINTS_0').getArray()
      const wIn=prim.getAttribute('WEIGHTS_0').getArray()
      const n=prim.getAttribute('POSITION').getCount()
      for(let i=0;i<n;i++)
        for(let k=0;k<4;k++){
          const j=jIn[i*4+k],w=wIn[i*4+k]
          if(!w||samples[j].length>=40)continue
          const u=U[j]
          const x=pIn[i*3],y=pIn[i*3+1],z=pIn[i*3+2]
          const dx=u.elements[0]*x+u.elements[4]*y+u.elements[8]*z+u.elements[12]-x
          const dy=u.elements[1]*x+u.elements[5]*y+u.elements[9]*z+u.elements[13]-y
          const dz=u.elements[2]*x+u.elements[6]*y+u.elements[10]*z+u.elements[14]-z
          samples[j].push(w*Math.hypot(dx,dy,dz))
        }
    }
  let fixed=0
  joints.forEach((j,i)=>{
    const s=samples[i]
    if(!s.length)return
    s.sort((a,b)=>a-b)
    if(s[s.length>>1]>.3){U[i]=new T.Matrix4();fixed++}
  })
  console.log('calibrated: identity for',fixed,'joints whose frames displace their own verts')
}
// Facing audit: the layout faces +Z (mouth at z+.09) with left at +X.
const jname=j=>j.getName().replace(/_\d+$/,'').toLowerCase()
const eyeI=joints.findIndex(j=>/eye/.test(jname(j))&&!/lid|brow|trail/.test(jname(j)))
const ballLI=joints.findIndex(j=>jname(j)==='ball_l'),ballRI=joints.findIndex(j=>jname(j)==='ball_r')
const eyeP=eyeI>=0?new T.Vector3().setFromMatrixPosition(B[eyeI]):null
console.log('facing: eye z',(eyeP?.z??0).toFixed(3),
  'ball_l x',new T.Vector3().setFromMatrixPosition(B[ballLI]).x.toFixed(3),
  'ball_r x',new T.Vector3().setFromMatrixPosition(B[ballRI]).x.toFixed(3))

// --- Unpose every prim: positions, normals, folded top-4 weights. ---
// The flight suit's web glider (cape/attach/backpack-jointed geometry) is
// floating webbing, not body: its verts split across accessory joints whose
// rest rotations disagree, and no frame keeps it coherent — the old
// pipeline cut the same web-cape for the same reason. Faces weighted
// dominantly to those joints are dropped here.
const wingJoint=joints.map((j,i)=>
  /cape|backpack|charm|attach/i.test(j.getName()))
let wingFaces=0,allFaces=0
const WING_X=.45   // how far accessory-weighted geometry (the flight
                   // glider's webbing) may span before it is cut; bare
                   // body vertices are never cut by reach
const prims=[]
for(const mesh of srcRoot.listMeshes())
  for(const prim of mesh.listPrimitives()){
    const pos=prim.getAttribute('POSITION'),nrm=prim.getAttribute('NORMAL'),
      uv=prim.getAttribute('TEXCOORD_0')
    const J=prim.getAttribute('JOINTS_0'),Wt=prim.getAttribute('WEIGHTS_0')
    const n=pos.getCount()
    const pIn=pos.getArray(),nIn=nrm?nrm.getArray():null,uIn=uv.getArray()
    const jIn=J.getArray(),wIn=Wt.getArray()
    const wingish=new Uint8Array(n)
    for(let i=0;i<n;i++){
      const acc=(wingJoint[jIn[i*4]]?wIn[i*4]:0)+(wingJoint[jIn[i*4+1]]?wIn[i*4+1]:0)+
        (wingJoint[jIn[i*4+2]]?wIn[i*4+2]:0)+(wingJoint[jIn[i*4+3]]?wIn[i*4+3]:0)
      // The reach test only ever cuts accessory-weighted geometry: an
      // A-pose may angle the arms out, so bare hands span past ±0.45 and
      // a bare geometric cut took both hands with the webbing.
      wingish[i]=acc>=.3||(acc>0&&Math.abs(pIn[i*3])>WING_X)?1:0
    }
    const srcIdx=prim.getIndices().getArray()
    const keepIdx=[]
    for(let t=0;t<srcIdx.length;t+=3){
      allFaces++
      if(wingish[srcIdx[t]]||wingish[srcIdx[t+1]]||wingish[srcIdx[t+2]]){
        wingFaces++
        continue
      }
      keepIdx.push(srcIdx[t],srcIdx[t+1],srcIdx[t+2])
    }
    const P=new Float32Array(n*3),N=new Float32Array(n*3),UV=new Float32Array(n*2)
    const wOut=new Array(n)
    const v=new T.Vector3(),nv=new T.Vector3(),acc=new Map()
    for(let i=0;i<n;i++){
      acc.clear()
      for(let k=0;k<4;k++){
        const j=jIn[i*4+k],w=wIn[i*4+k]
        if(!w)continue
        const key=MAP[j]
        acc.set(key,(acc.get(key)??0)+w)
      }
      const top=[...acc.entries()].sort((a,b)=>b[1]-a[1]).slice(0,4)
      let sum=0;for(const [,w] of top)sum+=w
      wOut[i]=top.map(([nm,w])=>[names.indexOf(nm),w/sum])
      v.set(pIn[i*3],pIn[i*3+1],pIn[i*3+2]);nv.set(0,0,0)
      let px=0,py=0,pz=0,nx=0,ny=0,nz2=0
      for(let k=0;k<4;k++){
        const j=jIn[i*4+k],w=wIn[i*4+k]
        if(!w)continue
        const u=U[j]
        px+=(u.elements[0]*pIn[i*3]+u.elements[4]*pIn[i*3+1]+u.elements[8]*pIn[i*3+2]+u.elements[12])*w
        py+=(u.elements[1]*pIn[i*3]+u.elements[5]*pIn[i*3+1]+u.elements[9]*pIn[i*3+2]+u.elements[13])*w
        pz+=(u.elements[2]*pIn[i*3]+u.elements[6]*pIn[i*3+1]+u.elements[10]*pIn[i*3+2]+u.elements[14])*w
        if(nIn){
          nx+=(u.elements[0]*nIn[i*3]+u.elements[4]*nIn[i*3+1]+u.elements[8]*nIn[i*3+2])*w
          ny+=(u.elements[1]*nIn[i*3]+u.elements[5]*nIn[i*3+1]+u.elements[9]*nIn[i*3+2])*w
          nz2+=(u.elements[2]*nIn[i*3]+u.elements[6]*nIn[i*3+1]+u.elements[10]*nIn[i*3+2])*w
        }
      }
      P[i*3]=px;P[i*3+1]=py;P[i*3+2]=pz
      let nl=Math.hypot(nx,ny,nz2)||1
      N[i*3]=nx/nl;N[i*3+1]=ny/nl;N[i*3+2]=nz2/nl
      UV[i*2]=uIn[i*2];UV[i*2+1]=uIn[i*2+1]
    }
    const idx=keepIdx
    prims.push({P,N,UV,IX:idx,wOut,mat:prim.getMaterial()?.getName()??'default',
      count:n})
    console.log('prim',mesh.getName(),n+' verts',idx.length+' idx',
      'mat',prim.getMaterial()?.getName())
  }
console.log('wing cut:',wingFaces,'faces of',allFaces)

// --- Unposed bounds audit: the mesh must sit on the standard body. ---
{
  let mn=[1e9,1e9,1e9],mx=[-1e9,-1e9,-1e9]
  for(const pr of prims)for(let i=0;i<pr.count;i++)
    for(let k=0;k<3;k++){
      const v=pr.P[i*3+k]
      mn[k]=Math.min(mn[k],v);mx[k]=Math.max(mx[k],v)
    }
  console.log('unposed bbox',mn.map(x=>x.toFixed(2)).join(','),
    '->',mx.map(x=>x.toFixed(2)).join(','))
  if(mn[1]<-.25||mx[1]>2.2||Math.abs(mn[0])>1.1)throw Error('Unposed bounds implausible')
}

// --- Atlas: one texture region per material. --- Power-of-two (2048×512,
// four 512 strips, three used): the game's sampler mips the texture, and a
// non-POT atlas renders black on strict pipelines.
const mats=[...new Set(prims.map(p=>p.mat))]
const regionOf=m=>mats.indexOf(m)
console.log('materials:',mats.join(' | '))
// The source wires textures through the legacy KHR_materials_pbrSpecular-
// Glossiness extension, which gltf-transform ignores — pull the diffuse
// images straight out of the raw GLB chunks instead.
const rawTexOf=matName=>{
  const mi=rawJson.materials.findIndex(m=>m.name===matName)
  const ext=mi>=0&&rawJson.materials[mi].extensions?.KHR_materials_pbrSpecularGlossiness
  const ti=ext?.diffuseTexture?.index??ext?.specularGlossinessTexture?.index
  if(ti===undefined)return null
  const img=rawJson.images[rawJson.textures[ti].source]
  const bv=rawJson.bufferViews[img.bufferView]
  const binStart=20+jsonLen+8
  return buf.subarray(binStart+bv.byteOffset,binStart+bv.byteOffset+bv.byteLength)
}
const tiles=[]
for(const m of mats){
  const bytes=rawTexOf(m)
  if(bytes){
    console.log('tile',m,bytes.length+' B')
    tiles.push(sharp(Buffer.from(bytes)).resize(512,512,{fit:'fill'}).png().toBuffer())
  }else{
    console.log('tile',m,'no diffuse texture — flat filler')
    tiles.push(sharp({create:{width:512,height:512,channels:3,background:'#202020'}}).png().toBuffer())
  }
}
const tileBufs=await Promise.all(tiles)
const atlas=await sharp({create:{width:2048,height:512,channels:3,background:'#000'}})
  .composite(tileBufs.map((b,i)=>({input:b,left:512*i,top:0})))
  .jpeg({quality:92,mozjpeg:true,chromaSubsampling:'4:4:4'}).toBuffer()
// UV remap into the region strips.
for(const pr of prims){
  const base=regionOf(pr.mat)
  for(let i=0;i<pr.count;i++)pr.UV[i*2]=(pr.UV[i*2]+base)/4
}

// --- Unweld: one mesh vertex per (position, normal, uv) corner. ---
const P=[],N=[],UV=[],IX=[],wOf=[]
const slotOf=new Map()
for(const pr of prims){
  const off=P.length/3
  const key=(i)=>pr.P[i*3].toFixed(5)+','+pr.P[i*3+1].toFixed(5)+','+pr.P[i*3+2].toFixed(5)
    +'|'+pr.N[i*3].toFixed(3)+','+pr.N[i*3+1].toFixed(3)+','+pr.N[i*3+2].toFixed(3)
    +'|'+pr.UV[i*2].toFixed(4)+','+pr.UV[i*2+1].toFixed(4)
  for(let t=0;t<pr.IX.length;t++){
    const i=pr.IX[t]
    let slot=slotOf.get(key(i))
    if(slot===undefined){
      slot=P.length/3
      slotOf.set(key(i),slot)
      P.push(pr.P[i*3],pr.P[i*3+1],pr.P[i*3+2])
      N.push(pr.N[i*3],pr.N[i*3+1],pr.N[i*3+2])
      UV.push(pr.UV[i*2],pr.UV[i*2+1])
      wOf.push(pr.wOut[i])
    }
    IX.push(slot)
  }
}
const count=P.length/3
console.log('unwelded ->',count,'mesh vertices')

// --- Assemble the pack document (Gwen's recipe verbatim). ---
const newIdx=new Uint16Array(count*4),newWt=new Float32Array(count*4)
let lost=0
for(let v=0;v<count;v++){
  const top=wOf[v]
  let sum=0;for(const [,w] of top)sum+=w
  for(let k=0;k<4;k++){
    newIdx[v*4+k]=k<top.length?top[k][0]:0
    newWt[v*4+k]=k<top.length?top[k][1]/sum:0
  }
  const s=newWt[v*4]+newWt[v*4+1]+newWt[v*4+2]+newWt[v*4+3]
  if(Math.abs(s-1)>.01)lost++
}
if(lost)throw Error(lost+' vertices lost weight in the rebind')
const slots=new Set(newIdx)
console.log('reweighted',count,'vertices; slots now',slots.size,'of',names.length)
if(Math.max(...newIdx)>=names.length)throw Error('A slot index is out of range')
console.log('slots:',[...slots].map(i=>names[i]).join(' '))

await Promise.all([MeshoptEncoder.ready,MeshoptDecoder.ready])
const doc=new Document()
const root=doc.getRoot()
const buffer=doc.createBuffer('data')
const accPos=doc.createAccessor('pos').setType('VEC3').setArray(new Float32Array(P)).setBuffer(buffer)
const accNrm=doc.createAccessor('nrm').setType('VEC3').setArray(new Float32Array(N)).setBuffer(buffer)
const accUv=doc.createAccessor('uv').setType('VEC2').setArray(new Float32Array(UV)).setBuffer(buffer)
const accIdx=doc.createAccessor('idx').setType('SCALAR')
  .setArray(count<65536?new Uint16Array(IX):new Uint32Array(IX)).setBuffer(buffer)
const material=doc.createMaterial('suit')
const tex=doc.createTexture('suit').setImage(atlas).setMimeType('image/jpeg')
material.setBaseColorTexture(tex).setBaseColorFactor([1,1,1,1])
const idxNew=doc.createAccessor('joints').setType('VEC4').setArray(newIdx).setBuffer(buffer)
const wtNew=doc.createAccessor('weights').setType('VEC4').setArray(newWt).setBuffer(buffer)
const mesh=doc.createMesh(ID).addPrimitive(
  doc.createPrimitive().setAttribute('POSITION',accPos)
    .setAttribute('NORMAL',accNrm).setAttribute('TEXCOORD_0',accUv)
    .setAttribute('JOINTS_0',idxNew).setAttribute('WEIGHTS_0',wtNew)
    .setIndices(accIdx).setMaterial(material).setMode(4))
const local={}
for(const name of names){
  const [parent]=tree[name]
  local[name]=W[name].clone()
  if(parent)local[name].sub(W[parent])
}
const order=names.slice()
const nodes={}
for(const name of order){
  const n=doc.createNode(name)
  n.setTranslation([local[name].x,local[name].y,local[name].z])
  nodes[name]=n
}
for(const name of order){
  const [parent]=tree[name]
  if(parent)nodes[parent].addChild(nodes[name])
}
const newWorld=order.map(name=>{
  const chain=[];let c=name
  while(c){chain.unshift(c);c=tree[c][0]}
  const m=new T.Matrix4().identity()
  for(const b of chain)m.multiply(new T.Matrix4().makeTranslation(local[b].x,local[b].y,local[b].z))
  return m
})
const ibmOut=new Float32Array(order.length*16)
order.forEach((name,i)=>newWorld[i].clone().invert().toArray(ibmOut,i*16))
const ibmNew=doc.createAccessor('binds').setType('MAT4').setArray(ibmOut).setBuffer(buffer)
const skinNew=doc.createSkin('rig').setInverseBindMatrices(ibmNew)
for(const name of order)skinNew.addJoint(nodes[name])
const scene=doc.createScene(ID)
scene.addChild(nodes.root)
scene.addChild(doc.createNode(ID+'-body').setMesh(mesh).setSkin(skinNew))
doc.setLogger(new Logger(Logger.Verbosity.ERROR))
await doc.transform(prune(),dedup(),unpartition(),
  meshopt({encoder:MeshoptEncoder,level:'high',quantizePosition:16,quantizeNormal:12,quantizeTexcoord:15}))
scene.addChild(doc.createNode('native-person'))
const outIo=new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({'meshopt.encoder':MeshoptEncoder,'meshopt.decoder':MeshoptDecoder})
const bytes=Buffer.from(await outIo.writeBinary(doc))
const end=20+bytes.readUInt32LE(12)
const descriptor=JSON.parse(bytes.subarray(20,end).toString())
const bin=bytes.subarray(end+8)
if(descriptor.meshes.length!==1||descriptor.skins?.length!==1||
  descriptor.animations?.length)throw Error('Unexpected native pack')
if(!descriptor.nodes.some(n=>n.name==='native-person'))throw Error('No marker node')
const jnOut=descriptor.skins[0].joints.map(i=>descriptor.nodes[i].name)
if(jnOut.length!==order.length||!jnOut.includes('hip'))throw Error('Unexpected joints')
const index=Buffer.from(JSON.stringify({paintings:[],descriptor}))
const header=Buffer.alloc(4)
header.writeUInt32LE(index.length)
const pack=Buffer.concat([header,index,bin])
await mkdir('out/people',{recursive:true})
await writeFile('out/people/'+ID+'.bin',pack)
console.log('Native',ID,'pack',Math.round(pack.length/1024)+' KiB,',
  jnOut.length,'joints, no clips, marker node set')
