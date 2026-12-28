// Build the Spider-Man pack on the game's own rig.
//
//   node scripts/spider-native.mjs
//
// The other characters are rigged to the engine's joint layout
// (src/crowd/rig-layout.js: root/hip/spine_01/..., identity turns) and are
// posed directly by movement()/acrobat(). Spider-Man's archive ships a 3ds
// Max Biped skeleton (Bip001_*) with baked clips — a foreign rig, and every
// runtime translation of it (clip playback, the retarget bridge) showed
// seams: deformed hands, stiff swings, no native wall climb. So the pack is
// rebuilt here, offline, on the layout skeleton: the same joint names, the
// Biped's real joint positions (identity turns), the suit mesh reweighted
// onto the mapped joints — fingers collapsed into the hand, both forearm
// twists collapsed into the forearm, exactly the mitten hands every other
// character has — and no clips at all. The engine then animates him like
// anyone else.
//
// Reads  out/scans/spiderman/spiderman-animations.gltf (+ .bin, .png)
// Writes out/people/spider.bin (person-pack container)
import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {NodeIO,Logger} from '@gltf-transform/core'
import {ALL_EXTENSIONS} from '@gltf-transform/extensions'
import {joinPrimitives,prune,dedup} from '@gltf-transform/functions'
import {meshopt,unpartition} from '@gltf-transform/functions'
import {MeshoptEncoder,MeshoptDecoder} from 'meshoptimizer'
import sharp from 'sharp'
import * as T from 'three'
import {tree,names} from '../src/crowd/rig-layout.js'

// Any source with the Biped skeleton and the suit mesh works: the owner's
// archive (out/scans/spiderman/) or a GLTF extracted from an older pack
// (scripts/extract_spider_gltf.mjs, SPIDER_SOURCE=/tmp/spider-restore/...).
const SOURCE=process.env.SPIDER_SOURCE||'out/scans/spiderman/spiderman-animations.gltf'

// Biped joint -> layout joint. Both forearm twists carry the forearm's
// weights (the archive exports no separate forearm joint); the fingers'
// weights fold into the hand. The layout's remaining bones (root, the face,
// the finger chain, the twist and end bones) are synthesized from the tree
// offsets scaled to this body's proportions, and carry no weights.
const MAP={
  Bip001_Pelvis:'hip',Bip001_Spine:'spine_01',Bip001_Spine1:'spine_02',
  Bip001_Spine2:'spine_03',Bip001_Neck:'neck',Bip001_Head:'head',
}
for(const [side,x] of [['l',1],['r',-1]]){
  MAP['Bip001_'+(side==='l'?'L':'R')+'_Clavicle']='shoulder_'+side
  MAP['Bip001_'+(side==='l'?'L':'R')+'_UpperArm']='upperarm_'+side
  MAP['Bip001_'+(side==='l'?'L':'R')+'_ForeTwist']='lowerarm_'+side
  MAP['Bip001_'+(side==='l'?'L':'R')+'_ForeTwist1']='lowerarm_'+side
  MAP['Bip001_'+(side==='l'?'L':'R')+'_Hand']='hand_'+side
  for(let f=0;f<5;f++){
    MAP['Bip001_'+(side==='l'?'L':'R')+'_Finger'+f]='hand_'+side
    MAP['Bip001_'+(side==='l'?'L':'R')+'_Finger'+f+'1']='hand_'+side
    MAP['Bip001_'+(side==='l'?'L':'R')+'_Finger'+f+'2']='hand_'+side
  }
  MAP['Bip001_'+(side==='l'?'L':'R')+'_Thigh']='upperleg_'+side
  MAP['Bip001_'+(side==='l'?'L':'R')+'_Calf']='lowerleg_'+side
  MAP['Bip001_'+(side==='l'?'L':'R')+'_Foot']='foot_'+side
  MAP['Bip001_'+(side==='l'?'L':'R')+'_Toe0']='ball_'+side
}

await Promise.all([MeshoptEncoder.ready,MeshoptDecoder.ready])
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({'meshopt.encoder':MeshoptEncoder,'meshopt.decoder':MeshoptDecoder})

const doc=await io.read(SOURCE)
const root=doc.getRoot()
const skins=root.listSkins()
if(root.listMeshes().length!==1||skins.length!==1)throw Error('Unexpected spider rig')
const skin=skins[0]
const joints=skin.listJoints()
const bipNames=joints.map(j=>j.getName())
if(!bipNames.includes('Bip001_Pelvis'))throw Error('Unexpected spider skeleton')

