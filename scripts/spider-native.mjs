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
// character has. The archive's own takes ride along: every clip the
// controller can play is retargeted onto the layout bones (world turns
// relative to each joint's bind, so the two rigs' frame difference
// cancels), and named asm2-<state> — the player's clip layer plays them
// over the procedural pose.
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

const SOURCE='out/scans/spiderman/spiderman-animations.gltf'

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

// Bake the archive's own clips onto the layout skeleton — every state the
// controller (src/player/spider/clips.js) can play, so the player plays his
// own originals in every state: the ground gait, the stop and the perch, the
// takeoff and landing family, the vault, the wall family, the whole swing
// family, the rise/fall/dive air, and the zip. One clip per controller
// state, with grapple_flying_idle_loop riding along as the zip flight loop
// (the controller's chain names grapple_to_run there — a launch transition,
// not a loop; the player's layer maps it). The archive has no swimming —
// the controller's swim chain walks down to idle, as documented.
const CLIPS=['idle','walk','run','run_stop','crouch_basic','jump_from_idle',
  'jump_from_idle_start','jump_from_run_start','jump_from_idle_high',
  'parkour_land_small','parkour_land_big','jump_over_obstacle1',
  'idle_to_wall_idle','wall_idle','wall_run','wall_move_to_ground',
  'swing_start_basic','swing_basic_idle','swing_basic_headdown','swing_dive',
  'swing_quit','grapple_to_run','grapple_flying_idle_loop']
const BAKE_HZ=30

// The Biped tree and rest locals, read before any node goes away. The
// archive's scene frame (the Spider-Man node: turned -90° about X, scaled
// .01) differs from the mesh frame the layout bones and their inverse binds
// live in, so the pelvis's positions come out through that matrix; the
// rotations ride on world turns relative to each joint's own bind, which
// the frame cancels.
const animByName=new Map(root.listAnimations().map(a=>[a.getName(),a]))
{
  const missing=CLIPS.filter(n=>!animByName.has(n))
  if(missing.length)throw Error('Archive misses clips: '+missing.join(', '))
}
const allNodes=root.listNodes()
const nodeByName=n=>allNodes.find(x=>x.getName()===n)
const chainCache=new Map()
const chainOfBiped=n=>{
  if(!chainCache.has(n)){
    const ch=[];let cur=nodeByName(n)
    while(cur){ch.unshift(cur);cur=cur.getParentNode()}
    chainCache.set(n,ch)
  }
  return chainCache.get(n)
}
// Everything above the Biped root: the archive's frame, the mesh frame the
// layout bones live in.
const frameMatrix=(()=>{
  let m=new T.Matrix4()
  for(const n of chainOfBiped('Bip001').slice(0,-1))
    m.multiply(new T.Matrix4().compose(
      new T.Vector3(...n.getTranslation()),
      new T.Quaternion(...n.getRotation()),
      new T.Vector3(...n.getScale())))
  return m
})()
const restRot=n=>new T.Quaternion(...n.getRotation())
const samplerRot=(anim,name)=>{
  const c=anim.listChannels().find(c=>c.getTargetNode()?.getName()===name&&c.getTargetPath()==='rotation')
  if(!c)return null
  const s=c.getSampler()
  return {times:s.getInput().getArray(),out:s.getOutput().getArray(),
    interp:s.getInterpolation()??'LINEAR'}
}
const samplerPos=(anim,name)=>{
  const c=anim.listChannels().find(c=>c.getTargetNode()?.getName()===name&&c.getTargetPath()==='translation')
  if(!c)return null
  const s=c.getSampler()
  return {times:s.getInput().getArray(),out:s.getOutput().getArray()}
}
const sampleQ=(s,t)=>{
  const at=i=>new T.Quaternion(s.out[i*4],s.out[i*4+1],s.out[i*4+2],s.out[i*4+3])
  if(s.times.length===1||t<=s.times[0])return at(0)
  const last=s.times.length-1
  if(t>=s.times[last])return at(last)
  let i=0;while(i<last&&s.times[i+1]<t)i++
  return new T.Quaternion().slerpQuaternions(at(i),at(i+1),
    s.interp==='STEP'?0:(t-s.times[i])/(s.times[i+1]-s.times[i]||1))
}
const sampleV=(s,t)=>{
  const at=i=>new T.Vector3(s.out[i*3],s.out[i*3+1],s.out[i*3+2])
  if(s.times.length===1||t<=s.times[0])return at(0)
  const last=s.times.length-1
  if(t>=s.times[last])return at(last)
  let i=0;while(i<last&&s.times[i+1]<t)i++
  return at(i).lerp(at(i+1),(t-s.times[i])/(s.times[i+1]-s.times[i]||1))
}
const worldRot=(anim,n,t)=>{
  let acc=new T.Quaternion(0,0,0,1)
  for(const nd of chainOfBiped(n)){
    const s=samplerRot(anim,nd.getName())
    acc.multiply(s?sampleQ(s,t):restRot(nd))
  }
  return acc
}
const bindRot=n=>{
  let acc=new T.Quaternion(0,0,0,1)
  for(const nd of chainOfBiped(n))acc.multiply(restRot(nd))
  return acc
}
const worldPos=(anim,n,t)=>{
  const m=new T.Matrix4()
  for(const nd of chainOfBiped(n)){
    const rs=samplerRot(anim,nd.getName()),ps=samplerPos(anim,nd.getName())
    m.multiply(new T.Matrix4().compose(
      ps?sampleV(ps,t):new T.Vector3(...nd.getTranslation()),
      rs?sampleQ(rs,t):restRot(nd),
      new T.Vector3(...nd.getScale())))
  }
  return new T.Vector3().setFromMatrixPosition(m)
}
const mappedBones=[...new Set(Object.values(MAP))]
const identity=new T.Quaternion(0,0,0,1)
const bake={}
for(const clipName of CLIPS){
  const anim=animByName.get(clipName)
  const duration=Math.max(...anim.listSamplers().map(s=>{
    const a=s.getInput().getArray();return a.length?a[a.length-1]:0}))
  const steps=Math.max(1,Math.round(duration*BAKE_HZ))
  const times=new Float32Array(steps+1)
  for(let i=0;i<=steps;i++)times[i]=Math.min(duration,i/BAKE_HZ)
  const curves=new Map()
  for(const bone of mappedBones)curves.set(bone,new Float32Array((steps+1)*4))
  const hipPos=new Float32Array((steps+1)*3)
  for(let i=0;i<=steps;i++){
    const t=times[i]
    // Each mapped bone's world turn follows its Biped joint's animated
    // world rotation relative to that joint's own bind; the layout parent's
    // world obeys the same rule (its parent, inductively, down to the root,
    // which never turns), so the local quaternion solves from the parent's
    // relative world.
    const rel=new Map()
    for(const bone of mappedBones){
      const bip=Object.keys(MAP).find(k=>MAP[k]===bone)
      rel.set(bone,new T.Quaternion().multiplyQuaternions(
        worldRot(anim,bip,t),bindRot(bip).clone().invert()))
    }
    for(const bone of mappedBones){
      const pw=rel.get(tree[bone][0])??identity
      const local=pw.clone().invert().multiply(rel.get(bone))
      curves.get(bone).set([local.x,local.y,local.z,local.w],i*4)
    }
    const p=worldPos(anim,'Bip001_Pelvis',t).applyMatrix4(frameMatrix)
    hipPos.set([p.x,p.y,p.z],i*3)
  }
  bake[clipName]={times,curves,hipPos}
  console.log('baked',clipName,(steps+1),'keys over',duration.toFixed(3)+'s')
}
// The source's own channels and samplers go now — the retarget above read
// what it needed; leaving them would pin tens of thousands of accessor
// edges into the pack.
for(const a of root.listAnimations()){
  for(const c of a.listChannels())c.dispose()
  for(const sm of a.listSamplers())sm.dispose()
  a.dispose()
}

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

