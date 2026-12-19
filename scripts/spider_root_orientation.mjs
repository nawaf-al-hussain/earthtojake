#!/usr/bin/env node
// Measure the root orientation of the spider clips: which local axis points
// up in the world per clip, to decide the wall-stance uprighting.
import {NodeIO} from '@gltf-transform/core'
import {ALL_EXTENSIONS} from '@gltf-transform/extensions'
import {MeshoptEncoder,MeshoptDecoder} from 'meshoptimizer'
import {Quaternion,Vector3} from 'three'

await Promise.all([MeshoptEncoder.ready,MeshoptDecoder.ready])
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({'meshopt.encoder':MeshoptEncoder,'meshopt.decoder':MeshoptDecoder})
const doc=await io.read('out/scans/spiderman/spiderman-animations.gltf')
const root=doc.getRoot()
const byName=new Map(root.listNodes().map(n=>[n.getName(),n]))
const tracks=new Map()
for(const a of root.listAnimations()){
  const m=new Map()
  for(const ch of a.listChannels()){
    const p=ch.getTargetPath()
    if(p!=='translation'&&p!=='rotation')continue
    const s=ch.getSampler(),t=s.getInput().getArray(),v=s.getOutput().getArray()
    m.set(ch.getTargetNode(),{...(m.get(ch.getTargetNode())??{}),[p]:{times:t,values:v}})
  }
  tracks.set(a.getName(),m)
}
const lerp3=(tr,t)=>{
  const{times,values}=tr,n=times.length
  if(t<=times[0])return values.slice(0,3)
  if(t>=times[n-1])return values.slice((n-1)*3,(n-1)*3+3)
  let i=1;while(times[i]<t)i++
  const u=(t-times[i-1])/(times[i]-times[i-1]),a=(i-1)*3,b=i*3
  return [0,1,2].map(k=>values[a+k]+(values[b+k]-values[a+k])*u)
}
const slerp4=(tr,t)=>{
  const{times,values}=tr,n=times.length
  const at=i=>values.slice(i*4,i*4+4)
  if(t<=times[0])return at(0)
  if(t>=times[n-1])return at(n-1)
  let i=1;while(times[i]<t)i++
  const u=(t-times[i-1])/(times[i]-times[i-1]),a=at(i-1),b=at(i)
  const d=a[0]*b[0]+a[1]*b[1]+a[2]*b[2]+a[3]*b[3],s=d<0?-1:1
  return [0,1,2,3].map(k=>a[k]+(s*b[k]-a[k])*u)
}
const restT=n=>n.getTranslation()??[0,0,0],restR=n=>n.getRotation()??[0,0,0,1]
// Bip001's ancestor chain, root first.
const chain=[]
{
  let n=byName.get('Bip001'),seen=new Set()
  while(n&&!seen.has(n)){seen.add(n);chain.unshift(n);n=n.getParentNode()}
}
console.log('chain:',chain.map(n=>n.getName()).join(' > '))
for(const [clip,label] of [['idle','idle'],['walk','walk'],['jump_from_idle_high','air'],
  ['swing_basic_idle','swing'],['wall_idle','wall'],['parkour_land_small','land'],
  ['crouch_basic','crouch']]){
  const ct=tracks.get(clip)
  const bip=ct?.get(byName.get('Bip001'))?.rotation
  const t0=bip?bip.times[Math.floor(bip.times.length/2)]:0
  // Bip001's world rotation at the mid-frame: rest chain with animated overrides.
  const worldQ=new Quaternion()
  for(const node of chain){
    const ro=ct?.get(node)?.rotation
    const r=ro?slerp4(ro,t0):restR(node)
    worldQ.multiply(new Quaternion(...r))
  }
  // The biped's up in its own space: find which local axis points most
  // upward in the world, and how far from vertical it is.
  const images=[1,0,0].map((_,i)=>{
    const axis=[0,1,2].map(k=>i===k?1:0)
    return new Vector3(...axis).applyQuaternion(worldQ)
  })
  const best=images.map(v=>v.y).reduce((m,y,i)=>y>images[m].y?i:m,0)
  const up=images[best]
  const tilt=Math.acos(Math.max(-1,Math.min(1,up.y)))*180/Math.PI
  console.log(label.padEnd(7),'up = local axis',best,'world ('+up.x.toFixed(2)+','+up.y.toFixed(2)+','+up.z.toFixed(2)+')','tilt from vertical:',tilt.toFixed(1)+'°')
}
