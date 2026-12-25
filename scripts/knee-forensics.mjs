// §5 knee forensics — native people line (task/native-variants).
//
// The question this script answers, with measurements and not adjectives:
//   1. At the failing swing frame, do the skeleton's segment spacings
//      (hip->knee->ankle, shoulder->elbow->wrist) drift off the pack's own
//      bind rest lengths — i.e. is the "torn knee" claim real, and where?
//      movement() drives bones by world-goal rotations, but it also writes
//      a few bone POSITIONS (hip press, toe pivot restore, transition
//      blends) — the only places a skeleton-level segment increment can
//      come from. Every bone's local position drift vs its bind local is
//      therefore dumped as well.
//   2. How much does the MESH tear at that frame, region by region
//      (knee / elbow / wrist / shoulder edges crossing weight boundaries,
//      plus the same-bone edges the stretch audit counts)?
//   3. The RIGID COUNTERFACTUAL: the identical animation run on the same
//      skeleton with the translation-only bind frames replaced by the
//      analytic per-segment Z rotations the droop spec implies
//      (DROPE={UP:7.7,FORE:33.2,HAND:31.2}; planar construction, axis || Z
//      asserted), the mesh carried by the composite per-bone rotation
//      (rigid, joint positions untouched). If the deltas vanish here, the
//      translation-only repose owns them; if they persist unchanged, they
//      live elsewhere (weights/animation).
//   4. A ground-mode control run reproduces the committed stretch audit's
//      REAL movement() ground number, so the harness is provably the same
//      recipe the repo already trusts.
//
// Usage: node scripts/knee-forensics.mjs <id> [more ids...]
import {readFile} from 'node:fs/promises'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {MeshoptDecoder} from 'meshoptimizer/decoder'
import * as T from 'three'
import {movement} from '../src/player/movement.js'

await MeshoptDecoder.ready

const DROPE={UP:7.7,FORE:33.2,HAND:31.2},RADD=Math.PI/180
// [parentJoint, childJoint, expected droop label] — the segments §5 measures.
const SEGS=[
  ['root','hip','ROOT'],['hip','spine_01','ROOT'],
  ['shoulder_l','upperarm_l','UP'],['upperarm_l','lowerarm_l','FORE'],
  ['lowerarm_l','hand_l','HAND'],
  ['shoulder_r','upperarm_r','UP'],['upperarm_r','lowerarm_r','FORE'],
  ['lowerarm_r','hand_r','HAND'],
  ['upperleg_l','lowerleg_l','LEG'],['lowerleg_l','foot_l','LEG'],
  ['foot_l','ball_l','LEG'],
  ['upperleg_r','lowerleg_r','LEG'],['lowerleg_r','foot_r','LEG'],
  ['foot_r','ball_r','LEG'],
]

function loadPack(id){
  return new Promise(async (res,rej)=>{
    const pack=await readFile('out/people/'+id+'.bin')
    const nl=pack.readUInt32LE(0)
    const {descriptor}=JSON.parse(pack.subarray(4,4+nl).toString())
    delete descriptor.images
    delete descriptor.textures
    for(const m of descriptor.materials??[])delete m.pbrMetallicRoughness?.baseColorTexture
    const bin=pack.subarray(4+nl)
    const jsonStr=Buffer.from(JSON.stringify(descriptor))
    const jp=Buffer.concat([jsonStr,Buffer.alloc((4-jsonStr.length%4)%4,0x20)])
    const bp=Buffer.concat([bin,Buffer.alloc((4-bin.length%4)%4)])
    const total=12+8+jp.length+8+bp.length
    const glb=Buffer.alloc(total)
    glb.write('glTF',0,'ascii');glb.writeUInt32LE(2,4);glb.writeUInt32LE(total,8)
    glb.writeUInt32LE(jp.length,12);glb.write('JSON',16,'ascii');jp.copy(glb,20)
    const off=20+jp.length
    glb.writeUInt32LE(bp.length,off);glb.write('BIN\0',off+4,'ascii');bp.copy(glb,off+8)
    new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parse(
      glb.buffer.slice(glb.byteOffset,glb.byteOffset+glb.byteLength),'',
      gltf=>{
        const mesh=gltf.scene.getObjectByProperty('isSkinnedMesh',true)
        if(!mesh)return rej(Error(id+': no SkinnedMesh'))
        const pa=mesh.geometry.attributes.position
        if(pa.normalized){
          const n=pa.count,out=new Float32Array(n*3),v=new T.Vector3()
          for(let i=0;i<n;i++){
            v.set(pa.getX(i),pa.getY(i),pa.getZ(i)).applyMatrix4(mesh.bindMatrix)
            out[i*3]=v.x;out[i*3+1]=v.y;out[i*3+2]=v.z
          }
          mesh.geometry.setAttribute('position',new T.BufferAttribute(out,3))
        }
        res({id,mesh,skeleton:mesh.skeleton,bones:mesh.skeleton.bones,
          count:mesh.geometry.attributes.position.count})
      },rej)
  })
}

