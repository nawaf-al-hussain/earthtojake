// Unit-check the bind math against three.js WITHOUT the GLTFLoader: build
// the node tree manually (Bone/Object3D with TRS), updateMatrixWorld, then
// compare my flat-math world matrices and inverse with three's.
import * as T from 'three'
import {readFileSync} from 'node:fs'

function trsMatrix(node){
  if(node.matrix) return Float32Array.from(node.matrix)
  const t=node.translation||[0,0,0],r=node.rotation||[0,0,0,1],s=node.scale||[1,1,1]
  const m=new Float32Array(16)
  const [x,y,z,w]=[r[0],r[1],r[2],r[3]]
  const x2=x+x,y2=y+y,z2=z+z
  const xx=x*x2,xy=x*y2,xz=x*z2,yy=y*y2,yz=y*z2,zz=z*z2,wx=w*x2,wy=w*y2,wz=w*z2
  m[0]=(1-(yy+zz))*s[0]; m[1]=(xy+wz)*s[0];   m[2]=(xz-wy)*s[0];   m[3]=0
  m[4]=(xy-wz)*s[1];   m[5]=(1-(xx+zz))*s[1]; m[6]=(yz+wx)*s[1];   m[7]=0
  m[8]=(xz+wy)*s[2];   m[9]=(yz-wx)*s[2];     m[10]=(1-(xx+yy))*s[2]; m[11]=0
  m[12]=t[0]; m[13]=t[1]; m[14]=t[2]; m[15]=1
  return m
}
function mul(a,b){
  const o=new Float32Array(16)
  for(let c=0;c<4;c++)for(let r=0;r<4;r++){
    let v=0
    for(let k=0;k<4;k++)v+=a[k*4+r]*b[c*4+k]
    o[c*4+r]=v
  }
  return o
}
const file=process.argv[2]||'out/spidey/spider-fuser.glb'
const buf=readFileSync(file)
const jlen=buf.readUInt32LE(12)
const json=JSON.parse(buf.slice(20,20+jlen).toString())
// build three's node tree
const objs=json.nodes.map(n=>{
  const o=n.mesh!==undefined?new T.Object3D():new T.Bone()
  o.name=n.name||''
  if(n.translation)o.position.fromArray(n.translation)
  if(n.rotation)o.quaternion.fromArray(n.rotation)
  if(n.scale)o.scale.fromArray(n.scale)
  if(n.matrix)o.applyMatrix4(new T.Matrix4().fromArray(n.matrix))
  return o
})
json.nodes.forEach((n,i)=>n.children?.forEach(c=>objs[i].add(objs[c])))
const sceneRoot=new T.Group()
json.scenes[json.scene||0].nodes.forEach(i=>sceneRoot.add(objs[i]))
sceneRoot.updateMatrixWorld(true)
// compare per joint
const skin=json.skins[0]
let worst=0,worstN='',worstInv=0
for(const j of skin.joints){
  const o=objs[j]
  const tw=o.matrixWorld.elements
  // my world by walking three's chain with my math
  let m=trsMatrix({translation:o.position.toArray(),rotation:o.quaternion.toArray(),scale:o.scale.toArray()})
  let p=o.parent
  while(p&&p!==sceneRoot){m=mul(trsMatrix({translation:p.position.toArray(),rotation:p.quaternion.toArray(),scale:p.scale.toArray()}),m);p=p.parent}
  let e=0;for(let i=0;i<16;i++)e=Math.max(e,Math.abs(tw[i]-m[i]))
  if(e>worst){worst=e;worstN=o.name}
  // my inverse vs three's
  const mine=new T.Matrix4().fromArray(Array.from(m)).invert().elements
  const tinv=o.matrixWorld.clone().invert().elements
  let e2=0;for(let i=0;i<16;i++)e2=Math.max(e2,Math.abs(tinv[i]-mine[i]))
  if(e2>worstInv)worstInv=e2
}
console.log('worst world-matrix delta vs three:',worst.toExponential(2),'at',worstN)
console.log('worst invert delta vs three:',worstInv.toExponential(2))
