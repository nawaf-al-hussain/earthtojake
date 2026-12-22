// Static stretch audit: loads a person pack through the page's OWN trusted
// decode path (three GLTFLoader + MeshoptDecoder - three dequantizes the
// meshopt/KHR_mesh_quantization accessors exactly as in-game), then poses
// the loaded skeleton with explicit bind-relative rotations and reports:
//   1. bind sanity - distance from each vertex to its DOMINANT bone's
//      segment in the bind (a correct repose keeps islands on their bones);
//   2. pose stretch - per-edge length ratio vs bind; edges crossing weight
//      boundaries stretch when neighbours follow diverging bones.
// Same recipe on every pack: gwen/ghost/iron (rigged DAE sources) are the
// baseline, miles/alexross (static OBJ sources) the subjects.
// Usage: node scripts/native-stretch-audit.mjs <id> [more ids...]
import {readFile} from 'node:fs/promises'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {MeshoptDecoder} from 'meshoptimizer/decoder'
import * as T from 'three'
import {tree,names} from '../src/crowd/rig-layout.js'
import {movement} from '../src/player/movement.js'

await MeshoptDecoder.ready

function loadPack(id){
  return new Promise(async (res,rej)=>{
    const pack=await readFile('out/people/'+id+'.bin')
    const nl=pack.readUInt32LE(0)
    const {descriptor}=JSON.parse(pack.subarray(4,4+nl).toString())
    // textures are irrelevant here and GLTFLoader wants a browser image
    // stack for them - strip images/textures so parse stays headless-clean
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
        // Quantized packs (KHR_mesh_quantization + EXT_meshopt_compression)
        // keep POSITION as normalized int16, often in a padded/interleaved
        // bufferView (byteStride 8) - the CPU array is raw quanta with pad
        // slots, while the page's GPU handles stride+normalization and the
        // mesh node's own transform (bindMatrix) reconstructs metres before
        // skinning. Measure what the page measures: read through
        // getX/getY/getZ (stride- and normalization-aware, as the shader's
        // attribute fetch is) and dequantize through the bind matrix.
        const pa=mesh.geometry.attributes.position
        if(pa.normalized){
          const n=pa.count,out=new Float32Array(n*3),v=new T.Vector3()
          for(let i=0;i<n;i++){
            v.set(pa.getX(i),pa.getY(i),pa.getZ(i)).applyMatrix4(mesh.bindMatrix)
            out[i*3]=v.x;out[i*3+1]=v.y;out[i*3+2]=v.z
          }
          mesh.geometry.setAttribute('position',new T.BufferAttribute(out,3))
        }
        res({id,mesh,skeleton:mesh.skeleton,
          bones:mesh.skeleton.bones,
          count:mesh.geometry.attributes.position.count})
      },rej)
  })
}

// Explicit poses: bone name -> [axis, radians], applied on top of the bind.
const POSES={
  'arms-down55':{upperarm_l:['z',-0.96],upperarm_r:['z',0.96],
    lowerarm_l:['z',-0.10],lowerarm_r:['z',0.10]},
  'arms-forward90':{upperarm_l:['x',-1.57],upperarm_r:['x',-1.57],
    lowerarm_l:['x',-0.25],lowerarm_r:['x',-0.25]},
  'swing-up':{upperarm_l:['z',1.2],upperarm_r:['z',-1.2],spine_02:['x',0.15]},
  'crouch':{upperleg_l:['x',0.70],upperleg_r:['x',0.70],
    lowerleg_l:['x',-1.05],lowerleg_r:['x',-1.05],
    hip:['y',-0.30],spine_01:['x',0.25]},
}

const distSeg=(p,A,B)=>{
  const ab=B.clone().sub(A),ap=p.clone().sub(A)
  const t=Math.min(1,Math.max(0,ap.dot(ab)/ab.lengthSq()))
  return p.distanceTo(A.addScaledVector(ab,t))
}

