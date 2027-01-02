// Numeric verification of the curl-axis fix, render-free. Criterion: with
// the derived per-side axis, the right hand's middle fingertip must move
// mirror-consistently with the left — the same signed displacement along
// each hand's own palm normal that the shipped +Z produces on the left
// (the left is the empirically-good side). The shipped +Z on the right
// must produce the OPPOSITE sign (the bug being fixed).
import {readFileSync,readdirSync} from 'node:fs'
import {NodeIO} from '@gltf-transform/core'
import {ALL_EXTENSIONS} from '@gltf-transform/extensions'
import {MeshoptEncoder,MeshoptDecoder} from 'meshoptimizer'

const PEOPLE='out/people'
await Promise.all([MeshoptEncoder.ready,MeshoptDecoder.ready])
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({'meshopt.encoder':MeshoptEncoder,'meshopt.decoder':MeshoptDecoder})
async function loadPack(file){
  const bytes=readFileSync(file)
  const n=bytes.readUInt32LE(0)
  const {descriptor}=JSON.parse(bytes.subarray(4,4+n).toString())
  const bin=bytes.subarray(4+n)
  const jsonChunk=Buffer.from(JSON.stringify(descriptor))
  const jPad=(4-jsonChunk.length%4)%4,bPad=(4-bin.length%4)%4
  const total=12+8+jsonChunk.length+jPad+8+bin.length+bPad
  const glb=Buffer.alloc(total)
  glb.writeUInt32LE(0x46546C67,0);glb.writeUInt32LE(2,4);glb.writeUInt32LE(total,8)
  glb.writeUInt32LE(jsonChunk.length+jPad,12);glb.writeUInt32LE(0x4E4F534A,16)
  jsonChunk.copy(glb,20);glb.fill(0x20,20+jsonChunk.length,20+jsonChunk.length+jPad)
  const bs=20+jsonChunk.length+jPad
  glb.writeUInt32LE(bin.length+bPad,bs);glb.writeUInt32LE(0x004E4942,bs+4)
  bin.copy(glb,bs+8)
  return await io.readBinary(glb)
}
const sub=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]]
const add=(a,b)=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]]
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]]
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2]
const norm=a=>{const l=Math.hypot(...a);return l?[a[0]/l,a[1]/l,a[2]/l]:[0,0,0]}
const rot=(v,n,ang)=>{
  const c=Math.cos(ang),s=Math.sin(ang),nv=norm(n)
  return add(add(v.map(x=>x*c),cross(nv,v).map(x=>x*s)),nv.map(x=>x*dot(nv,v)*(1-c)))
}
const SHARE=[0,.52,1.15,.639]
const AMOUNT=.282
const Z=[0,0,1]

// fingertip after the chain curl: joint 2 about middle_02, then joint 1
// about middle_01 (the distal share rides the chain)
const tipOf=(md,md2,md3,ax)=>{
  const v2=rot(sub(md3,md2),ax,AMOUNT*SHARE[2])
  const p=add(md2,v2)
  const v1=rot(sub(p,md),ax,AMOUNT*SHARE[1])
  return add(md,v1)
}
let pairs=0,goodL=0,goodR=0,bugR=0
const rows=[]
for(const f of readdirSync(PEOPLE).filter(f=>f.endsWith('.bin')).sort()){
  let doc
  try{doc=await loadPack(PEOPLE+'/'+f)}catch(e){continue}
  const skin=doc.getRoot().listSkins()[0]
  if(!skin)continue
  const joints=skin.listJoints()
  const names=joints.map(x=>x.getName())
  const parentOf=new Map()
  for(const j of joints){const p=j.getParentNode();if(p)parentOf.set(j,p)}
  const W={}
  for(const j of joints){
    const chain=[];let cur=j
    while(cur){chain.unshift(cur);cur=parentOf.get(cur)}
    let acc=[0,0,0]
    for(const nd of chain){const t=nd.getTranslation();acc=[acc[0]+t[0],acc[1]+t[1],acc[2]+t[2]]}
    W[j.getName()]=acc
  }
  const side=(key)=>{
    const hand=W['hand_'+key]
    const ix=W['index_01_'+key],pk=W['pinky_01_'+key],md=W['middle_01_'+key],md2=W['middle_02_'+key],md3=W['middle_03_'+key]
    if(!hand||!ix||!pk||!md2||!md3)return null
    const ext=norm(sub(ix,hand))
    const fan=sub(pk,ix)
    const palm=norm(cross(ext,fan))
    const axis=norm(cross(palm,ext))
    const mdRest=md
    const tipZ=tipOf(mdRest,md2,md3,[0,0,1])
    const tipA=tipOf(mdRest,md2,md3,axis)
    return {palm,tipZ:+dot(sub(tipZ,hand),palm).toFixed(3),tipA:+dot(sub(tipA,hand),palm).toFixed(3)}
  }
  const L=side('l'),R=side('r')
  if(!L||!R)continue
  pairs++
  // sign the derived right axis by mirror-consistency, same rule as the fix
  const good=+L.tipZ>0?1:-1 // the left's shipped direction convention
  // the fix's right axis = mirror of the left's derived axis: recompute with
  // the fix's signing (left toward +Z; right so its axis mirrors the left's)
  const handL=W['hand_l'],ixL=W['index_01_l'],pkL=W['pinky_01_l']
  const extL=norm(sub(ixL,handL)),palmL=norm(cross(extL,sub(pkL,ixL)))
  if(dot(cross(palmL,extL),Z)<0){palmL[0]*=-1;palmL[1]*=-1;palmL[2]*=-1}
  const axisL=norm(cross(palmL,extL))
  const handR=W['hand_r'],ixR=W['index_01_r'],pkR=W['index_01_r']===W['pinky_01_r']?null:W['pinky_01_r']
  const extR=norm(sub(ixR,handR)),palmR=norm(cross(extR,sub(pkR,ixR)))
  const mirrorAxisL=[-axisL[0],axisL[1],axisL[2]]
  if(dot(cross(palmR,extR),mirrorAxisL)<0){palmR[0]*=-1;palmR[1]*=-1;palmR[2]*=-1}
  const axisR=norm(cross(palmR,extR))
  const R2=side('r')
  const tipRfix=tipOf(W['middle_01_r'],W['middle_02_r'],W['middle_03_r'],axisR)
  const dRfix=+dot(sub(tipRfix,handR),palmR).toFixed(3)
  const dL=+L.tipZ, dR=+R.tipZ
  rows.push({id:f.replace('.bin',''),dL,dR,dRfix})
  if(Math.sign(dL)===Math.sign(dRfix))goodR++
  if(Math.sign(dL)!==Math.sign(dR))bugR++
}
console.log('pairs measured:',pairs)
console.log('LEFT shipped +Z direction (the convention):',rows.filter(r=>Math.sign(r.dL)>0).length,'of',pairs,'packs move the left tip positive-along-palm')
console.log('RIGHT shipped +Z vs the left convention: OPPOSITE on',bugR,'packs (the bug)')
console.log('RIGHT with the derived mirror axis: matches the left convention on',goodR,'of',pairs,'packs')
