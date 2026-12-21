// Probe the Fortnite GLB's skin semantics with RAW descriptor worlds:
// which frame (IBM inverse, or node world, or the composite) actually
// binds these vertices — the answer picks the unpose matrices.
import {readFile} from 'node:fs/promises'
import {NodeIO} from '@gltf-transform/core'
import {ALL_EXTENSIONS} from '@gltf-transform/extensions'
import * as T from 'three'

const path=process.argv[2]
const buf=await readFile(path)
const jsonLen=buf.readUInt32LE(12)
const json=JSON.parse(buf.subarray(20,20+jsonLen).toString())

// Node worlds over the raw forest (detached armatures included).
const world=[]
{
  const parent=[]
  for(let i=0;i<json.nodes.length;i++)
    for(const c of json.nodes[i].children??[])parent[c]=i
  const M=i=>{
    if(world[i])return world[i]
    const nd=json.nodes[i]
    const m=new T.Matrix4().compose(
      new T.Vector3(...(nd.translation??[0,0,0])),
      new T.Quaternion(...(nd.rotation??[0,0,0,1])),
      new T.Vector3(...(nd.scale??[1,1,1])))
    if(parent[i]!==undefined)m.premultiply(M(parent[i]))
    world[i]=m.clone()
    return m
  }
  for(let i=0;i<json.nodes.length;i++)M(i)
}
const skin=json.skins[0]
const jn=skin.joints                       // node indices, JOINTS_0 order
const jnames=jn.map(i=>json.nodes[i].name)
console.log('joints reachable in forest:',
  jn.filter(i=>world[i]).length,'of',jn.length)
const ibmA=skin.inverseBindMatrices
const ibmDv=json.accessors[ibmA]
const bv=json.bufferViews[ibmDv.bufferView]
const ibmStart=(bv.byteOffset??0)+(ibmDv.byteOffset??0)
const ibm=new Float32Array(buf.buffer.slice(buf.byteOffset+ibmStart,
  buf.byteOffset+ibmStart+ibmDv.count*64))
const B=jn.map((_,i)=>new T.Matrix4().fromArray(ibm.slice(i*16,i*16+16)).invert())
console.log('pelvis IBM^-1 t',
  new T.Vector3().setFromMatrixPosition(B[2]).toArray().map(x=>+x.toFixed(2)).join(','),
  'node world t',
  new T.Vector3().setFromMatrixPosition(world[jn[2]]).toArray().map(x=>+x.toFixed(2)).join(','))

// Greedy match IBM translations to node-world translations.
{
  const pairs=[]
  for(let k=0;k<jn.length;k++)for(let j=0;j<jn.length;j++)
    pairs.push([new T.Vector3().setFromMatrixPosition(B[k])
      .distanceTo(new T.Vector3().setFromMatrixPosition(world[jn[j]])),k,j])
  pairs.sort((a,b)=>a[0]-b[0])
  const kT=new Set(),jT=new Set(),assign=[]
  for(const [d,k,j] of pairs){
    if(kT.has(k)||jT.has(j))continue
    kT.add(k);jT.add(j);assign[j]=k
    if(kT.size===jn.length)break
  }
  const ds=assign.map((k,j)=>new T.Vector3().setFromMatrixPosition(B[k])
    .distanceTo(new T.Vector3().setFromMatrixPosition(world[jn[j]]))).sort((a,b)=>a-b)
  console.log('IBM-vs-nodeWorld greedy match: median',ds[ds.length>>1].toFixed(4),
    'worst',ds[ds.length-1].toFixed(4),'swapped',assign.filter((k,j)=>k!==j).length)
}

// Coherence tests on the body prim.
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS)
const doc=await io.readBinary(new Uint8Array(buf))
const root=doc.getRoot()
const prim=root.listMeshes()[0].listPrimitives()[0]
const pos=prim.getAttribute('POSITION').getArray()
const J=prim.getAttribute('JOINTS_0').getArray()
const W=prim.getAttribute('WEIGHTS_0').getArray()
const n=prim.getAttribute('POSITION').getCount()
const test=(mats,label)=>{
  let mn=[1e9,1e9,1e9],mx=[-1e9,-1e9,-1e9]
  for(let i=0;i<n;i++){
    let px=0,py=0,pz=0
    for(let k=0;k<4;k++){
      const j=J[i*4+k],w=W[i*4+k]
      if(!w)continue
      const u=mats(j)
      px+=(u.elements[0]*pos[i*3]+u.elements[4]*pos[i*3+1]+u.elements[8]*pos[i*3+2]+u.elements[12])*w
      py+=(u.elements[1]*pos[i*3]+u.elements[5]*pos[i*3+1]+u.elements[9]*pos[i*3+2]+u.elements[13])*w
      pz+=(u.elements[2]*pos[i*3]+u.elements[6]*pos[i*3+1]+u.elements[10]*pos[i*3+2]+u.elements[14])*w
    }
    for(const [p,k2] of [[px,0],[py,1],[pz,2]]){mn[k2]=Math.min(mn[k2],p);mx[k2]=Math.max(mx[k2],p)}
  }
  console.log(label,mn.map(x=>x.toFixed(2)).join(','),'->',mx.map(x=>x.toFixed(2)).join(','))
}
console.log('raw bbox reference: -0.60,0.00,-0.13 -> 0.60,1.41,0.16')
test(j=>B[j].clone().invert(),'sum w IBM^-1 v:')
test(j=>world[jn[j]].clone().invert(),'sum w nodeWorld^-1 v:')
test(j=>world[jn[j]].clone().multiply(B[j].clone()),'sum w nodeWorld*IBM v (viewer contract):')