// Every Biped joint must map; report the ones the mesh uses but the map
// misses, so a surprise joint fails loudly instead of shedding weights.
const unmapped=bipNames.filter(n=>!MAP[n])
if(unmapped.length)throw Error('Unmapped Biped joints: '+unmapped.join(', '))

// World bind matrices, from the skin's inverse binds.
const ibmAcc=skin.getInverseBindMatrices()
const ibm=ibmAcc.getArray()
if(!ibm||ibm.length<bipNames.length*16)throw Error('Unexpected inverse binds')
const bipWorld=bipNames.map((_,i)=>new T.Matrix4().fromArray(ibm,i*16).invert())

// Joint world positions in the bind frame.
const P=name=>{
  const i=bipNames.indexOf(name)
  if(i<0)throw Error('No Biped joint '+name)
  return new T.Vector3().setFromMatrixPosition(bipWorld[i])
}

// Proportions for the synthesized bones, from the mapped joints.
const len=(a,b)=>P(a).distanceTo(P(b))
const scale={
  hand:len('Bip001_L_Hand','Bip001_L_ForeTwist')/.25,
  arm:len('Bip001_L_UpperArm','Bip001_L_Clavicle')/.13,
  calf:len('Bip001_L_Calf','Bip001_L_Thigh')/.42,
  foot:len('Bip001_L_Toe0','Bip001_L_Foot')/Math.hypot(.06,.13),
  head:len('Bip001_Head','Bip001_Neck')/.08,
}
for(const [k,v] of Object.entries(scale))
  if(!(v>.3&&v<3))throw Error('Implausible proportion '+k+': '+v.toFixed(2))
// Which scale drives each synthesized bone's tree offset.
const SYNTH={
  head_end:'head',jaw:'head',jaw_end:'head',eye:'head',eye_end:'head',
  mouth:'head',eyelid:'head',eyelid_end:'head',eyebrow:'head',
  upperarm_twist:'arm',lowerarm_twist:'arm',lowerleg_twist:'calf',
  upperleg_twist:'calf',foot_end:'foot',
}
const fingerRe=/^(thumb|index|middle|ring|pinky)(_\d\d?|_end)?$/

// World position of each layout bone: mapped ones from the Biped bind,
// synthesized ones from the parent plus the scaled tree offset. The tree's
// offsets come pre-mirrored (the right side stores the negated x already).
const world={}
for(const name of names){
  const [parent,x,y,z]=tree[name]
  const side=name.endsWith('_l')?'l':name.endsWith('_r')?'r':null
  const base=side?name.slice(0,name.length-2):name
  if(Object.values(MAP).includes(name)){
    const bip=Object.keys(MAP).find(k=>MAP[k]===name)
    world[name]=P(bip)
  }else if(base==='root'){
    world[name]=new T.Vector3(0,0,0)
  }else{
    const key=SYNTH[base]??(fingerRe.test(base)?'hand':undefined)
    if(key===undefined)throw Error('No scale for '+name)
    world[name]=world[parent].clone().add(new T.Vector3(x,y,z).multiplyScalar(scale[key]))
  }
}

// Local positions (identity turns): world minus the parent's world.
const local={}
for(const name of names){
  const [parent]=tree[name]
  local[name]=world[name].clone()
  if(parent)local[name].sub(world[parent])
}

// New skin order = the layout names. New inverse binds from the rebuilt
// world matrices (identity rotations, so world = accumulated translations).
const order=names.slice()
const newWorld=order.map(name=>{
  // Accumulate down the tree: walk parents.
  const chain=[]
  let cur=name
  while(cur){chain.unshift(cur);cur=tree[cur][0]}
  const m=new T.Matrix4().identity()
  for(const c of chain)m.multiply(new T.Matrix4().makeTranslation(
    local[c].x,local[c].y,local[c].z))
  return m
})

