// Build the Spider-Man character pack from the supplied game archive files.
//
//   node scripts/spider.mjs
//
// Reads (never committed — see docs/plans/SPIDER-ANIMATION.md §6):
//   out/scans/spiderman/spiderman-animations.gltf
//   out/scans/spiderman/spiderman-animations.bin
//   out/scans/spiderman/spiderman_d.png
// Writes out/people/spider.bin in the person-pack container
// (u32 json length, JSON descriptor, binary block), which vite serves and
// src/load.js person() reads like any other person pack.
//
// Only the clips the animation controller plays are kept; channels on
// non-skinned helper nodes are dropped (the Bip001 root is kept: its
// translation carries the body's own rise and fall). The diffuse texture is
// resized and embedded; the mesh is meshopt-compressed like the scene pack.
import {readFile,writeFile,mkdir,access} from 'node:fs/promises'
import {NodeIO,Logger} from '@gltf-transform/core'
import {ALL_EXTENSIONS} from '@gltf-transform/extensions'
import {dedup,meshopt,prune,resample} from '@gltf-transform/functions'
import {joinPrimitives} from '@gltf-transform/functions'
import {MeshoptEncoder,MeshoptDecoder} from 'meshoptimizer'
import sharp from 'sharp'

// The controller's clip table (src/player/spider/clips.js names).
const CLIPS = ['idle','walk','run','run_stop','crouch_basic','jump_from_idle',
  'jump_from_idle_start','jump_from_run','jump_from_run_start','jump_from_idle_high',
  'parkour_land_small','parkour_land_big','jump_over_obstacle1','idle_to_wall_idle',
  'wall_idle','wall_run','wall_move_to_ground','swing_start_basic','swing_basic_idle',
  'swing_basic_headdown','swing_dive','swing_quit','grapple_to_run']

const SOURCE = 'out/scans/spiderman/spiderman-animations.gltf'

await Promise.all([MeshoptEncoder.ready,MeshoptDecoder.ready])
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({'meshopt.encoder':MeshoptEncoder,'meshopt.decoder':MeshoptDecoder})

async function exists(path){try{await access(path);return true}catch{return false}}

function split(bytes){
  const end=20+bytes.readUInt32LE(12)
  const descriptor=JSON.parse(bytes.subarray(20,end))
  if(bytes.toString('ascii',end+4,end+7)!=='BIN'||
    bytes.readUInt32LE(end)+end+8!==bytes.length||
    [...descriptor.buffers,...descriptor.images].some(x=>x.uri))throw Error('Invalid scene block')
  return {descriptor,bytes:bytes.subarray(end+8)}
}