// The baked originals join the pack: one animation per clip, channels on
// the layout bones — every mapped bone's rotation plus the hip's position
// (the root motion the clip layer carries). The meshopt pass below
// quantizes them, as it does the skin.
{
  const buffer=root.listBuffers()[0]
  for(const [clipName,{times,curves,hipPos}] of Object.entries(bake)){
    const anim=doc.createAnimation('asm2-'+clipName)
    const timeAcc=doc.createAccessor(clipName+'-times').setType('SCALAR')
      .setArray(times).setBuffer(buffer)
    for(const bone of mappedBones){
      const acc=doc.createAccessor(clipName+'-'+bone).setType('VEC4')
        .setArray(curves.get(bone)).setBuffer(buffer)
      const sampler=doc.createAnimationSampler()
        .setInput(timeAcc).setOutput(acc)
      anim.addSampler(sampler)
      anim.addChannel(doc.createAnimationChannel()
        .setTargetNode(nodes[bone]).setTargetPath('rotation').setSampler(sampler))
    }
    const posAcc=doc.createAccessor(clipName+'-hip').setType('VEC3')
      .setArray(hipPos).setBuffer(buffer)
    const posSampler=doc.createAnimationSampler()
      .setInput(timeAcc).setOutput(posAcc)
    anim.addSampler(posSampler)
    anim.addChannel(doc.createAnimationChannel()
      .setTargetNode(nodes.hip).setTargetPath('translation').setSampler(posSampler))
  }
}

// The suit texture: resized and embedded, as the old pack had it.
const material=root.listMaterials()[0]
const color=material.getBaseColorTexture()
if(!color)throw Error('Unexpected spider material: no base color texture')
const jpeg=await sharp(color.getImage()).resize(1024,1024)
  .jpeg({quality:92,mozjpeg:true,chromaSubsampling:'4:4:4'}).toBuffer()
color.setImage(jpeg).setMimeType('image/jpeg')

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
if(!CLIPS.every(n=>descriptor.animations.some(a=>a.name==='asm2-'+n)))
  throw Error('Baked clips missing from the pack')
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
  jn.length,'joints,',CLIPS.length,'baked originals, marker node set')