// Mesh: join primitives, reweight JOINTS_0/WEIGHTS_0 onto the layout joints.
const mesh=root.listMeshes()[0]
const prims=mesh.listPrimitives()
if(prims.length>1){
  const joined=joinPrimitives(prims)
  for(const p of prims)mesh.removePrimitive(p)
  mesh.addPrimitive(joined)
}
const prim=mesh.listPrimitives()[0]
const idxAcc=prim.getAttribute('JOINTS_0')
const wtAcc=prim.getAttribute('WEIGHTS_0')
const count=idxAcc.getCount()
const oldIdx=idxAcc.getArray()
const oldWt=wtAcc.getArray()
const comp=idxAcc.getElementSize()
const newIdx=new Uint16Array(count*4)
const newWt=new Float32Array(count*4)
for(let v=0;v<count;v++){
  const acc={}
  for(let k=0;k<comp;k++){
    const name=MAP[bipNames[oldIdx[v*comp+k]]]
    acc[name]=(acc[name]??0)+oldWt[v*comp+k]
  }
  const top=Object.entries(acc).sort((a,b)=>b[1]-a[1]).slice(0,4)
  let sum=0;for(const [,w] of top)sum+=w
  for(let k=0;k<4;k++){
    newIdx[v*4+k]=k<top.length?order.indexOf(top[k][0]):0
    newWt[v*4+k]=k<top.length?top[k][1]/sum:0
  }
}
// Write the remapped slots back: the join kept the Biped's own joint
// indices, which mean nothing in the layout skin.
const idxNew=doc.createAccessor('joints').setType('VEC4')
  .setArray(newIdx).setBuffer(root.listBuffers()[0])
const wtNew=doc.createAccessor('weights').setType('VEC4')
  .setArray(newWt).setBuffer(root.listBuffers()[0])
prim.setAttribute('JOINTS_0',idxNew)
prim.setAttribute('WEIGHTS_0',wtNew)

console.log('reweighted',count,'vertices; slots now',
  new Set(newIdx).size,'of',order.length,'bones')

// Bake the archive's animation onto the layout skeleton, so every state
// the controller (src/player/spider/clips.js) can reach plays his own
// bank's original clip — the whole state machine, not just the ground
// gait: the takeoffs, the rise and the fall, the dive, the landings, the
// vault, the wall family, the swing family and the zip. Every name is a
// bank clip (verified against out/scans/spiderman/spiderman-animations.gltf)
// and every name the chains walk down. Swim has no bank take (documented
// limitation in the controller) and falls back to the idle loop.
const CLIPS=[
  // the ground gait and its stop
  'idle','walk','run','run_stop','crouch_basic',
  // the air: takeoffs, rise, fall, dive
  'jump_from_idle_start','jump_from_run_start','jump_from_idle',
  'jump_from_idle_high','swing_dive',
  // the ground arrivals and the vault
  'parkour_land_small','parkour_land_big','jump_over_obstacle1',
  // the wall family
  'idle_to_wall_idle','wall_idle','wall_run','wall_move_to_ground',
  // the swing family and the zip
  'swing_start_basic','swing_basic_idle','swing_basic_headdown',
  'swing_quit','grapple_to_run',
  // the zip's loop: the state's chain names the one-shot zip-to-run
  // transition; the flying loop is the take the loop state rides.
  'grapple_flying_idle_loop',
]
const BAKE_HZ=30

// The Biped tree and rest locals, read before any node goes away. The
// compose covers EVERY scene node — the rig hangs under non-Bip001
// ancestors (the exporter's Z-up wrapper) whose transforms the bind worlds
// include, so skipping them would skew every joint. The sanity check at
// the bottom of this block is the bake's foundation: my composed rest
// world must reproduce the skin's own bind worlds.
const allNodes=root.listNodes().filter(n=>n.getName())
const nodeParents={}
const walkTree=node=>{
  const name=node.getName()||''
  for(const c of node.listChildren()){
    const child=c.getName()||''
    if(child){nodeParents[child]=name}
    walkTree(c)
  }
}
walkTree(root.listScenes()[0],null)
const nodeRest=Object.fromEntries(allNodes.map(n=>[n.getName(),{
  t:n.getTranslation(),r:n.getRotation(),s:n.getScale()}]))
const nodeDepth=name=>{let d=0,c=name;while(nodeParents[c]){c=nodeParents[c];d++}return d}
const allOrder=allNodes.map(n=>n.getName()).sort((a,b)=>nodeDepth(a)-nodeDepth(b))
const bipNames2=allNodes.map(n=>n.getName()).filter(n=>/^Bip001(_|$)/.test(n))

