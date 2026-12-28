// The idle-curl probe for task/su-digits: loads a person pack through the
// page's own trusted decode path (the stretch audit's recipe), counts the
// finger-dominant vertices, then curls the finger chains by the idle's
// loose amounts (movement.js's own constants) and measures how far the
// finger-dominant vertices actually move. On the folded packs the answer
// is zero — the curl moved empty bones; with the digit mapping the mesh
// follows. The delta is measured through the skeleton's own skinned
// matrices, so any constant bind transform cancels in the difference.
//   node /home/z/my-project/scripts/su-digits-probe.mjs <id> [<id>...]
import {readFile} from 'node:fs/promises'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {MeshoptDecoder} from 'meshoptimizer/decoder'
import * as T from 'three'
await MeshoptDecoder.ready

const LOOSE={thumb:.153,index:.282,middle:.342,ring:.41,pinky:.089}
const CH='l'
async function load(id){
  const pack=await readFile('out/people/'+id+'.bin')
  const nl=pack.readUInt32LE(0)
  const {descriptor}=JSON.parse(pack.subarray(4,4+nl).toString())
  delete descriptor.images;delete descriptor.textures
  for(const m of descriptor.materials??[])delete m.pbrMetallicRoughness?.baseColorTexture
  const bin=pack.subarray(4+nl)
  const js=Buffer.from(JSON.stringify(descriptor))
  const jp=Buffer.concat([js,Buffer.alloc((4-js.length%4)%4,0x20)])
  const bp=Buffer.concat([bin,Buffer.alloc((4-bin.length%4)%4)])
  const glb=Buffer.alloc(12+8+jp.length+8+bp.length)
  glb.write('glTF',0,'ascii');glb.writeUInt32LE(2,4);glb.writeUInt32LE(glb.length,8)
  glb.writeUInt32LE(jp.length,12);glb.write('JSON',16,'ascii');jp.copy(glb,20)
  const off=20+jp.length
  glb.writeUInt32LE(bp.length,off);glb.write('BIN\0',off+4,'ascii');bp.copy(glb,off+8)
  const loader=new GLTFLoader()
  loader.setMeshoptDecoder(MeshoptDecoder)
  const g=await loader.parseAsync(glb.buffer.slice(glb.byteOffset,glb.byteOffset+glb.byteLength),'')
  return g
}
for(const id of process.argv.slice(2)){
  const gltf=await load(id)
  const skinned=gltf.scene.getObjectByProperty('type','SkinnedMesh')
  const jnames=skinned.skeleton.bones.map(b=>b.name)
  skinned.updateMatrixWorld(true)
  const geo=skinned.geometry
  const ji=geo.attributes.skinIndex,wt=geo.attributes.skinWeight
  const pos=geo.attributes.position
  const fingerRe=/^(thumb|index|middle|ring|pinky)_0\d_(l|r)$/
  const fingerVerts=[]
  for(let v=0;v<ji.count;v++){
    let best=0,bi=0
    for(let k=0;k<4;k++){const w=wt.getComponent(v,k);if(w>best){best=w;bi=ji.getComponent(v,k)}}
    if(fingerRe.test(jnames[bi]))fingerVerts.push(v)
  }
  console.log(id+':',fingerVerts.length,'finger-dominant vertices of',ji.count)
  if(!fingerVerts.length){console.log(id+': the mitt — the curl moves nothing');continue}
  const bones=skinned.skeleton.bones
  const bindQ=bones.map(b=>b.quaternion.clone())
  const fingerBones=bones.filter(b=>fingerRe.test(b.name)&&b.name.endsWith('_'+CH))
  const sample=()=>{
    gltf.scene.updateMatrixWorld(true)
    skinned.skeleton.update()
    const mats=skinned.skeleton.boneMatrices
    const v=new T.Vector3(),out=new T.Vector3(),bm=new T.Matrix4()
    const map=new Map()
    for(const vi of fingerVerts){
      v.fromBufferAttribute(pos,vi)
      out.set(0,0,0)
      for(let k=0;k<4;k++){
        const w=wt.getComponent(vi,k),bi=ji.getComponent(vi,k)
        if(w<=0)continue
        bm.fromArray(mats,bi*16)
        out.addScaledVector(v.clone().applyMatrix4(bm),w)
      }
      map.set(vi,out.clone())
    }
    return map
  }
  const curl=()=>{for(const b of fingerBones){
    const m=b.name.match(/^(thumb|index|middle|ring|pinky)/)[1]
    b.quaternion.multiply(new T.Quaternion().setFromAxisAngle(new T.Vector3(0,0,1),LOOSE[m]))
  }}
  curl()
  const curled=sample()
  for(const b of fingerBones)b.quaternion.copy(bindQ[bones.indexOf(b)])
  const flat=sample()
  let moved=0,maxD=0,mean=0
  for(const [vi,pre] of curled){
    const d=pre.distanceTo(flat.get(vi))
    if(d>0.0005)moved++
    if(d>maxD)maxD=d
    mean+=d
  }
  console.log(id+': idle curl moves',moved,'of',curled.size,'finger vertices | max '+(maxD*100).toFixed(2)+' cm, mean '+(mean/curled.size*100).toFixed(2)+' cm')
}

