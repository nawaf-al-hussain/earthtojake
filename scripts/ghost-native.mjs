// Build the Ghost Spider pack on the game's own rig.
//
//   node scripts/ghost-native.mjs
//
// Source: extracted/ghost-spider/ghost-spider.dae (Collada, Z-up, metres)
// with a Clown001* 57-joint skin — the Spider-Man Unlimited mobile rig,
// the same skeleton Gwen carries, with a third finger phalanx and a
// ribcage joint added, and the polygons in one <polylist> instead of a
// <triangles> block. The recipe is the spider's (docs/NATIVE-MODELS.md):
// rebuild the skeleton as the layout tree with this body's bind
// positions, remap the weights, collapse twists and digits, no clips,
// marker node, meshopt, out/people/ghost.bin.
//
// The file frame is rotated -90 degrees about X on the way in, which takes
// Z-up to Y-up and her facing -Y to the game's +Z, with left staying +X —
// the same fix Gwen's file takes (scripts/gwen-native.mjs). Collada V
// runs bottom-up, glTF V runs top-down: the V flip happens with the frame
// fix. The guards below fail loudly on the opposite facing or a mirrored
// rig, so a wrong convention cannot ship silently.
import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {Document,NodeIO,Logger} from '@gltf-transform/core'
import {ALL_EXTENSIONS} from '@gltf-transform/extensions'
import {prune,dedup,unpartition,meshopt} from '@gltf-transform/functions'
import {MeshoptEncoder,MeshoptDecoder} from 'meshoptimizer'
import sharp from 'sharp'
import * as T from 'three'
import {tree,names} from '../src/crowd/rig-layout.js'

const DAE='/home/z/my-project/earthtojake/extracted/ghost-spider/ghost-spider.dae'
const TEX='/home/z/my-project/earthtojake/extracted/ghost-spider/SpidermanGhost_D.png'

// Clown001 joint -> layout joint. The same table Gwen's file uses
// (scripts/gwen-native.mjs), widened for the 57-joint skin: every digit
// folds into the hand (three phalanges each now), both arm twists fold
// into their limb, the palm is the wrist, and the ribcage — a joint this
// file has and Gwen's lacked, sitting between Spine3 and the
// collarbones/neck — folds into spine_03 like a twist bone, its weights
// riding the chest bend. The layout keeps the first mapping's bind
// position for each layout name, so Spine3 stays spine_03's anchor.
const MAP={
  Clown001Pelvis:'hip',
  Clown001Spine1:'spine_01',Clown001Spine2:'spine_02',Clown001Spine3:'spine_03',
  Clown001Ribcage:'spine_03',
  Clown001Neck:'neck',Clown001Head:'head',
}
for(const [S,side] of [['L','l'],['R','r']]){
  MAP['Clown001'+S+'ArmCollarbone']='shoulder_'+side
  MAP['Clown001'+S+'Arm1']='upperarm_'+side
  MAP['Clown001'+S+'Arm1_twist']='upperarm_'+side
  MAP['Clown001'+S+'Arm2']='lowerarm_'+side
  MAP['Clown001'+S+'Arm2_twist']='lowerarm_'+side
  MAP['Clown001'+S+'ArmPalm']='hand_'+side
  for(const d of ['01','02','03','21','22','23','31','32','33','41','42','43','51','52','53'])
    MAP['Clown001'+S+'ArmDigit'+d]='hand_'+side
  MAP['Clown001'+S+'Leg1']='upperleg_'+side
  MAP['Clown001'+S+'Leg2']='lowerleg_'+side
  MAP['Clown001'+S+'LegAnkle']='foot_'+side
  MAP['Clown001'+S+'LegDigit01']='ball_'+side
}

