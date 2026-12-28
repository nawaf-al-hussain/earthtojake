// The TASM2 spider pack, decoded into a THREE world the game's loader
// would build: bones, skin, skinned mesh, the baked asm2-* clips. Shared
// by the pose probe and the stick-figure renderer.
import {readFile,writeFile} from 'node:fs/promises'
import {mkdirSync} from 'node:fs'
import * as T from 'three'
import {NodeIO,Logger} from '@gltf-transform/core'
import {ALL_EXTENSIONS} from '@gltf-transform/extensions'
import {MeshoptEncoder,MeshoptDecoder} from 'meshoptimizer'

export async function buildSpiderWorld(packPath='out/people/spider.bin'){
// ---- decode the person pack: peel the container into a GLB, read it with
// gltf-transform (meshopt handled natively), and build the THREE world the
// game's loader would: bones, skin, skinned mesh, the baked clips. ----
const pack=await readFile('out/people/spider.bin')
const jsonLen=pack.readUInt32LE(0)
const index=JSON.parse(pack.subarray(4,4+jsonLen).toString('utf8'))
const bin=pack.subarray(4+jsonLen)
const d=index.descriptor
// a GLB: the descriptor as the JSON chunk, the bin as the BIN chunk
const jsonBytes=Buffer.from(JSON.stringify(d),'utf8')
const jsonPad=(4-jsonBytes.length%4)%4
const binPad=(4-bin.length%4)%4
const total=12+8+jsonBytes.length+jsonPad+8+bin.length+binPad
const glb=Buffer.alloc(total,0x20)   // GLB JSON chunks pad with spaces
glb.write('glTF',0,'ascii');glb.writeUInt32LE(2,4);glb.writeUInt32LE(total,8)
glb.writeUInt32LE(jsonBytes.length+jsonPad,12);glb.write('JSON',16,'ascii')
jsonBytes.copy(glb,20)
glb.writeUInt32LE(bin.length+binPad,20+jsonBytes.length+jsonPad)
glb.writeUInt32LE(0x004E4942,24+jsonBytes.length+jsonPad)
bin.copy(glb,28+jsonBytes.length+jsonPad)
mkdirSync('out/probe',{recursive:true})
await writeFile('out/probe/spider-pack.glb',glb)
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({'meshopt.encoder':MeshoptEncoder,'meshopt.decoder':MeshoptDecoder})
io.setLogger(new Logger(Logger.Verbosity.SILENT))
await Promise.all([MeshoptEncoder.ready,MeshoptDecoder.ready])
const gltfDoc=await io.read('out/probe/spider-pack.glb')
const docRoot=gltfDoc.getRoot()
console.log('gltf-transform read ok: nodes',docRoot.listNodes().length,
  'animations',docRoot.listAnimations().length,'skins',docRoot.listSkins().length)

// ---- build the THREE world from the gltf-transform doc ----
const objOf=new Map() // gltf node -> THREE object
for(const n of docRoot.listNodes()){
  const o=new T.Bone()
  o.name=n.getName()||('node'+objOf.size)
  o.position.fromArray(n.getTranslation())
  o.quaternion.fromArray(n.getRotation())
  o.scale.fromArray(n.getScale())
  objOf.set(n,o)
}
for(const n of docRoot.listNodes()){
  const o=objOf.get(n)
  for(const p of n.listChildren()){
    const c=objOf.get(p)
    if(c)o.add(c)
  }
}
const world=new T.Group();world.name='spider-world'
for(const n of docRoot.listScenes()[0].listChildren()){
  const o=objOf.get(n)
  if(o)world.add(o)
}
// skeleton
const skin=docRoot.listSkins()[0]
if(!skin)throw Error('pack has no skin')
const joints=skin.listJoints()
const ibmRaw=skin.getInverseBindMatrices().getArray()
const boneInverses=joints.map((j,i)=>{
  const m=new T.Matrix4();m.fromArray(Array.from(ibmRaw),i*16);return m})
const bones=joints.map(j=>objOf.get(j))
// mesh
const meshNode=docRoot.listNodes().find(n=>n.getMesh())
if(!meshNode)throw Error('pack has no mesh node')
const prim=meshNode.getMesh().listPrimitives()[0]
const geo=new T.BufferGeometry()
const attrOf=name=>prim.getAttribute(name)
{
  const pa=attrOf('POSITION')
  geo.setAttribute('position',new T.Float32BufferAttribute(Float32Array.from(pa.getArray()),3))
  const no=attrOf('NORMAL')
  if(no)geo.setAttribute('normal',new T.Float32BufferAttribute(Float32Array.from(no.getArray()),3))
  const uv=attrOf('TEXCOORD_0')
  if(uv)geo.setAttribute('uv',new T.Float32BufferAttribute(Float32Array.from(uv.getArray()),2))
  const si=attrOf('JOINTS_0'),sw=attrOf('WEIGHTS_0')
  const siRaw=si.getArray(),swRaw=sw.getArray()
  const si16=new Uint16Array(siRaw.length)
  for(let i=0;i<siRaw.length;i++)si16[i]=siRaw[i]
  geo.setAttribute('skinIndex',new T.Uint16BufferAttribute(si16,4))
  geo.setAttribute('skinWeight',new T.Float32BufferAttribute(Float32Array.from(swRaw),4))
  geo.setIndex(Array.from(prim.getIndices().getArray()))
}
const skinned=new T.SkinnedMesh(geo,new T.MeshBasicMaterial())
skinned.name='Spider-Man'
skinned.frustumCulled=false
const meshObj=objOf.get(meshNode)
skinned.position.copy(meshObj.position)
skinned.quaternion.copy(meshObj.quaternion)
skinned.scale.copy(meshObj.scale)
const meshParent=meshObj.parent
meshParent?.remove(meshObj)
meshParent?.add(skinned)
objOf.set(meshNode,skinned)
const skeleton=new T.Skeleton(bones,boneInverses)
skinned.bind(skeleton,new T.Matrix4())
const marker=new T.Object3D();marker.name='spider-native'
world.add(marker)
// clips: baked tracks -> THREE clips (times, quats, hip translation)
const clips=[]
for(const a of docRoot.listAnimations()){
  const tracks=[]
  for(const ch of a.listChannels()){
    const o=objOf.get(ch.getTargetNode())
    if(!o)continue
    const sm=ch.getSampler()
    const times=Array.from(sm.getInput().getArray())
    const out=sm.getOutput().getArray()
    if(ch.getTargetPath()==='rotation'){
      tracks.push(new T.QuaternionKeyframeTrack(o.name+'.quaternion',times,Array.from(out)))
    }else if(ch.getTargetPath()==='translation'){
      tracks.push(new T.VectorKeyframeTrack(o.name+'.position',times,Array.from(out)))
    }
  }
  clips.push(new T.AnimationClip(a.getName(),-1,tracks))
}
const asset={scene:world,animations:clips}
console.log('three world: bones',bones.length,'clips',clips.length)


return {world,bones,boneInverses,clips,asset:{scene:world,animations:clips}}
}
