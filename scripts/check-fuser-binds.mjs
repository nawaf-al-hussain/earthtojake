// Check the SpiderFuser GLB's inverse binds against its node tree: for each
// joint, IBM * world(joint) must be the identity when the binds match.
import {readFileSync} from 'node:fs'
const file=process.argv[2]||'out/spidey/spider-fuser.glb'
const b=readFileSync(file)
let pos=12,total=b.readUInt32LE(8),json=null,bin=null
while(pos<total){const size=b.readUInt32LE(pos),type=b.readUInt32LE(pos+4)
  if(type===0x4E4F534A)json=JSON.parse(b.slice(pos+8,pos+8+size).toString())
  if(type===0x004E4942)bin=pos+8
  pos+=8+((size+3)&~3)}
function mat4fromTRS(t,r,s){
  const x=r[0],y=r[1],z=r[2],w=r[3]
  const x2=x+x,y2=y+y,z2=z+z
  const xx=x*x2,xy=x*y2,xz=x*z2,yy=y*y2,yz=y*z2,zz=z*z2,wx=w*x2,wy=w*y2,wz=w*z2
  const sx=s[0],sy=s[1],sz=s[2]
  return [ (1-(yy+zz))*sx, (xy+wz)*sx, (xz-wy)*sx, 0,
    (xy-wz)*sy, (1-(xx+zz))*sy, (yz+wx)*sy, 0,
    (xz+wy)*sz, (yz-wx)*sz, (1-(xx+yy))*sz, 0,
    t[0],t[1],t[2],1 ]
}
function mul(a,b){const o=new Array(16)
  for(let c=0;c<4;c++)for(let r=0;r<4;r++){let v=0
    for(let k=0;k<4;k++)v+=a[k*4+r]*b[c*4+k]
    o[c*4+r]=v}
  return o}
const nodes=json.nodes
const parent={}
for(const ni of json.scenes[json.scene||0].nodes) parent[ni]=-1
for(let i=0;i<nodes.length;i++)for(const c of (nodes[i].children||[])) parent[c]=i
const world=new Array(nodes.length).fill(null)
function w(i){
  if(world[i])return world[i]
  const n=nodes[i]
  let m=n.matrix?n.matrix.slice():mat4fromTRS(n.translation||[0,0,0],n.rotation||[0,0,0,1],n.scale||[1,1,1])
  const p=parent[i]
  world[i]=(p!==undefined&&p!==-1)?mul(w(p),m):m
  return world[i]
}
const skin=json.skins[0],joints=skin.joints
const acc=json.accessors[skin.inverseBindMatrices]
const bv=json.bufferViews[acc.bufferView]
const off=bin+(bv.byteOffset||0)+acc.byteOffset
console.log(file,'joints:',joints.length,'ibm count:',acc.count)
let worst=0,worstName=''
for(let j=0;j<joints.length;j++){
  const wj=w(joints[j])
  const buf=new Uint8Array(b.slice(off+j*64,off+(j+1)*64)).slice().buffer
  const inv=Array.from(new Float32Array(buf))
  const id=mul(inv,wj)
  const err=Math.hypot(id[0]-1,id[5]-1,id[10]-1,id[12],id[13],id[14],id[1],id[2],id[4],id[6],id[8],id[9])
  if(err>worst){worst=err;worstName=nodes[joints[j]].name}
  if(j<10||err>0.1)console.log(j,String(nodes[joints[j]].name).padEnd(24),
    'worldT',[wj[12],wj[13],wj[14]].map(v=>v.toFixed(1)).join(','),'| err:',err.toFixed(3))
}
console.log('WORST bind error:',worst.toFixed(3),'at',worstName)