// --- Collada parse ---
const dae=await readFile(DAE,'utf8')
const array=id=>{
  const f=dae.match(new RegExp('<float_array[^>]*id="'+id.slice(1)+'"[^>]*>([^<]+)'))
  if(f)return f[1].trim().split(/\s+/).map(Number)
  const n=dae.match(new RegExp('<Name_array[^>]*id="'+id.slice(1)+'"[^>]*>([^<]+)'))
  if(n)return n[1].trim().split(/\s+/)
  throw Error('No array '+id)
}
// Sources: id -> {array, count, stride}, via the source element's accessor.
const sources={}
for(const m of dae.matchAll(/<source[^>]*id="([^"]+)"[^>]*>([\s\S]*?)<\/source>/g)){
  const acc=m[2].match(/<accessor[^>]*count="(\d+)"[^>]*?(?:stride="(\d+)")?[^>]*>([\s\S]*?)<\/accessor>/)
  if(!acc)continue
  const params=[...acc[3].matchAll(/<param[^>]*name="([^"]+)"/g)].map(p=>p[1])
  const arrId=acc[0].match(/source="([^"]+)"/)[1]
  sources['#'+m[1]]={array:array(arrId),count:+acc[1],stride:+(acc[2]??params.length)}
}
const nameArray=id=>{
  const m=dae.match(new RegExp('<Name_array[^>]*id="'+id.slice(1)+'"[^>]*>([^<]+)'))
  if(!m)throw Error('No name array '+id)
  return m[1].trim().split(/\s+/)
}
const meshBlock=dae.slice(dae.indexOf('<mesh'),dae.indexOf('</mesh>'))
const vertSrc=meshBlock.match(/<vertices[^>]*>([\s\S]*?)<\/vertices>/)[1]
  .match(/<input semantic="POSITION" source="([^"]+)"/)[1]
// This file carries its polygons in one <polylist> (Gwen's carried a
// <triangles> block): per-polygon vertex counts in <vcount>, indices in
// <p>. The quads fan-triangulate here, so the unweld below can stay
// corner-based like Gwen's.
const polys=[...meshBlock.matchAll(/<polylist[^>]*>([\s\S]*?)<\/polylist>/g)]
if(polys.length!==1)throw Error('Ghost expects exactly one polylist, got '+polys.length)
const inputs={}
for(const m of polys[0][1].matchAll(/<input semantic="(\w+)" source="([^"]+)"[^>]*?offset="(\d+)"/g))
  inputs[m[1]]={source:m[2],offset:+m[3]}
const stride=Math.max(...Object.values(inputs).map(i=>i.offset))+1
const counts=polys[0][1].match(/<vcount>([^<]+)<\/vcount>/)[1].trim().split(/\s+/).map(Number)
const pArr=polys[0][1].match(/<p>([^<]+)<\/p>/)[1].trim().split(/\s+/).map(Number)
{
  const sum=counts.reduce((a,b)=>a+b,0)
  if(sum*stride!==pArr.length)throw Error('vcount sums to '+sum+' but <p> holds '+(pArr.length/stride)+' corners')
}
let cursor=0
const tri=[]
for(const n of counts){
  const poly=[]
  for(let k=0;k<n;k++)poly.push(cursor+k*stride)
  cursor+=n*stride
  for(let k=1;k<n-1;k++)tri.push(poly[0],poly[k],poly[k+1])
}
const corners=tri.length
const tris=corners/3
if(!Number.isInteger(tris))throw Error('Fan triangulation did not end in whole triangles')
const posA=sources[vertSrc].array
const norA=sources[inputs.NORMAL.source].array
const uvA=sources[inputs.TEXCOORD.source].array
const nv=sources[vertSrc].count
console.log('parsed: verts',nv,'polys',counts.length,'tris',tris,'inputs',Object.keys(inputs).join(','),'stride',stride)

