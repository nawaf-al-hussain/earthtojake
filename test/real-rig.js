// The real Carla rig, read from the deployed pack (extracted/scene.glb). The
// stand-in skeleton is a T-pose with other leg lengths, so contact poses are
// measured here. Each compressed view is decoded into one plain buffer.
import {Vector3,Vector2,Vector4,Group} from 'three'
import {cuttingTable} from '../src/player/atelier.js'
import {movement} from '../src/player/movement.js'
import {director} from '../src/player/phases.js'
import {readFileSync} from 'node:fs'
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js'
import {MeshoptDecoder} from 'meshoptimizer'
globalThis.self=globalThis
await MeshoptDecoder.ready
const raw=readFileSync(new URL('../extracted/scene.glb',import.meta.url))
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
const load=()=>new Promise((ok,no)=>new GLTFLoader().parse(bin.buffer.slice(bin.byteOffset,bin.byteOffset+bin.byteLength),'',ok,no))

export const V=(x,y,z)=>new Vector3(x,y,z)
export const air=(extra={})=>({mode:'air',age:0,dive:false,touchdown:Infinity,clearance:150,velocity:V(0,-9,14),speed:0,hand:0,anchor:null,tension:0,catchAge:Infinity,catchSpeed:0,
  impact:0,windup:false,wetTouch:false,move:null,moveAge:0,hoist:null,holdDist:0,runWall:null,wall:null,releaseQuality:0,releaseRise:0,sample:null,grade:null,support:null,beam:null,water:null,...extra})
export async function figure(vary=null){
  const asset=await load(),table=cuttingTable(asset)
  const root=new Group();root.add(asset.scene);root.updateMatrixWorld(true)
  const u=v=>({value:v}),bones=table.bones,rigged={bones,bind:table.bind}
  const uniforms={time:u(0),look:u(new Vector4()),motion:u(new Vector4()),recognition:u(new Vector3()),curlLag:u(new Vector3()),damp:u(new Vector2(-1e4,0))}
  const animate=movement({table:rigged,root,uniforms,feet:[V(0,0,0),V(0,0,0)],eyes:V(0,0,0)}),direct=director()
  // the perch draws its shape from the beat's variation
  const draw=()=>{if(vary!=null && rigged.rig?.beat)rigged.rig.beat.variation=vary}
  const one={},at={x:0,y:0,z:0},dt=1/60;let t=0,first=true
  return {
    step(fields,speed=0){
      t+=dt;Object.assign(one,fields);at.x+=one.velocity.x*dt;at.z+=one.velocity.z*dt
      root.position.set(at.x,at.y,at.z)
      draw();animate(t,dt,speed,first,direct(one,dt,first));first=false
      root.updateMatrixWorld(true)
    },
    at:name=>bones.find(b=>b.name===name).getWorldPosition(V(0,0,0)),
    rig:()=>rigged.rig,
    bone:name=>bones.find(b=>b.name===name),bones,dt
  }
}