// Source clip tracks: per clip, per node, per property — {times, values}.
const sourceAnims=root.listAnimations()
const bank={}
for(const a of sourceAnims){
  const tracks={}
  for(const ch of a.listChannels()){
    const node=ch.getTargetNode()
    if(!node||!nodeRest[node.getName()]||!/^Bip001(_|$)/.test(node.getName()))continue
    const sm=ch.getSampler()
    if(!sm?.getInput()||!sm.getOutput())continue
    tracks[node.getName()]??={}
    tracks[node.getName()][ch.getTargetPath()]={
      times:Array.from(sm.getInput().getArray()),
      values:Array.from(sm.getOutput().getArray())}
  }
  bank[a.getName()]=tracks
}

// Linear/slerp evaluation of one property at time t, rest as the fallback.
const qa=new T.Quaternion(),qb=new T.Quaternion()
const evalProp=(track,t,size,rest)=>{
  if(!track)return rest
  const {times,values}=track
  if(t<=times[0])return values.slice(0,size)
  const last=times.length-1
  if(t>=times[last])return values.slice(last*size,(last+1)*size)
  let lo=0,hi=last
  while(hi-lo>1){const m=(lo+hi)>>1;if(times[m]<=t)lo=m;else hi=m}
  const f=(t-times[lo])/(times[hi]-times[lo]),a=lo*size,b=hi*size
  if(size===4){
    qa.fromArray(values,a);qb.fromArray(values,b)
    return qa.slerp(qb,f).toArray()
  }
  const out=new Array(size)
  for(let k=0;k<size;k++)out[k]=values[a+k]*(1-f)+values[b+k]*f
  return out
}
const evalNode=(tracks,name,t)=>{
  const rest=nodeRest[name]||{t:[0,0,0],r:[0,0,0,1],s:[1,1,1]}
  return {t:evalProp(tracks[name]?.translation,t,3,rest.t),
    r:evalProp(tracks[name]?.rotation,t,4,rest.r),
    s:evalProp(tracks[name]?.scale,t,3,rest.s)}
}
// Rotation of a world matrix that may carry a uniform scale: normalize
// the basis columns, then read the quaternion (three assumes pure
// rotation otherwise).
const rotOf=m=>{
  const c=m.clone(),e=c.elements
  for(const col of [0,4,8]){
    const len=Math.hypot(e[col],e[col+1],e[col+2])||1
    e[col]/=len;e[col+1]/=len;e[col+2]/=len
  }
  return new T.Quaternion().setFromRotationMatrix(c)
}

// Compose world transforms down the Biped tree (scales are unit and
// ignored — a scaled Biped would skew the delta bake and fail the check).
const bipedCompose=(tracks,t)=>{
  const world={}
  for(const name of allOrder){
    const {t:tr,r:rot,s:sc}=evalNode(tracks,name,t)
    const m=new T.Matrix4().compose(new T.Vector3().fromArray(tr),
      new T.Quaternion().fromArray(rot),new T.Vector3().fromArray(sc))
    const parent=nodeParents[name]
    world[name]=parent&&world[parent]?world[parent].clone().multiply(m):m
  }
  return world
}
{
  const rest=bipedCompose({},0)
  let worst=0,worstName=''
  for(const bip of Object.keys(MAP)){
    const m=new T.Matrix4().copy(rest[bip])
      .multiply(bipWorld[bipNames.indexOf(bip)].clone().invert())
    const e=m.elements
    for(let k=0;k<16;k++){
      const dev=Math.abs(e[k]-(k%5===0?1:0))
      if(dev>worst){worst=dev;worstName=bip}
    }
  }
  if(worst>1e-4)throw Error('Biped rest compose diverges from the skin binds ('
    +worstName+' '+(worst*100).toFixed(4)+'%)')
}

// Bind rotations per mapped joint, from the skin's inverse binds; a MAP
// source that is not a skin joint (helper bones) takes its rotation from
// the composed rest, which the sanity check just proved equal to them.
const bipRestWorld=bipedCompose({},0)
const bipBindQ=Object.fromEntries(Object.keys(MAP).map(bip=>{
  const i=bipNames.indexOf(bip)
  return [bip,rotOf(i>=0?bipWorld[i]:bipRestWorld[bip])]
}))
const bipRootRest=new T.Vector3().setFromMatrixPosition(
  bipWorld[bipNames.indexOf('Bip001')]??bipRestWorld.Bip001)