// --- Skin ---
const skin=dae.slice(dae.indexOf('<skin'),dae.indexOf('</skin>'))
const jnSrc=skin.match(/<input semantic="JOINT" source="([^"]+)"/)[1]
const jn=(sources[jnSrc]?.array??nameArray(jnSrc+'-array')).map(n=>String(n).trim())
const jnUnmapped=jn.filter(n=>!MAP[n])
if(jnUnmapped.length)console.log('joint names the MAP misses:',jnUnmapped)
const ibmRow=[...skin.match(/<float_array[^>]*>([^<]+)/)[1].trim().split(/\s+/).map(Number)]
const vw=skin.slice(skin.indexOf('<vertex_weights'),skin.indexOf('</vertex_weights>'))
const vcount=vw.match(/<vcount>([^<]+)<\/vcount>/)[1].trim().split(/\s+/).map(Number)
const vIdx=vw.match(/<v>([^<]+)<\/v>/)[1].trim().split(/\s+/).map(Number)
const wOff=+vw.match(/semantic="JOINT" source="[^"]+" offset="(\d+)"/)[1]
const wtOff=+vw.match(/semantic="WEIGHT" source="[^"]+" offset="(\d+)"/)[1]
const wStride=wtOff+1
const wArr=sources[vw.match(/semantic="WEIGHT" source="([^"]+)"/)[1]].array
console.log('skin: joints',jn.length,'weight entries',vcount.length)

// --- Frame fix: Z-up, facing -Y -> Y-up, facing +Z; V flipped. ---
const fix=v=>new T.Vector3(v[0],v[2],-v[1])

// --- Bind matrices: Collada rows -> three columns, inverted. ---
const fromRow=a=>{const m=[];for(let c=0;c<4;c++)for(let r=0;r<4;r++)m[c*4+r]=a[r*4+c];return m}
const world=jn.map((_,i)=>new T.Matrix4().fromArray(fromRow(ibmRow.slice(i*16,(i+1)*16))).invert())
const bindP={};jn.forEach((n,i)=>{bindP[n]=fix([world[i].elements[12],world[i].elements[13],world[i].elements[14]])})
console.log('hip at',bindP.Clown001Pelvis.toArray().map(v=>v.toFixed(3)).join(' '),
  'head at',bindP.Clown001Head.toArray().map(v=>v.toFixed(3)).join(' '))
const unmapped=jn.filter(n=>!MAP[n])
if(unmapped.length)throw Error('Unmapped Clown joints: '+unmapped.join(', '))
if(bindP.Clown001Pelvis.y<.5||bindP.Clown001Pelvis.y>1.2)throw Error('Hip height implausible')
// The facing guards: after the fix the head rises above the hips and the
// LEFT collarbone sits at +X (Gwen's convention). A source facing the
// other way, or a mirrored rig, trips these and stops the build.
if(bindP.Clown001Head.y<=bindP.Clown001Pelvis.y)throw Error('Head is not above the hips')
if(bindP.Clown001LArmCollarbone.x<=bindP.Clown001RArmCollarbone.x)
  throw Error('Left collarbone is not at +X — the file faces the other way')

// --- Layout skeleton from the mapped bind positions. ---
const len=(a,b)=>bindP[a].distanceTo(bindP[b])
const scale={
  hand:len('Clown001LArmPalm','Clown001LArm2')/.25,
  arm:len('Clown001LArm1','Clown001LArmCollarbone')/.13,
  calf:len('Clown001LLeg2','Clown001LLeg1')/.42,
  foot:len('Clown001LLegDigit01','Clown001LLegAnkle')/Math.hypot(.06,.13),
  head:len('Clown001Head','Clown001Neck')/.08,
}
for(const [k,v] of Object.entries(scale))
  if(!(v>.3&&v<3))throw Error('Implausible proportion '+k+': '+v.toFixed(2))
