// A/B the twist fold vs the twist mapping on built packs: slot liveness,
// the twist-driver proof (rotating ONLY the twist joint — the fold moves
// zero vertices, the mapping moves the twist skin), and the deform-
// identity check (same limb pose, per-vertex displacement between the
// two builds must be ~zero — the rigid-ride proof, measured).
//   node scripts/su-twist-ab.mjs <id> ...
import {readFile} from 'node:fs/promises'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {MeshoptDecoder} from 'meshoptimizer/decoder'
import * as T from 'three'

await MeshoptDecoder.ready

function loadPack(path){
  return new Promise(async (res,rej)=>{
    const pack=await readFile(path)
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
        if(!mesh)return rej(Error(path+': no SkinnedMesh'))
        const pa=mesh.geometry.attributes.position
        if(pa.normalized){
          const n=pa.count,out=new Float32Array(n*3),v=new T.Vector3()
          for(let i=0;i<n;i++){
            v.set(pa.getX(i),pa.getY(i),pa.getZ(i)).applyMatrix4(mesh.bindMatrix)
            out[i*3]=v.x;out[i*3+1]=v.y;out[i*3+2]=v.z
          }
          mesh.geometry.setAttribute('position',new T.BufferAttribute(out,3))
        }
        res({mesh,bones:mesh.skeleton.bones,skeleton:mesh.skeleton,
          count:mesh.geometry.attributes.position.count})
      },rej)
  })
}

const skin=of=>{
  const g=of.mesh.geometry
  return {pos:g.attributes.position.array,
    si:g.attributes.skinIndex.array,
    wt:g.attributes.skinWeight.normalized
      ?Float32Array.from(g.attributes.skinWeight.array,w=>w/255)
      :Float32Array.from(g.attributes.skinWeight.array)}
}

function skinned(P,S){
  P.mesh.parent.updateMatrixWorld(true)
  const bw=P.bones.map((b,i)=>new T.Matrix4().copy(b.matrixWorld).multiply(P.skeleton.boneInverses[i]))
  const out=new Float32Array(P.count*3),tmp=new T.Vector3(),acc=new T.Vector3()
  for(let v=0;v<P.count;v++){
    acc.set(0,0,0)
    for(let k=0;k<4;k++){
      const w=S.wt[v*4+k];if(w===0)continue
      tmp.set(S.pos[v*3],S.pos[v*3+1],S.pos[v*3+2]).applyMatrix4(bw[S.si[v*4+k]])
      acc.addScaledVector(tmp,w)
    }
    out[v*3]=acc.x;out[v*3+1]=acc.y;out[v*3+2]=acc.z
  }
  return out
}

for(const id of process.argv.slice(2)){
  const oldP=await loadPack('/tmp/packs-fold/'+id+'.bin')
  const newP=await loadPack('out/people/'+id+'.bin')
  const oldS=skin(oldP),newS=skin(newP)
  const orderOf=P=>P.bones.map(b=>b.name)
  const slots=P=>{
    const n={};for(let i=0;i<P.count;i++)
      for(let k=0;k<4;k++){const b=orderOf(P)[S0(P).si[i*4+k]];if(b)n[b]=(n[b]??0)+1}
    return n
  }
  const S0=P=>({si:P.mesh.geometry.attributes.skinIndex.array,
    wt:P.mesh.geometry.attributes.skinWeight.normalized
      ?Float32Array.from(P.mesh.geometry.attributes.skinWeight.array,w=>w/255)
      :Float32Array.from(P.mesh.geometry.attributes.skinWeight.array)})
  const oldSlots=slots(oldP),newSlots=slots(newP)
  const twists=['upperarm_twist_l','upperarm_twist_r','lowerarm_twist_l','lowerarm_twist_r']
  console.log(`\n=== ${id} ===`)
  for(const t of twists)
    console.log(`  ${t.padEnd(17)} fold: ${(oldSlots[t]??0)} verts | mapped: ${newSlots[t]??0} verts`)

  // The twist-driver proof: rotate ONLY upperarm_twist_l by 45°.
  const twistDrive=async P=>{
    for(const b of P.bones)b.rotation.set(0,0,0)
    const b=P.bones.find(x=>x.name==='upperarm_twist_l')
    b.rotation.z=.785
    P.mesh.parent.updateMatrixWorld(true)
    const S=P===oldP?oldS:newS
    const out=skinned(P,S)
    for(const bb of P.bones)bb.rotation.set(0,0,0)
    P.mesh.parent.updateMatrixWorld(true)
    const rest=skinned(P,S)
    let moved=0,maxd=0
    for(let v=0;v<P.count;v++){
      const d=Math.hypot(out[v*3]-rest[v*3],out[v*3+1]-rest[v*3+1],out[v*3+2]-rest[v*3+2])
      if(d>1e-4)moved++
      if(d>maxd)maxd=d
    }
    return {moved,maxd}
  }
  const o=await twistDrive(oldP),n=await twistDrive(newP)
  console.log(`  twist driver 45° on upperarm_twist_l — fold: ${o.moved} vertices moved (max ${ (o.maxd*100).toFixed(2)} cm) | mapped: ${n.moved} vertices moved (max ${(n.maxd*100).toFixed(2)} cm)`)

  // Deform identity: rotate ONLY upperarm_l by 30° — the rigid-ride proof:
  // the two builds must land every vertex within float noise of the same
  // place (the weights moved to a rigid child of the same limb).
  const limbDrive=async P=>{
    for(const b of P.bones)b.rotation.set(0,0,0)
    P.bones.find(x=>x.name==='upperarm_l').rotation.z=.524
    P.mesh.parent.updateMatrixWorld(true)
    const S=P===oldP?oldS:newS
    const out=skinned(P,S)
    for(const bb of P.bones)bb.rotation.set(0,0,0)
    return out
  }
  const lo=await limbDrive(oldP),ln=await limbDrive(newP)
  let worst=0
  for(let v=0;v<oldP.count;v++)
    worst=Math.max(worst,Math.hypot(lo[v*3]-ln[v*3],lo[v*3+1]-ln[v*3+1],lo[v*3+2]-ln[v*3+2]))
  console.log(`  limb pose identity (upperarm_l 30°): worst per-vertex difference between the builds: ${(worst*100).toFixed(3)} cm`)
}