// Layout tree helpers: parents from rig-layout, walked top-down.
const layoutParent=Object.fromEntries(names.map(n=>[n,tree[n][0]]))
const layoutDepth=name=>{let d=0,c=name;while(layoutParent[c]){c=layoutParent[c];d++}return d}
const layoutOrder=[...names].sort((a,b)=>layoutDepth(a)-layoutDepth(b))
const mappedBones=[...new Set(Object.values(MAP))]

// One baked clip: per mapped layout bone, the bind-relative world rotation
// of its Biped source, expressed in its layout parent's animated frame —
// identity at rest, so the pack's bind pose is never jumped out of. The
// hip also carries the pelvis's bounce with the Biped root's travel
// (forward motion) stripped: the game moves the character itself.
const bakeClip=name=>{
  const tracks=bank[name]
  if(!tracks)throw Error('The bank has no clip '+name)
  const dur=Math.max(0,...Object.values(tracks).flatMap(p=>
    Object.values(p).map(tr=>tr.times[tr.times.length-1])))
  if(!(dur>0))throw Error('Empty clip '+name)
  const n=Math.max(2,Math.round(dur*BAKE_HZ))
  const times=new Float32Array(n+1)
  for(let i=0;i<=n;i++)times[i]=i*dur/n
  const rots={},pos=new Float32Array((n+1)*3)
  const qW={},local={},wd={}
  for(let i=0;i<=n;i++){
    const world=bipedCompose(tracks,times[i])
    for(const bip of Object.keys(MAP))
      qW[bip]=rotOf(world[bip]).multiply(bipBindQ[bip].clone().invert())
    for(const bn of layoutOrder){
      const bip=Object.keys(MAP).find(k=>MAP[k]===bn)
      // world delta: the mapped bone's own, or its parent's for the
      // synthesized ones; the local delta that three writes is that world
      // delta pulled back into the parent's animated frame.
      const target=bip?qW[bip]:new T.Quaternion()
      const parent=layoutParent[bn]
      const pw=parent?wd[parent]??new T.Quaternion():new T.Quaternion()
      wd[bn]=pw.clone().multiply(target)
      local[bn]=pw.clone().invert().multiply(wd[bn])
    }
    for(const bn of mappedBones){
      if(!rots[bn])rots[bn]=new Float32Array((n+1)*4)
      local[bn].toArray(rots[bn],i*4)
    }
    const pelvis=world.Bip001_Pelvis,rootM=world.Bip001
    pos[i*3]=pelvis.elements[12]-rootM.elements[12]+bipRootRest.x
    pos[i*3+1]=pelvis.elements[13]-rootM.elements[13]+bipRootRest.y
    pos[i*3+2]=pelvis.elements[14]-rootM.elements[14]+bipRootRest.z
  }
  // A mapped joint that never leaves its bind carries no track at all.
  const used={}
  for(const bn of mappedBones){
    const arr=rots[bn]
    let moved=false
    for(let i=0;i<arr.length;i+=4)if(Math.abs(arr[i])+Math.abs(arr[i+1])
      +Math.abs(arr[i+2])>1e-5){moved=true;break}
    if(moved)used[bn]=arr
  }
  return {dur,times,rots:used,pos}
}
const BAKED=Object.fromEntries(CLIPS.map(name=>[name,bakeClip(name)]))
const bakedBones=[...new Set(CLIPS.flatMap(n=>Object.keys(BAKED[n].rots))),'hip']

// Rebuild the document: nodes, skin, mesh binding.
for(const s of root.listSkins())s.dispose()
for(const n of root.listNodes().filter(n=>n.getName()==='Bip001'||/^Bip001_/.test(n.getName())))n.dispose()
// The archive's mesh node (and any stand-ins holding the mesh) go too.
for(const n of root.listNodes())if(n.getMesh()===mesh)n.dispose()

const nodes={}
for(const name of order){
  const n=doc.createNode(name)
  // The translation is stored as-is and written verbatim: a plain array is
  // what the glTF JSON wants.
  n.setTranslation([local[name].x,local[name].y,local[name].z])
  nodes[name]=n
}
for(const name of order){
  const [parent]=tree[name]
  if(parent)nodes[parent].addChild(nodes[name])
}
const scene=root.listScenes()[0]
scene.addChild(nodes.root)