const SYNTH={
  head_end:'head',jaw:'head',jaw_end:'head',eye:'head',eye_end:'head',
  mouth:'head',eyelid:'head',eyelid_end:'head',eyebrow:'head',
  upperarm_twist:'arm',lowerarm_twist:'arm',lowerleg_twist:'calf',
  upperleg_twist:'calf',foot_end:'foot',
}
const fingerRe=/^(thumb|index|middle|ring|pinky)(_\d\d?|_end)?$/
const W={}
for(const name of names){
  const [parent,x,y,z]=tree[name]
  const base=name.endsWith('_l')||name.endsWith('_r')?name.slice(0,-2):name
  const mapped=Object.entries(MAP).find(([,v])=>v===name)
  if(mapped)W[name]=bindP[mapped[0]].clone()
  else if(base==='root')W[name]=new T.Vector3(0,0,0)
  else{
    const key=SYNTH[base]??(fingerRe.test(base)?'hand':undefined)
    if(key===undefined)throw Error('No scale for '+name)
    W[name]=W[parent].clone().add(new T.Vector3(x,y,z).multiplyScalar(scale[key]))
  }
}
const local={}
for(const name of names){
  const [parent]=tree[name]
  local[name]=W[name].clone();if(parent)local[name].sub(W[parent])
}
const order=names.slice()
const newWorld=order.map(name=>{
  const chain=[];let cur=name
  while(cur){chain.unshift(cur);cur=tree[cur][0]}
  const m=new T.Matrix4().identity()
  for(const c of chain)m.multiply(new T.Matrix4().makeTranslation(local[c].x,local[c].y,local[c].z))
  return m
})
// Bind audit: the rebuilt tree must reproduce the inverse binds exactly.
{
  const out=new Float32Array(order.length*16)
  order.forEach((name,i)=>newWorld[i].clone().invert().toArray(out,i*16))
  let dev=0
  order.forEach((name,i)=>{
    // A synthesized bone's inverse bind is its own tree matrix by
    // construction; the check that matters is the MAPPED bones: their
    // newWorld must sit exactly where the source's bind put them.
    const key=Object.keys(MAP).find(k=>MAP[k]===name)
    if(!key)return
    const src=bindP[key]
    const got=newWorld[i].elements
    dev=Math.max(dev,Math.abs(got[12]-src.x),Math.abs(got[13]-src.y),Math.abs(got[14]-src.z))
  })
  if(dev>1e-9)throw Error('Bind audit off by '+dev)
  console.log('bind audit: mapped positions exact ('+dev.toExponential(1)+')')
}

// --- Weights per POSITION vertex. ---
const wOf=new Array(nv)
{
  let cursor=0
  for(let v=0;v<nv;v++){
    const acc={}
    for(let k=0;k<vcount[v];k++){
      const name=MAP[jn[vIdx[cursor+k*wStride+wOff]]]
      acc[name]=(acc[name]??0)+wArr[vIdx[cursor+k*wStride+wtOff]]
    }
    cursor+=vcount[v]*wStride   // joint+weight pairs per weight slot
    const top=Object.entries(acc).sort((a,b)=>b[1]-a[1]).slice(0,4)
    let sum=0;for(const [,w] of top)sum+=w
    wOf[v]=top.map(([n,w])=>[order.indexOf(n),w/sum])
  }
}
// --- Unweld: one mesh vertex per (position, normal, uv) corner. ---
const P=[],N=[],UV=[],IX=[],posOf=[]
const slotOf=new Map()
const pv=i=>pArr[tri[i]+inputs.VERTEX.offset]
const pn=i=>pArr[tri[i]+inputs.NORMAL.offset]
const pu=i=>pArr[tri[i]+inputs.TEXCOORD.offset]
for(let t=0;t<tris;t++)for(let c=0;c<3;c++){
  const i=t*3+c
  const key=pv(i)+'/'+pn(i)+'/'+pu(i)
  let slot=slotOf.get(key)
  if(slot===undefined){
    slot=P.length/3
    slotOf.set(key,slot)
    const p=fix([posA[pv(i)*3],posA[pv(i)*3+1],posA[pv(i)*3+2]])
    P.push(p.x,p.y,p.z)
    const n=fix([norA[pn(i)*3],norA[pn(i)*3+1],norA[pn(i)*3+2]]).normalize()
    N.push(n.x,n.y,n.z)
    UV.push(uvA[pu(i)*2],1-uvA[pu(i)*2+1])   // Collada V up -> glTF V down
    posOf.push(pv(i))
  }
  IX.push(slot)
}
const count=P.length/3
console.log('unwelded ->',count,'mesh vertices')
const newIdx=new Uint16Array(count*4),newWt=new Float32Array(count*4)
let lost=0
for(let v=0;v<count;v++){
  const top=wOf[posOf[v]]
  let sum=0;for(const [,w] of top)sum+=w
  for(let k=0;k<4;k++){
    newIdx[v*4+k]=k<top.length?top[k][0]:0
    newWt[v*4+k]=k<top.length?top[k][1]:0
  }
  const s=newWt[v*4]+newWt[v*4+1]+newWt[v*4+2]+newWt[v*4+3]
  if(Math.abs(s-1)>.01)lost++
}
if(lost)throw Error(lost+' vertices lost weight in the rebind')
const slots=new Set(newIdx)
console.log('reweighted',count,'vertices; slots now',slots.size,'of',order.length)
if(Math.max(...newIdx)>=order.length)throw Error('A slot index is out of range')
console.log('slots:',[...slots].map(i=>order[i]).join(' '))

