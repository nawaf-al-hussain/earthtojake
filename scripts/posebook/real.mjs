// The real Carla rig from the deployed pack (extracted/scene.glb). Each
// compressed view is decoded here into one plain buffer.
import {readFileSync} from 'node:fs'
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js'
import {MeshoptDecoder} from 'meshoptimizer'
globalThis.self=globalThis
await MeshoptDecoder.ready
const raw=readFileSync(new URL('../../extracted/scene.glb',import.meta.url))
const n=raw.readUInt32LE(12), j=JSON.parse(raw.subarray(20,20+n)), src=raw.subarray(28+n)
delete j.images;delete j.textures;delete j.samplers;delete j.materials
delete j.extensionsUsed;delete j.extensionsRequired; j.extensionsUsed=j.extensionsRequired=['KHR_mesh_quantization']
for(const m of j.meshes)for(const p of m.primitives)delete p.material
const chunks=[]; let at=0
j.bufferViews=j.bufferViews.map(v=>{
  const e=v.extensions?.EXT_meshopt_compression, packed=src.subarray(v.byteOffset||0,(v.byteOffset||0)+v.byteLength)
  let data=packed
  if(e){data=new Uint8Array(e.count*v.byteStride);MeshoptDecoder.decodeGltfBuffer(data,e.count,v.byteStride,new Uint8Array(packed),e.mode,e.filter)}
  const out={buffer:0,byteOffset:at,byteLength:data.length}
  if(v.byteStride && j.accessors.some((a,i)=>j.bufferViews.indexOf(v)===a.bufferView) && e?.mode==='ATTRIBUTES') out.byteStride=v.byteStride
  const pad=(4-data.length%4)%4; chunks.push(Buffer.from(data),Buffer.alloc(pad)); at+=data.length+pad
  return out
})
// vertex attributes keep their stride; animation and matrix data are tight
const vertex=new Set(j.meshes.flatMap(m=>m.primitives.flatMap(p=>Object.values(p.attributes))).map(a=>j.accessors[a].bufferView))
const strides=JSON.parse(raw.subarray(20,20+n)).bufferViews
j.bufferViews.forEach((v,i)=>{if(vertex.has(i))v.byteStride=strides[i].byteStride;else delete v.byteStride})
delete j.animations
j.buffers=[{byteLength:at}]
const pad4=b=>Buffer.concat([b,Buffer.alloc((4-b.length%4)%4,32)])
const text=pad4(Buffer.from(JSON.stringify(j))), body=Buffer.concat(chunks)
const h=(len,type)=>{const b=Buffer.alloc(8);b.writeUInt32LE(len,0);b.writeUInt32LE(type,4);return b}
const top=Buffer.alloc(12);top.write('glTF');top.writeUInt32LE(2,4);top.writeUInt32LE(28+text.length+body.length,8)
const bin=Buffer.concat([top,h(text.length,0x4E4F534A),text,h(body.length,0x004E4942),body])
export const load=()=>new Promise((ok,no)=>new GLTFLoader().parse(bin.buffer.slice(bin.byteOffset,bin.byteOffset+bin.byteLength),'',ok,no))