const u=v=>({value:v})

// Per-bone rotation (about +Z, degrees, signed by side) the droop spec
// implies: every arm-chain bone's frame turns from its bind segment to the
// next. Planarity (d.z ~ 0) is asserted — the droop plane construction
// makes the shortest arc a pure Z rotation.
function rigidRotations(P,bindPos){
  const idxOf=new Map(P.bones.map((b,i)=>[b.name,i]))
  const kids={}
  for(const b of P.bones)if(b.parent&&idxOf.has(b.parent.name))
    (kids[b.parent.name]??=[]).push(b.name)
  const isArm=n=>/(upperarm|lowerarm|hand|thumb|index|middle|ring|pinky)/.test(n)
  const degZ={},meta={}
  for(const [n,i] of idxOf){
    if(!isArm(n)){degZ[i]=0;meta[n]={deg:0};continue}
    const kid=(kids[n]||[])[0]
    const [from,to]=kid!==undefined
      ?[bindPos[n],bindPos[kid]]
      :[bindPos[P.bones[i].parent.name],bindPos[n]]
    const d=new T.Vector3().subVectors(to,from)
    if(d.length()<1e-6||Math.abs(d.z)>1e-4){degZ[i]=0;meta[n]={deg:0,planarity:d.z};continue}
    const sx=n.endsWith('_l')?1:-1
    const deg=Math.atan2(-d.y,d.x*sx)/RADD   // droop magnitude, both sides
    degZ[i]=-sx*deg                          // rotation about +Z: left -deg, right +deg
    meta[n]={deg}
  }
  return {degZ,meta}
}