// --- Finger-region edge stretch under the idle curl: both endpoints
// finger-dominant (or finger+hand), curled vs flat, per pack. The old
// fold cannot stretch here (nothing moves); the mapping's numbers say
// whether the digit weights are clean.
import {BufferGeometry} from 'three'
for(const id of process.argv.slice(2).flatMap(x=>[x])){
  const gltf=await load(id)
  const skinned=gltf.scene.getObjectByProperty('type','SkinnedMesh')
  const jnames=skinned.skeleton.bones.map(b=>b.name)
  const geo=skinned.geometry
  const ji=geo.attributes.skinIndex,wt=geo.attributes.skinWeight
  const pos=geo.attributes.position
  const index=geo.index.array
  const fingerRe=/^(thumb|index|middle|ring|pinky)_0\d_(l|r)$/
  const dom=new Array(ji.count).fill(null)
  for(let v=0;v<ji.count;v++){
    let best=0,bi=0
    for(let k=0;k<4;k++){const w=wt.getComponent(v,k);if(w>best){best=w;bi=ji.getComponent(v,k)}}
    dom[v]=jnames[bi]
  }
  const isHandRegion=v=>/^(hand|thumb|index|middle|ring|pinky)/.test(dom[v]??'')
  const bones=skinned.skeleton.bones
  const bindQ=bones.map(b=>b.quaternion.clone())
  const fingerBones=bones.filter(b=>fingerRe.test(b.name)&&b.name.endsWith('_'+CH))
  const skin=()=>{
    gltf.scene.updateMatrixWorld(true)
    skinned.skeleton.update()
    const mats=skinned.skeleton.boneMatrices
    const v=new T.Vector3(),out=new T.Vector3(),bm=new T.Matrix4()
    const P=new Float32Array(ji.count*3)
    for(let vi=0;vi<ji.count;vi++){
      v.fromBufferAttribute(pos,vi);out.set(0,0,0)
      for(let k=0;k<4;k++){
        const w=wt.getComponent(vi,k),bi=ji.getComponent(vi,k)
        if(w<=0)continue
        bm.fromArray(mats,bi*16)
        out.addScaledVector(v.clone().applyMatrix4(bm),w)
      }
      P[vi*3]=out.x;P[vi*3+1]=out.y;P[vi*3+2]=out.z
    }
    return P
  }
  const curl=()=>{for(const b of fingerBones){
    const m=b.name.match(/^(thumb|index|middle|ring|pinky)/)[1]
    b.quaternion.multiply(new T.Quaternion().setFromAxisAngle(new T.Vector3(0,0,1),LOOSE[m]))
  }}
  const dist=(P,a,b)=>Math.hypot(P[a*3]-P[b*3],P[a*3+1]-P[b*3+1],P[a*3+2]-P[b*3+2])
  const flat=skin()
  const flatLen=new Map()
  for(let t=0;t<index.length;t+=3)for(const [a,b] of [[index[t],index[t+1]],[index[t+1],index[t+2]],[index[t+2],index[t]]]){
    const key=a<b?a+'_'+b:b+'_'+a
    if(!flatLen.has(key)&&isHandRegion(a)&&isHandRegion(b))flatLen.set(key,dist(flat,a,b))
  }
  curl()
  const curled=skin()
  let worst=0,worstKey='',over=0,n=0,sum=0
  for(const [key,l0] of flatLen){
    if(l0<1e-5)continue
    const [a,b]=key.split('_').map(Number)
    const r=dist(curled,a,b)/l0
    n++;sum+=r
    if(r>worst){worst=r;worstKey=key}
    if(r>1.15)over++
  }
  console.log(id+': hand-region edges',n,'| under curl: mean ratio',(sum/n).toFixed(3)+', worst x'+worst.toFixed(2),'('+worstKey+'), edges >1.15x:',over)
}
