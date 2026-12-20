// Measure Gwen's Collada bind frame properly: bind matrices from the
// inverse binds, joint positions, toe direction, left/right, mesh bounds
// and facing. Decides the correction transform into the game frame.
import {readFileSync} from 'node:fs'

const dae=readFileSync('/home/z/my-project/earthtojake/extracted/gwen/spidergwen.dae','utf8')
const skin=dae.slice(dae.indexOf('<skin'),dae.indexOf('</skin>'))
const jn=skin.match(/<Name_array[^>]*>([^<]+)/)[1].trim().split(/\s+/)
const ibm=[...skin.match(/count="672">([^<]+)/)[1].trim().split(/\s+/).map(Number)]

// Column-major Matrix4 from a Collada row-major 16-tuple.
const fromRow=a=>{const m=[];for(let c=0;c<4;c++)for(let r=0;r<4;r++)m[c*4+r]=a[r*4+c];return m}
const mul=(A,B)=>{const o=[];for(let r=0;r<4;r++)for(let c=0;c<4;c++){
  let s=0;for(let k=0;k<4;k++)s+=A[k*4+r]*B[c*4+k];o[c*4+r]=s}return o}
const inv=M=>{  // 4x4 inverse via the cofactor method (bind matrices are rigid)
  const inv0=M[0]*M[5]-M[1]*M[4],inv1=M[0]*M[6]-M[2]*M[4],inv2=M[0]*M[7]-M[3]*M[4],
    inv4=M[1]*M[6]-M[2]*M[5],inv5=M[1]*M[7]-M[3]*M[5],inv8=M[2]*M[7]-M[3]*M[6],
    det=inv0*M[10]*M[15]-inv1*M[10]*M[7]+inv2*M[11]*M[5]
      +inv4*M[9]*M[3]-inv5*M[9]*M[2]+inv8*M[8]*M[1]
  return [ (M[5]*M[10]-M[6]*M[5+5])/det,0,0,0 ] // replaced below
}
// Use three.js for the heavy lifting instead.
import * as T from 'three'
const world=jn.map((_,i)=>new T.Matrix4().fromArray(fromRow(ibm.slice(i*16,(i+1)*16))).invert())
const P=name=>{const i=jn.indexOf(name);
  return [world[i].elements[12],world[i].elements[13],world[i].elements[14]]}
const show=(n,p)=>console.log(n.padEnd(24),p.map(v=>v.toFixed(3)).join('  '))
for(const n of ['Clown001Pelvis','Clown001Spine1','Clown001Spine2','Clown001Spine3',
  'Clown001Neck','Clown001Head','Clown001LLeg1','Clown001LLeg2','Clown001LLegAnkle',
  'Clown001LLegDigit01','Clown001RLeg1','Clown001RLegAnkle','Clown001RLegDigit01',
  'Clown001LArmCollarbone','Clown001LArm1','Clown001LArmPalm','Clown001LArmDigit01',
  'Clown001RArmCollarbone','Clown001RArm1','Clown001RArmPalm'])
  show(n,P(n))
const ankle=P('Clown001LLegAnkle'),toe=P('Clown001LLegDigit01')
console.log('toe - ankle:',toe.map((v,i)=>(v-ankle[i]).toFixed(3)))
const la=P('Clown001LArmPalm'),ra=P('Clown001RArmPalm')
console.log('L palm',la.map(v=>v.toFixed(2)),' R palm',ra.map(v=>v.toFixed(2)))

// Mesh: positions from the first float_array whose accessor has semantic
// POSITION (walk the source elements).
const geo=dae.slice(dae.indexOf('<geometry'),dae.indexOf('</geometry>'))
const accs=[...geo.matchAll(/<accessor[^>]*source="#([^"]+)"[^>]*>([\s\S]*?)<\/accessor>/g)]
let posId=null
for(const [,src,inner] of accs)if(inner.includes('POSITION')){posId=src;break}
const arr=geo.match(new RegExp('<float_array[^>]*id="'+posId.slice(1)+'"[^>]*>([^<]+)'))[1].trim().split(/\s+/).map(Number)
const nv=arr.length/3
let min=[1e9,1e9,1e9],max=[-1e9,-1e9,-1e9]
for(let i=0;i<nv;i++)for(let k=0;k<3;k++){
  min[k]=Math.min(min[k],arr[i*3+k]);max[k]=Math.max(max[k],arr[i*3+k])}
console.log('mesh verts',nv,'min',min.map(v=>v.toFixed(2)),'max',max.map(v=>v.toFixed(2)))
// Facing from the mesh: the head region (top 15%) z-centroid vs the body's.
let fz=0,fn=0,bz=0,bn=0
for(let i=0;i<nv;i++){
  const up=arr[i*3+2]
  if(up>min[2]+(max[2]-min[2])*.82){fz+=arr[i*3+1];fn++}
  else if(up>min[2]+(max[2]-min[2])*.4&&up<min[2]+(max[2]-min[2])*.6){bz+=arr[i*3+1];bn++}
}
console.log('head y centroid',(fz/fn).toFixed(3),'torso y centroid',(bz/bn).toFixed(3))