// --- Assemble the glTF document. ---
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
const jpeg=await sharp(TEX).resize(1024,1024)
  .jpeg({quality:92,mozjpeg:true,chromaSubsampling:'4:4:4'}).toBuffer()
const tex=doc.createTexture('suit').setImage(jpeg).setMimeType('image/jpeg')
material.setBaseColorTexture(tex).setBaseColorFactor([1,1,1,1])
// The remapped skin slots go ON the primitive: without them the mesh
// renders unskinned (the probe catches an absent JOINTS_0 loudly).
const idxNew=doc.createAccessor('joints').setType('VEC4').setArray(newIdx).setBuffer(buffer)
const wtNew=doc.createAccessor('weights').setType('VEC4').setArray(newWt).setBuffer(buffer)
const mesh=doc.createMesh('ghost').addPrimitive(
  doc.createPrimitive().setAttribute('POSITION',accPos)
    .setAttribute('NORMAL',accNrm).setAttribute('TEXCOORD_0',accUv)
    .setAttribute('JOINTS_0',idxNew).setAttribute('WEIGHTS_0',wtNew)
    .setIndices(accIdx).setMaterial(material).setMode(4))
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
const ibmOut=new Float32Array(order.length*16)
order.forEach((name,i)=>newWorld[i].clone().invert().toArray(ibmOut,i*16))
const ibmNew=doc.createAccessor('binds').setType('MAT4').setArray(ibmOut).setBuffer(buffer)
const skinNew=doc.createSkin('rig').setInverseBindMatrices(ibmNew)
for(const name of order)skinNew.addJoint(nodes[name])
const scene=doc.createScene('ghost')
scene.addChild(nodes.root)
scene.addChild(doc.createNode('Ghost Spider').setMesh(mesh).setSkin(skinNew))
doc.setLogger(new Logger(Logger.Verbosity.ERROR))
await doc.transform(prune(),dedup(),unpartition(),
  meshopt({encoder:MeshoptEncoder,level:'high',quantizePosition:16,quantizeNormal:12,quantizeTexcoord:15}))
scene.addChild(doc.createNode('native-person'))
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({'meshopt.encoder':MeshoptEncoder,'meshopt.decoder':MeshoptDecoder})
const bytes=Buffer.from(await io.writeBinary(doc))
const end=20+bytes.readUInt32LE(12)
const descriptor=JSON.parse(bytes.subarray(20,end).toString())
const bin=bytes.subarray(end+8)
if(descriptor.meshes.length!==1||descriptor.skins?.length!==1||
  descriptor.animations?.length)throw Error('Unexpected native pack')
if(!descriptor.nodes.some(n=>n.name==='native-person'))throw Error('No marker node')
const jnOut=descriptor.skins[0].joints.map(i=>descriptor.nodes[i].name)
if(jnOut.length!==order.length||!jnOut.includes('hip'))throw Error('Unexpected joints: '+jnOut.length)
const index=Buffer.from(JSON.stringify({paintings:[],descriptor}))
const header=Buffer.alloc(4)
header.writeUInt32LE(index.length)
const pack=Buffer.concat([header,index,bin])
await mkdir('out/people',{recursive:true})
await writeFile('out/people/ghost.bin',pack)
console.log('Native ghost pack',Math.round(pack.length/1024)+' KiB,',
  jnOut.length,'joints, no clips, marker node set')