const ibmOut=new Float32Array(order.length*16)
order.forEach((name,i)=>{
  newWorld[i].clone().invert().toArray(ibmOut,i*16)
})
const ibmNew=doc.createAccessor('binds')
  .setType('MAT4').setArray(ibmOut).setBuffer(root.listBuffers()[0])
const skinNew=doc.createSkin('rig')
  .setInverseBindMatrices(ibmNew)
for(const name of order)skinNew.addJoint(nodes[name])

const meshNode=doc.createNode('Spider-Man')
meshNode.setMesh(mesh).setSkin(skinNew)
scene.addChild(meshNode)
// The suit texture: resized and embedded, as the old pack had it.
const material=root.listMaterials()[0]
const color=material.getBaseColorTexture()
if(!color)throw Error('Unexpected spider material: no base color texture')
const jpeg=await sharp(color.getImage()).resize(1024,1024)
  .jpeg({quality:92,mozjpeg:true,chromaSubsampling:'4:4:4'}).toBuffer()
color.setImage(jpeg).setMimeType('image/jpeg')

// The archive's own clips go — the channels and samplers first, an
// animation alone leaves them orphaned, still pinning tens of thousands
// of accessor edges — and the baked locomotion takes their place.
for(const a of sourceAnims){
  for(const c of a.listChannels())c.dispose()
  for(const sm of a.listSamplers())sm.dispose()
  a.dispose()
}
const buffer=root.listBuffers()[0]
for(const [name,baked] of Object.entries(BAKED)){
  const anim=doc.createAnimation('asm2-'+name)
  const tAcc=doc.createAccessor(name+'-times').setType('SCALAR')
    .setArray(baked.times).setBuffer(buffer)
  const trackOf=(array,type,nodeName,path)=>{
    const acc=doc.createAccessor(name+'-'+nodeName).setType(type)
      .setArray(array).setBuffer(buffer)
    const sm=doc.createAnimationSampler().setInput(tAcc).setOutput(acc)
    anim.addSampler(sm)
    anim.addChannel(doc.createAnimationChannel()
      .setTargetNode(nodes[nodeName]).setTargetPath(path).setSampler(sm))
  }
  for(const [bone,array] of Object.entries(baked.rots))
    trackOf(array,'VEC4',bone,'rotation')
  trackOf(baked.pos,'VEC3','hip','translation')
}

// Weights sanity: every vertex must still carry ~1.0 of total weight.
let bad=0
for(let v=0;v<count;v++){
  const s=newWt[v*4]+newWt[v*4+1]+newWt[v*4+2]+newWt[v*4+3]
  if(Math.abs(s-1)>.01)bad++
}
if(bad)throw Error(bad+' vertices lost weight in the rebind')

doc.setLogger(new Logger(Logger.Verbosity.ERROR))
await doc.transform(prune(),dedup(),unpartition(),
  meshopt({encoder:MeshoptEncoder,level:'high',quantizePosition:16,quantizeNormal:12,quantizeTexcoord:15}))
// The discriminator: a raw-mesh native rig, not a tailored person. Added
// after the transform, because prune() drops nodes nothing references.
scene.addChild(doc.createNode('spider-native'))
const bytes=Buffer.from(await io.writeBinary(doc))
const end=20+bytes.readUInt32LE(12)
const descriptor=JSON.parse(bytes.subarray(20,end).toString())
const bin=bytes.subarray(end+8)

if(descriptor.meshes.length!==1||descriptor.skins?.length!==1||
  descriptor.animations?.length!==CLIPS.length)throw Error('Unexpected native pack')
if(!descriptor.nodes.some(n=>n.name==='spider-native'))throw Error('No marker node')
const jn=descriptor.skins[0].joints.map(i=>descriptor.nodes[i].name)
if(jn.length!==order.length||!jn.includes('hip')||jn.includes('Bip001_Pelvis'))
  throw Error('Unexpected native joints: '+jn.length)

const index=Buffer.from(JSON.stringify({paintings:[],descriptor}))
const header=Buffer.alloc(4)
header.writeUInt32LE(index.length)
const pack=Buffer.concat([header,index,bin])
await mkdir('out/people',{recursive:true})
await writeFile('out/people/spider.bin',pack)
console.log('Native spider pack',Math.round(pack.length/1024)+' KiB,',
  jn.length,'joints,',CLIPS.length,'clips baked (asm2-'
    +CLIPS.join(', asm2-')+'), marker node set')