for(const id of process.argv.slice(2)){
  const P=await loadPack(id)
  const g=P.mesh.geometry
  const pos=g.attributes.position.array
  const si=g.attributes.skinIndex.array
  const swA=g.attributes.skinWeight.array
  const swN=g.attributes.skinWeight.normalized
  const wt=swN?Float32Array.from(swA,w=>w/255):Float32Array.from(swA)
  const tri=g.index.array
  const order=P.bones.map(b=>b.name)
  const byName=Object.fromEntries(P.bones.map(b=>[b.name,b]))

  // rest pose, world matrices, bind inverses from the skeleton itself
  const reset=()=>{for(const b of P.bones){b.rotation.set(0,0,0)}}
  reset();P.mesh.parent.updateMatrixWorld(true)
  const bindInv=P.skeleton.boneInverses
  const skinMat=()=>P.bones.map((b,i)=>
    new T.Matrix4().copy(b.matrixWorld).multiply(bindInv[i]))

  // 1. bind sanity: dominant-bone segment distance, arm slots only.
  // Bind-space bone segments come from the skeleton's OWN inverse bind
  // matrices (bindWorld = inverse(IBM)) - exact, no scene-graph guessing.
  const bindSeg={}
  for(const b of ['upperarm_l','lowerarm_l','hand_l','upperarm_r','lowerarm_r','hand_r']){
    const child=order.find(n=>tree[n][0]===b)||b
    const A=new T.Vector3().setFromMatrixPosition(
      new T.Matrix4().copy(bindInv[order.indexOf(b)]).invert())
    const B=new T.Vector3().setFromMatrixPosition(
      new T.Matrix4().copy(bindInv[order.indexOf(child)]).invert())
    bindSeg[b]={A,B}
  }
  const domDist={}
  for(let v=0;v<P.count;v++){
    let bi=-1,bw=0
    for(let k=0;k<4;k++)if(wt[v*4+k]>bw){bw=wt[v*4+k];bi=si[v*4+k]}
    const bn=order[bi]
    if(!bindSeg[bn])continue
    const p=new T.Vector3(pos[v*3],pos[v*3+1],pos[v*3+2])
    const d=distSeg(p,bindSeg[bn].A.clone(),bindSeg[bn].B.clone())
    ;(domDist[bn]??=[]).push(d)
  }
  console.log(`\n=== ${id} === bind sanity (cm, median -> worst, vertex to its dominant bone segment):`)
  for(const [b,ds] of Object.entries(domDist)){
    ds.sort((a,b)=>a-b)
    console.log(`  ${b.padEnd(11)} ${(ds[Math.floor(ds.length/2)]*100).toFixed(1)} -> ${(ds[ds.length-1]*100).toFixed(1)}  (n=${ds.length})`)
  }

  // 2. pose stretch: edge length ratios vs bind
  const dom=v=>{let bi=-1,bw2=0;for(let k=0;k<4;k++)if(wt[v*4+k]>bw2){bw2=wt[v*4+k];bi=si[v*4+k]}return order[bi]}
  for(const [poseName,rot] of Object.entries(POSES)){
    reset()
    for(const [bn,[axis,ang]] of Object.entries(rot)){
      const b=byName[bn]
      if(!b){console.log('  no bone',bn);continue}
      b.rotation[axis]=ang
    }
    P.mesh.parent.updateMatrixWorld(true)
    const bw=skinMat()
    const out=new Float32Array(P.count*3),tmp=new T.Vector3(),acc=new T.Vector3()
    for(let v=0;v<P.count;v++){
      acc.set(0,0,0)
      for(let k=0;k<4;k++){
        const w=wt[v*4+k];if(w===0)continue
        tmp.set(pos[v*3],pos[v*3+1],pos[v*3+2]).applyMatrix4(bw[si[v*4+k]])
        acc.addScaledVector(tmp,w)
      }
      out[v*3]=acc.x;out[v*3+1]=acc.y;out[v*3+2]=acc.z
    }
    let worst=0,worstPair='',over=0
    for(let t=0;t<tri.length;t+=3){
      const vs=[tri[t],tri[t+1],tri[t+2]]
      for(let e=0;e<3;e++){
        const a=vs[e],b=vs[(e+1)%3]
        const db=Math.hypot(pos[a*3]-pos[b*3],pos[a*3+1]-pos[b*3+1],pos[a*3+2]-pos[b*3+2])
        if(db<1e-6)continue
        const dp=Math.hypot(out[a*3]-out[b*3],out[a*3+1]-out[b*3+1],out[a*3+2]-out[b*3+2])
        const r=dp/db
        if(r>worst){worst=r;worstPair=dom(a)+' -> '+dom(b)}
        if(r>1.15)over++
      }
    }
    console.log(`  pose ${poseName.padEnd(15)} worst edge x${worst.toFixed(2)} (${worstPair}) | edges >1.15x: ${over}`)
  }

  // 3. the real thing: drive the game's own movement() to its ground pose
  // (the ready crouch the membranes showed in) and measure edge ratios.
  // Edge lengths are translation-invariant, so the probe's known root
  // flight cannot touch this number.
  reset()
  P.mesh.parent.updateMatrixWorld(true)
  const u=v=>({value:v})
  const uniforms={time:u(0),wind:u(.65),night:u(0),lit:u(1),
    look:u(new T.Vector4()),motion:u(new T.Vector4()),
    recognition:u(new T.Vector3()),flow:u(new T.Vector3()),
    curlLag:u(new T.Vector3()),damp:u(new T.Vector2(-1e4,0))}
  const feet=[new T.Vector3(),new T.Vector3()],eyes=new T.Vector3()
  const bindWorld=P.bones.map((b,i)=>new T.Matrix4().copy(P.skeleton.boneInverses[i]).invert())
  const animate=movement({table:{bones:P.bones,bind:bindWorld},
    root:P.mesh.parent,uniforms,feet,eyes})
  for(let i=0;i<90;i++)animate(i/60,1/60,0,i===0,
    {mode:'ground',move:null,velocity:new T.Vector3(),windup:false,dive:false,impact:0,paused:false})
  P.mesh.parent.updateMatrixWorld(true)
  const bwReal=P.bones.map((b,i)=>new T.Matrix4().copy(b.matrixWorld).multiply(P.skeleton.boneInverses[i]))
  const outR=new Float32Array(P.count*3),tmpR=new T.Vector3(),accR=new T.Vector3()
  for(let v=0;v<P.count;v++){
    accR.set(0,0,0)
    for(let k=0;k<4;k++){
      const w=wt[v*4+k];if(w===0)continue
      tmpR.set(pos[v*3],pos[v*3+1],pos[v*3+2]).applyMatrix4(bwReal[si[v*4+k]])
      accR.addScaledVector(tmpR,w)
    }
    outR[v*3]=accR.x;outR[v*3+1]=accR.y;outR[v*3+2]=accR.z
  }
  let worstR=0,worstPairR='',overR=0
  for(let t=0;t<tri.length;t+=3){
    const vs=[tri[t],tri[t+1],tri[t+2]]
    for(let e=0;e<3;e++){
      const a=vs[e],b=vs[(e+1)%3]
      const db=Math.hypot(pos[a*3]-pos[b*3],pos[a*3+1]-pos[b*3+1],pos[a*3+2]-pos[b*3+2])
      if(db<1e-6)continue
      const dp=Math.hypot(outR[a*3]-outR[b*3],outR[a*3+1]-outR[b*3+1],outR[a*3+2]-outR[b*3+2])
      const r=dp/db
      if(r>worstR){worstR=r;worstPairR=dom(a)+' -> '+dom(b)}
      if(r>1.15)overR++
    }
  }
  console.log(`  pose ${'REAL movement() ground'.padEnd(15)} worst edge x${worstR.toFixed(2)} (${worstPairR}) | edges >1.15x: ${overR}`)
}
