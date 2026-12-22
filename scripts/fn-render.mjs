// Render a native pack GLB in rest pose via a served page + chromium.
//   node scripts/fn-render.mjs <pack.bin> <outDir> <port>
import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {spawn} from 'node:child_process'

const [PACK,OUT,PORT='8123']=process.argv.slice(2)
const pack=await readFile(PACK)
const idxLen=pack.readUInt32LE(0)
const d=JSON.parse(pack.subarray(4,4+idxLen).toString()).descriptor
const bin=pack.subarray(4+idxLen)
const jsonBytes=new TextEncoder().encode(JSON.stringify(d))
const pad4=n=>(4-n%4)%4
const jp=Buffer.alloc(pad4(jsonBytes.length),0x20),bp=Buffer.alloc(pad4(bin.length),0)
const total=12+8+jsonBytes.length+jp.length+8+bin.length+bp.length
const glb=Buffer.concat([
  Buffer.from('glTF'),Buffer.from([2,0,0,0]),
  Buffer.from([total&255,(total>>8)&255,(total>>16)&255,(total>>24)&255]),
  Buffer.from([jsonBytes.length+jp.length&255,(jsonBytes.length+jp.length>>8)&255,(jsonBytes.length+jp.length>>16)&255,(jsonBytes.length+jp.length>>24)&255]),
  Buffer.from('JSON'),jsonBytes,jp,
  Buffer.from([bin.length+bp.length&255,(bin.length+bp.length>>8)&255,(bin.length+bp.length>>16)&255,(bin.length+bp.length>>24)&255]),
  Buffer.from('BIN\0'),bin,bp])
await mkdir('out',{recursive:true})
await writeFile('out/render-view.glb',glb)
await mkdir(OUT,{recursive:true})

const html=`<!doctype html><meta charset="utf8"><body style="margin:0">
<script type="importmap">{"imports":{"three":"/node_modules/three/build/three.module.js"}}</script>
<script type="module">
import * as T from '/node_modules/three/build/three.module.js'
import {GLTFLoader} from '/node_modules/three/examples/jsm/loaders/GLTFLoader.js'
import {MeshoptDecoder} from '/node_modules/three/examples/jsm/libs/meshopt_decoder.module.js'
const glb=await (await fetch('/out/render-view.glb')).arrayBuffer()
{
  // pre-parse sanity: descriptor buffer vs the actual bin chunk
  const dv=new DataView(glb)
  const jsonLen=dv.getUint32(12,true),binOff=20+jsonLen,binLen=dv.getUint32(binOff,true)
  const json=JSON.parse(new TextDecoder().decode(new Uint8Array(glb,20,jsonLen)))
  const bl=json.buffers?.[0]?.byteLength
  console.log('SANITY bin chunk',binLen,'descriptor buffer byteLength',bl)
  if(bl!==binLen)console.log('BUFFER LENGTH MISMATCH')
  let bad=0
  for(const bv of json.bufferViews??[]){
    const end=(bv.byteOffset??0)+(bv.byteLength??0)
    if(end>binLen)bad++
  }
  console.log('views beyond bin:',bad,'of',(json.bufferViews??[]).length)
}
const loader=new GLTFLoader();loader.setMeshoptDecoder(MeshoptDecoder)
const gltf=await new Promise((res,rej)=>loader.parse(glb,'',res,rej))
const scene=new T.Scene();scene.background=new T.Color(0x30343c)
scene.add(gltf.scene)
const box=new T.Box3().setFromObject(gltf.scene)
const c=box.getCenter(new T.Vector3())
scene.add(new T.HemisphereLight(0xffffff,0x445566,1.5))
const dl=new T.DirectionalLight(0xffffff,1.6);dl.position.set(1,2,2);scene.add(dl)
const dl2=new T.DirectionalLight(0xffffff,.9);dl2.position.set(-1.5,1.2,-1);scene.add(dl2)
const canvas=document.createElement('canvas');canvas.width=1000;canvas.height=620
document.body.appendChild(canvas)
const renderer=new T.WebGLRenderer({canvas,antialias:true})
renderer.setSize(1000,620,false)
const cam=new T.PerspectiveCamera(40,1000/620,.05,30)
let handL=null,handR=null
gltf.scene.traverse(o=>{if(o.isBone){if(o.name==='hand_l')handL=o.getWorldPosition(new T.Vector3());if(o.name==='hand_r')handR=o.getWorldPosition(new T.Vector3())}})
const shots={};const names=[]
const shoot=(name,az,dist,h)=>{
  const a=az*Math.PI/180
  cam.position.set(c.x+dist*Math.sin(a),h,c.z+dist*Math.cos(a))
  cam.lookAt(c.x,h,c.z);renderer.render(scene,cam)
  shots[name]=canvas.toDataURL('image/png').split(',')[1];names.push(name)
}
shoot('front',0,2.3,c.y);shoot('side',90,2.3,c.y);shoot('back',180,2.3,c.y)
const h=(handL??handR)
if(h){shoot('hand-front',0,.8,h.y);shoot('hand-zoom',25,.5,h.y)}
window.__shots=shots
window.__info={hands:{l:handL&&handL.toArray().map(v=>+v.toFixed(2)),r:handR&&handR.toArray().map(v=>+v.toFixed(2))},
  box:[box.min.toArray().map(v=>+v.toFixed(2)),box.max.toArray().map(v=>+v.toFixed(2))],names}
</script>`
await writeFile('render.html',html)

const srv=spawn('python3',['-m','http.server',String(PORT)],{cwd:process.cwd(),
  stdio:['ignore','ignore','ignore'],detached:true})
srv.on('error',()=>{})   // a server already on this port is fine — use it
await new Promise(r=>setTimeout(r,1500))
try{
  const {chromium}=await import('playwright-core')
  const browser=await chromium.connectOverCDP('http://localhost:9222')
  const page=await browser.newPage({viewport:{width:1000,height:620}})
  page.on('pageerror',e=>console.log('PAGE ERROR:',String(e).slice(0,200)))
  page.on('console',m=>{console.log('CONSOLE:',m.text().slice(0,200))})
  page.on('response',r=>{if(r.status()>=400)console.log('HTTP',r.status(),r.url())})
  await page.goto('http://localhost:'+PORT+'/render.html',{waitUntil:'load',timeout:30000})
  await page.waitForFunction('!!window.__shots',{timeout:30000})
  const {shots,info}=await page.evaluate('({shots:window.__shots,info:window.__info})')
  for(const [name,b] of Object.entries(shots))
    await writeFile(OUT+'/'+name+'.png',Buffer.from(b,'base64'))
  console.log(JSON.stringify(info))
  await browser.close()
}finally{
  try{process.kill(-srv.pid)}catch{}
}