async function main(id){
  const P=await loadPack(id)
  const {bones,mesh,skeleton,count}=P
  const order=bones.map(b=>b.name)
  const idxOf=new Map(order.map((n,i)=>[n,i]))
  const g=mesh.geometry
  const pos=g.attributes.position.array
  const si=g.attributes.skinIndex.array
  const swA=g.attributes.skinWeight.array
  const swN=g.attributes.skinWeight.normalized
  const wt=swN?Float32Array.from(swA,w=>w/255):Float32Array.from(swA)
  const tri=g.index.array
  const dom=new Array(count)
  for(let v=0;v<count;v++){
    let bi=0,bw=-1
    for(let k=0;k<4;k++)if(wt[v*4+k]>bw){bw=wt[v*4+k];bi=si[v*4+k]}
    dom[v]=order[bi]
  }

  for(const b of bones)b.rotation.set(0,0,0)
  mesh.parent.updateMatrixWorld(true)
  const IBM=skeleton.boneInverses
  const bindWorld=IBM.map(m=>m.clone().invert())
  const bindPos={}
  for(const [n,i] of idxOf)
    bindPos[n]=new T.Vector3().setFromMatrixPosition(bindWorld[i])

  // Bind rest lengths + droop cross-check against the spec table.
  const rest={}
  console.log(`\n=== ${id} === bind rest lengths and droop audit`)
  for(const [a,b,label] of SEGS){
    const L=bindPos[a].distanceTo(bindPos[b]);rest[a+'>'+b]=L
    let note=''
    if(!['LEG','ROOT'].includes(label)){
      const sx=a.endsWith('_l')?1:-1
      const d=new T.Vector3().subVectors(bindPos[b],bindPos[a])
      const deg=Math.atan2(-d.y,d.x*sx)/RADD
      const want=DROPE[label]
      note=`droop ${deg.toFixed(2)} deg vs spec ${want} (${deg-want>=0?'+':''}${(deg-want).toFixed(2)})`
    }
    console.log(`  ${(a+'>'+b).padEnd(24)} ${(L*100).toFixed(2)} cm  ${note}`)
  }

  // --- skinning helper: LBS through an explicit IBM set ---
  const skin=(ibm,verts)=>{
    const bw=bones.map((b,i)=>new T.Matrix4().copy(b.matrixWorld).multiply(ibm[i]))
    const out=new Float32Array(count*3),tmp=new T.Vector3(),acc=new T.Vector3()
    for(let v=0;v<count;v++){
      acc.set(0,0,0)
      for(let k=0;k<4;k++){
        const w=wt[v*4+k];if(w===0)continue
        tmp.set(verts[v*3],verts[v*3+1],verts[v*3+2]).applyMatrix4(bw[si[v*4+k]])
        acc.addScaledVector(tmp,w)
      }
      out[v*3]=acc.x;out[v*3+1]=acc.y;out[v*3+2]=acc.z
    }
    return out
  }

  // --- edges and their regions ---
  const edges=[]
  for(let t=0;t<tri.length;t+=3){
    const vs=[tri[t],tri[t+1],tri[t+2]]
    for(let e=0;e<3;e++){
      const a=vs[e],b=vs[(e+1)%3]
      const pair=[dom[a],dom[b]].sort().join('|')
      let reg
      if(dom[a]===dom[b])reg='same-bone'
      else if(/upperleg.*lowerleg|lowerleg.*upperleg/.test(pair))reg='knee'
      else if(/lowerleg.*foot|foot.*lowerleg/.test(pair))reg='ankle'
      else if(/upperarm.*lowerarm|lowerarm.*upperarm/.test(pair))reg='elbow'
      else if(/lowerarm.*hand|hand.*lowerarm/.test(pair))reg='wrist'
      else if(/shoulder.*upperarm|upperarm.*shoulder/.test(pair))reg='shoulder-joint'
      else reg='other-cross'
      edges.push([a,b,reg])
    }
  }
  const restLens=verts=>{
    const r=new Float32Array(edges.length)
    edges.forEach(([a,b],i)=>{
      r[i]=Math.hypot(verts[a*3]-verts[b*3],verts[a*3+1]-verts[b*3+1],verts[a*3+2]-verts[b*3+2])
    })
    return r
  }
  const edgeStats=(out,rests)=>{
    const byRegion={}
    const ranked=[]
    let worst=0,pair='',reg=''
    edges.forEach(([a,b,r],i)=>{
      const db=rests[i];if(db<1e-6)return
      const dp=Math.hypot(out[a*3]-out[b*3],out[a*3+1]-out[b*3+1],out[a*3+2]-out[b*3+2])
      const ratio=dp/db
      if(ratio>worst){worst=ratio;pair=dom[a]+' -> '+dom[b];reg=r}
      if(ratio>1.5)ranked.push([ratio,a,b,r,db,dp])
      const s=byRegion[r]??={worst:0,n:0,over:0,sum:0}
      s.n++;s.sum+=ratio;if(ratio>s.worst)s.worst=ratio;if(ratio>1.15)s.over++
    })
    ranked.sort((x,y)=>y[0]-x[0])
    return {worst,pair,reg,byRegion,ranked:ranked.slice(0,5)}
  }
  const wstr=v=>{
    const parts=[]
    for(let k=0;k<4;k++)if(wt[v*4+k]>0)parts.push(order[si[v*4+k]]+' '+(wt[v*4+k]*100).toFixed(0)+'%')
    return parts.join(', ')
  }
  const dumpEdges=(label,es,rests,anim)=>{
    if(!es?.ranked?.length)return
    console.log(`  ${label} worst edges (ratio | bind cm -> anim cm | weights A | weights B):`)
    for(const [ratio,a,b,r,db,dp] of es.ranked)
      console.log(`    x${ratio.toFixed(2)} [${r}] ${(db*100).toFixed(1)}->${(dp*100).toFixed(1)}cm  ${wstr(a)}  |  ${wstr(b)}`)
  }

  // --- one animation run: the game's own driver, sampled ---
  const FRAMES=240,DT=1/60,MESH_EVERY=2
  function run(kind,bind,ibm,verts,rests){
    const uniforms={time:u(0),wind:u(.65),night:u(0),lit:u(1),
      look:u(new T.Vector4()),motion:u(new T.Vector4()),
      recognition:u(new T.Vector3()),flow:u(new T.Vector3()),
      curlLag:u(new T.Vector3()),damp:u(new T.Vector2(-1e4,0))}
    const feet=[new T.Vector3(),new T.Vector3()],eyes=new T.Vector3()
    const animate=movement({table:{bones,bind},root:mesh.parent,uniforms,feet,eyes})
    const bindLocal=bones.map(b=>b.position.clone())
    const anchor=new T.Vector3(2.6,17.0,-6.0),vel=new T.Vector3(6.5,0,2.2)
    const frames=[]
    for(let i=0;i<FRAMES;i++){
      const t=i*DT
      const action=kind==='ground'
        ?{mode:'ground',move:null,velocity:new T.Vector3(),windup:false,dive:false,impact:0,paused:false}
        :{mode:'swing',move:'corner',anchor,hand:1,tension:.9,
          velocity:vel,age:t,moveAge:t,impact:0,paused:false,dive:false,windup:false}
      animate(t,DT,kind==='ground'?0:6.2,i===0,action)
      mesh.parent.updateMatrixWorld(true)
      const wp={}
      for(const [n,j] of idxOf)
        wp[n]=new T.Vector3().setFromMatrixPosition(bones[j].matrixWorld)
      const segs={};let segWorst=1,segName=''
      for(const [a,b] of SEGS.map(s=>[s[0],s[1]])){
        const L=wp[a].distanceTo(wp[b]),R=rest[a+'>'+b]||L
        segs[a+'>'+b]={L,r:L/R,delta:(L-R)*100}
        if(Math.abs(L/R-1)>Math.abs(segWorst-1)){segWorst=L/R;segName=a+'>'+b}
      }
      let posDrift=0,posBone=''
      bones.forEach((b,j)=>{
        const d=b.position.distanceTo(bindLocal[j])
        if(d>posDrift){posDrift=d;posBone=b.name}
      })
      const es=(i%MESH_EVERY===0||i===FRAMES-1)?edgeStats(skin(ibm,verts),rests):null
      frames.push({t,segs,segWorst,segName,posDrift,posBone,es,
        handL:wp['hand_l'],anchorWorld:null,rootP:wp['root']})
    }
    return frames
  }

  const pick=frames=>{
    let fi=-1,fw=0
    frames.forEach((f,i)=>{if(f.es&&f.es.worst>fw){fw=f.es.worst;fi=i}})
    return fi
  }
  const report=(label,frames,fi)=>{
    const f=frames[fi]
    console.log(`\n--- ${label}: failing frame #${fi} (t=${f.t.toFixed(2)}s, worst edge x${f.es.worst.toFixed(2)} on ${f.es.pair} [${f.es.reg}]) ---`)
    console.log(`  skeleton worst segment ratio ${f.segWorst.toFixed(4)} (${f.segName}); max local position drift ${(f.posDrift*100).toFixed(2)} cm on ${f.posBone}`)
    dumpEdges(label,f.es,null,null)
    console.log('  segment                 rest cm   anim cm  delta cm   ratio')
    for(const [a,b] of SEGS.map(s=>[s[0],s[1]])){
      const s=f.segs[a+'>'+b]
      console.log(`  ${(a+'>'+b).padEnd(24)}${(rest[a+'>'+b]*100).toFixed(2).padStart(8)}${(s.L*100).toFixed(2).padStart(10)}${s.delta.toFixed(2).padStart(10)}${s.r.toFixed(4).padStart(8)}`)
    }
    console.log('  region            n    worst x   mean x   >1.15x')
    for(const [r,s] of Object.entries(f.es.byRegion))
      console.log(`  ${r.padEnd(16)}${String(s.n).padStart(5)}${s.worst.toFixed(2).padStart(10)}${(s.sum/s.n).toFixed(3).padStart(9)}${String(s.over).padStart(8)}`)
    return f
  }
  const skelWorst=frames=>{
    let s=1,si2=0
    frames.forEach((f,i)=>{if(Math.abs(f.segWorst-1)>Math.abs(s-1)){s=f.segWorst;si2=i}})
    return {s,si:si2,frame:frames[si2]}
  }
  const traj=(label,frames)=>{
    const marks=[]
    frames.forEach((f,i)=>{if(f.es&&i%24===0)marks.push(`#${i}:x${f.es.worst.toFixed(1)}`)})
    console.log(`  ${label} trajectory: ${marks.join(' ')}`)
  }
  const poseSanity=(label,frames,fi,anchor)=>{
    const f=frames[fi]
    if(!f.handL)return
    const sh=f.segs
    console.log(`  ${label} pose sanity @#${fi}: hand_l world (${f.handL.x.toFixed(2)},${f.handL.y.toFixed(2)},${f.handL.z.toFixed(2)}) m, swing anchor (${anchor.x.toFixed(2)},${anchor.y.toFixed(2)},${anchor.z.toFixed(2)}) m`)
  }

  // --- control: the audit's ground recipe, for harness validation ---
  const rests0=restLens(pos)
  const framesG=run('ground',bindWorld,IBM,pos,rests0)
  const fiG=pick(framesG)
  console.log(`\n--- control: movement() ground (audit recipe) ---`)
  traj('ground',framesG)
  const fg=framesG[fiG]
  console.log(`  ground failing frame #${fiG}: worst edge x${fg.es.worst.toFixed(2)} (${fg.es.pair}); skeleton worst segment ${fg.segWorst.toFixed(4)}; drift ${(fg.posDrift*100).toFixed(2)} cm on ${fg.posBone}`+(id==='miles'?' — committed audit reports x7.26 / 94 edges >1.15 on this pack':''))

  // --- A: the pack as built (translation-only bind frames), swing ---
  const framesA=run('swing',bindWorld,IBM,pos,rests0)
  const fiA=pick(framesA)
  const fa=report('A translation-only (as built)',framesA,fiA)
  const swA_=skelWorst(framesA)
  const driftA=framesA.reduce((m,f)=>f.posDrift>m.d?{d:f.posDrift,b:f.posBone}:m,{d:0,b:''})
  traj('A',framesA)
  poseSanity('A',framesA,fiA,new T.Vector3(2.6,17.0,-6.0))
  console.log(`  A: skeleton worst segment ratio over all ${FRAMES} frames: ${swA_.s.toFixed(4)} at #${swA_.si} (${swA_.frame.segName}); max position drift ${(driftA.d*100).toFixed(2)} cm on ${driftA.b}`)

  // --- B: the rigid counterfactual ---
  const {degZ,meta}=rigidRotations(P,bindPos)
  const Br=bindWorld.map((m,i)=>new T.Matrix4().makeRotationZ((degZ[i]||0)*RADD).setPosition(bindPos[order[i]]))
  const IBM_r=Br.map(m=>m.clone().invert())
  const delta=Br.map((m,i)=>m.clone().multiply(bindWorld[i].clone().invert()))
  const Vr=new Float32Array(pos.length),pv=new T.Vector3(),acc=new T.Vector3()
  for(let v=0;v<count;v++){
    acc.set(0,0,0)
    for(let k=0;k<4;k++){
      const w=wt[v*4+k];if(w===0)continue
      pv.set(pos[v*3],pos[v*3+1],pos[v*3+2]).applyMatrix4(delta[si[v*4+k]])
      acc.addScaledVector(pv,w)
    }
    Vr[v*3]=acc.x;Vr[v*3+1]=acc.y;Vr[v*3+2]=acc.z
  }
  let jmax=0
  for(const [n,i] of idxOf){
    const p=new T.Vector3().setFromMatrixPosition(Br[i])
    jmax=Math.max(jmax,p.distanceTo(bindPos[n]))
  }
  const planarBad=Object.entries(meta).filter(([n,m])=>m.planarity!==undefined&&Math.abs(m.planarity)>1e-4)
  const armDegs=Object.entries(meta)
    .filter(([n])=>/^(upperarm|lowerarm|hand)_(l|r)$/.test(n))
    .map(([n,m])=>`${n}:${m.deg.toFixed(1)}`).join(' ')
  console.log(`\n  rigid counterfactual: max joint-position drift ${(jmax*1000).toFixed(3)} mm; non-planar segments ${planarBad.length}; frames ${armDegs}`)
  // weight-dilution diagnostic: how far the counterfactual's rigid carry
  // moves vertices, grouped by dominant bone (leg-dominated vertices moving
  // under an ARMS-ONLY counterfactual = arm weight spilled into leg land)
  const moveMax={},moveN={}
  for(let v=0;v<count;v++){
    const d=Math.hypot(Vr[v*3]-pos[v*3],Vr[v*3+1]-pos[v*3+1],Vr[v*3+2]-pos[v*3+2])
    const b=dom[v]
    moveMax[b]=Math.max(moveMax[b]??0,d);moveN[b]=(moveN[b]??0)+1
  }
  const movers=Object.entries(moveMax).sort((x,y)=>y[1]-x[1]).slice(0,8)
  console.log('  carry displacement by dominant bone (max cm, n): '+
    movers.map(([b,d])=>`${b}:${(d*100).toFixed(1)}/${moveN[b]}`).join(' '))

  const restsB=restLens(Vr)
  const framesB=run('swing',Br,IBM_r,Vr,restsB)
  const fiB=pick(framesB)
  const fb=report('B rigid counterfactual',framesB,fiB)
  const swB_=skelWorst(framesB)
  const driftB=framesB.reduce((m,f)=>f.posDrift>m.d?{d:f.posDrift,b:f.posBone}:m,{d:0,b:''})
  traj('B',framesB)
  console.log(`  B: skeleton worst segment ratio over all ${FRAMES} frames: ${swB_.s.toFixed(4)} at #${swB_.si} (${swB_.frame.segName}); max position drift ${(driftB.d*100).toFixed(2)} cm on ${driftB.b}`)

  // --- verdict: A vs B, at A's failing frame (same frame comparison) ---
  const fAb=framesA[fiA],fBb=framesB[fiA]
  console.log(`\n=== ${id} === verdict (same frame #${fiA}: A vs B; plus each run's own worst)`)
  console.log(`  region            A@own   B@own   A@#${fiA}  B@#${fiA}`)
  const regs=['knee','ankle','elbow','wrist','shoulder-joint','other-cross','same-bone']
  for(const r of regs){
    const a1=fa.es.byRegion[r],b1=fb.es.byRegion[r]
    const a2=fAb.es.byRegion[r],b2=fBb.es.byRegion[r]
    if(!a1&&!b1&&!a2&&!b2)continue
    const fmt=s=>s?`x${s.worst.toFixed(2)}`:'  -   '
    console.log(`  ${r.padEnd(16)}${fmt(a1).padStart(8)}${fmt(b1).padStart(8)}${fmt(a2).padStart(9)}${fmt(b2).padStart(9)}`)
  }
  console.log(`  worst edge overall: A x${fa.es.worst.toFixed(2)} (frame #${fiA}) -> B x${fb.es.worst.toFixed(2)} (frame #${fiB})`)
  console.log(`  skeleton worst segment ratio over the run: A ${swA_.s.toFixed(4)} -> B ${swB_.s.toFixed(4)}`)
}

for(const id of process.argv.slice(2))await main(id)