async function pack(){
  if(!await exists(SOURCE))throw Error('Missing '+SOURCE+' — put the archive files there (see docs/plans/SPIDER-ANIMATION.md).')
  const doc=await io.read(SOURCE)
  const root=doc.getRoot()

  // Rig facts, verified against the study in docs/plans/SPIDER-ANIMATION.md §2.
  const skins=root.listSkins()
  if(root.listMeshes().length!==1||skins.length!==1||root.listMaterials().length!==1)
    throw Error('Unexpected spider rig: meshes/skins/materials')
  const joints=skins[0].listJoints()
  const names=new Set(joints.map(j=>j.getName()))
  if(!names.has('Bip001_Pelvis'))throw Error('Unexpected spider skeleton: no Bip001_Pelvis')

  // The exporter ships the mesh as two primitives (the body and the eye
  // lenses) over shared vertices; the game wants one figure, as the scan is.
  // The primitives join into one, so every page that draws this mesh — the
  // player and the crowd's copies of it — draws the whole figure at once.
  const spiderMesh=root.listMeshes()[0]
  const primitives=spiderMesh.listPrimitives()
  if(primitives.length>1){
    const joined=joinPrimitives(primitives)
    for(const prim of primitives)spiderMesh.removePrimitive(prim)
    spiderMesh.addPrimitive(joined)
  }
  if(spiderMesh.listPrimitives().length!==1)
    throw Error('Unexpected spider mesh after join')
  // One diffuse texture, resized and embedded; no other maps are referenced.
  const material=root.listMaterials()[0]
  const color=material.getBaseColorTexture()
  if(!color)throw Error('Unexpected spider material: no base color texture')
  const jpeg=await sharp(color.getImage()).resize(1024,1024)
    .jpeg({quality:92,mozjpeg:true,chromaSubsampling:'4:4:4'}).toBuffer()
  color.setImage(jpeg).setMimeType('image/jpeg')

  // Keep only the clips the controller plays; every other animation goes.
  const kept=[]
  for(const animation of root.listAnimations()){
    if(CLIPS.includes(animation.getName()))kept.push(animation)
    else animation.dispose()
  }
  const missing=CLIPS.filter(name=>!kept.some(a=>a.getName()===name))
  if(missing.length)throw Error('Missing clips: '+missing.join(', '))

  // Drop channels on nodes that are neither skin joints nor the Bip001 root:
  // they are exporter helpers (Footsteps, Forearm, camera/enemy points) whose
  // transforms no skinned vertex follows.
  const jointsAndRoot=new Set([...joints])
  for(const node of root.listNodes())if(node.getName()==='Bip001')jointsAndRoot.add(node)
  let dropped=0
  for(const animation of kept)
    for(const channel of animation.listChannels())
      if(!jointsAndRoot.has(channel.getTargetNode())){channel.dispose();dropped++}
  if(dropped===0)throw Error('No helper channels found: unexpected channel layout')

  // Root-motion guard: the character must stay put. Bip001's translation
  // carries the body's own motion — the rise and fall of a crouch, the
  // forward lean of a run, the lunge of a takeoff — all kept, because they
  // are the pose and the motor's motion dominates them. What is frozen,
  // whole, at the clip's first sample, is the net drift a clip was baked
  // with: swing_quit's metre of release drop and its like, which would
  // double-apply under the motor's authority. The crossfade lands on the
  // pose the clip started from either way.
  const frozen=[]
  for(const animation of kept){
    for(const channel of animation.listChannels()){
      const node=channel.getTargetNode()
      if(node.getName()!=='Bip001'||channel.getTargetPath()!=='translation')continue
      const output=channel.getSampler().getOutput()
      const samples=output.getArray()
      const first=[samples[0],samples[1],samples[2]]
      const last=samples.slice(samples.length-3)
      const net=Math.hypot(last[0]-first[0],last[1]-first[1],last[2]-first[2])
      if(net>35){
        for(let i=0;i<samples.length;i+=3){samples[i]=first[0];samples[i+1]=first[1];samples[i+2]=first[2]}
        frozen.push(animation.getName())
      }
    }
  }
  if(frozen.length)console.log('Root drift frozen at first sample:',frozen.join(', '))

  const {descriptor,bytes}=split(Buffer.from(await (async()=>{
    doc.setLogger(new Logger(Logger.Verbosity.ERROR))
    // SPIDER_TRANSFORM=none skips packing transforms (a bisect aid for the
    // attribute pipeline); the default matches the scene pack's.
    const mode=process.env.SPIDER_TRANSFORM??'full'
    if(mode==='none')return io.writeBinary(doc)
    const steps=[prune(),...(mode==='nodup'?[]:[dedup()]),resample(),
      meshopt({encoder:MeshoptEncoder,level:'high',quantizePosition:16,quantizeNormal:12,quantizeTexcoord:15})]
    await doc.transform(...steps)
    return io.writeBinary(doc)
  })()))
  if(descriptor.meshes.length!==1||descriptor.skins?.length!==1||
    descriptor.images.length!==1||!descriptor.extensionsRequired.includes('EXT_meshopt_compression')||
    !descriptor.animations.some(a=>a.name==='idle'))throw Error('Unexpected spider pack')
  const index=Buffer.from(JSON.stringify({paintings:[],descriptor}))
  const header=Buffer.alloc(4)
  header.writeUInt32LE(index.length)
  const pack=Buffer.concat([header,index,bytes])
  await mkdir('out/people',{recursive:true})
  await writeFile('out/people/spider.bin',pack)

  // Report: what shipped, and how the clip set behaves.
  const list=descriptor.animations.map(a=>{
    const input=a.samplers[a.channels[0].sampler].input
    const acc=descriptor.accessors[input]
    return {name:a.name,channels:a.channels.length,
      seconds:+(acc.max[0]-(acc.min[0]||0)).toFixed(3)}
  }).sort((a,b)=>a.name<b.name?-1:1)
  const jointsInPack=descriptor.skins[0].joints.length
  console.log('Spider pack',Math.round(pack.length/1024)+' KiB,',
    jointsInPack,'joints,',list.length,'clips,',dropped,'helper channels dropped')
  for(const a of list)console.log(' ',a.name.padEnd(24),a.seconds+'s',a.channels+'ch')
}

await pack()
