// Raw pelvis/footsteps/bip trajectories per clip — the numbers the
// root-motion policy needs. Prints, per clip: the Bip001 parent chain, then
// for each of pelvisWorld / footWorld / bipWorld the first and last keys,
// the net drift and the range, in METRES (the archive is centimetres at
// .01 scale — the values here come out of the mesh frame directly).
import {NodeIO} from '@gltf-transform/core'
import {ALL_EXTENSIONS} from '@gltf-transform/extensions'
import {MeshoptEncoder,MeshoptDecoder} from 'meshoptimizer'
import * as T from 'three'

const clips=['idle','walk','run','run_stop','crouch_basic','jump_from_idle',
  'jump_from_idle_start','jump_from_run_start','jump_from_idle_high',
  'parkour_land_small','parkour_land_big','jump_over_obstacle1',
  'idle_to_wall_idle','wall_idle','wall_run','wall_move_to_ground',
  'swing_start_basic','swing_basic_idle','swing_basic_headdown','swing_dive',
  'swing_quit','grapple_to_run','grapple_flying_idle_loop']
if(process.argv.length>2)clips.length=0,clips.push(...process.argv.slice(2))

await Promise.all([MeshoptEncoder.ready,MeshoptDecoder.ready])
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({'meshopt.encoder':MeshoptEncoder,'meshopt.decoder':MeshoptDecoder})
const doc=await io.read('out/scans/spiderman/spiderman-animations.gltf')
const root=doc.getRoot()
const anims=new Map(root.listAnimations().map(a=>[a.getName(),a]))
const allNodes=root.listNodes()
const nodeByName=n=>allNodes.find(x=>x.getName()===n)

const chainCache=new Map()
const chainOf=n=>{
  if(!chainCache.has(n)){
    const ch=[];let cur=nodeByName(n)
    while(cur){ch.unshift(cur);cur=cur.getParentNode()}
    chainCache.set(n,ch)
  }
  return chainCache.get(n)
}
console.log('Bip001 chain:',chainOf('Bip001').map(n=>n.getName()).join(' -> '))
console.log('Pelvis chain:',chainOf('Bip001_Pelvis').map(n=>n.getName()).join(' -> '),'\n')

const restRot=n=>new T.Quaternion(...n.getRotation())
const samplerOf=(anim,name,path)=>{
  const c=anim.listChannels().find(c=>c.getTargetNode()?.getName()===name&&c.getTargetPath()===path)
  if(!c)return null
  const s=c.getSampler()
  return {times:s.getInput().getArray(),out:s.getOutput().getArray()}
}
const sampleV=(s,t)=>{
  const at=i=>new T.Vector3(s.out[i*3],s.out[i*3+1],s.out[i*3+2])
  if(s.times.length===1||t<=s.times[0])return at(0)
  const last=s.times.length-1
  if(t>=s.times[last])return at(last)
  let i=0;while(i<last&&s.times[i+1]<t)i++
  return at(i).lerp(at(i+1),(t-s.times[i])/(s.times[i+1]-s.times[i]||1))
}
const worldPos=(anim,n,t)=>{
  const m=new T.Matrix4()
  for(const nd of chainOf(n)){
    const rs=samplerOf(anim,nd.getName(),'rotation')
    const ps=samplerOf(anim,nd.getName(),'translation')
    m.multiply(new T.Matrix4().compose(
      ps?sampleV(ps,t):new T.Vector3(...nd.getTranslation()),
      rs?(()=>{const at=i=>new T.Quaternion(rs.out[i*4],rs.out[i*4+1],rs.out[i*4+2],rs.out[i*4+3])
        if(rs.times.length===1||t<=rs.times[0])return at(0)
        const last=rs.times.length-1
        if(t>=rs.times[last])return at(last)
        let i=0;while(i<last&&rs.times[i+1]<t)i++
        return new T.Quaternion().slerpQuaternions(at(i),at(i+1),
          rs.interp==='STEP'?0:(t-rs.times[i])/(rs.times[i+1]-rs.times[i]||1))})()
        :restRot(nd),
      new T.Vector3(...nd.getScale())))
  }
  return new T.Vector3().setFromMatrixPosition(m)
}

const r4=v=>+v.toFixed(4)
const line=(label,arr)=>{
  const first=arr[0],last=arr[arr.length-1]
  let mn=[1e9,1e9,1e9],mx=[-1e9,-1e9,-1e9]
  for(const p of arr)for(let k=0;k<3;k++){if(p[k]<mn[k])mn[k]=p[k];if(p[k]>mx[k])mx[k]=p[k]}
  const drift=Math.hypot(last[0]-first[0],last[1]-first[1],last[2]-first[2])
  console.log(`  ${label.padEnd(9)} first [${first.map(r4)}] last [${last.map(r4)}] drift ${drift.toFixed(3)} range [${mx.map((v,k)=>r4(v-mn[k]))}]`)
}

for(const clip of clips){
  const anim=anims.get(clip)
  if(!anim){console.log(clip,'MISSING');continue}
  const times=anim.listSamplers().map(s=>s.getInput().getArray()).reduce((a,b)=>b.length>a.length?b:a)
  const dur=times[times.length-1]
  const pelvis=[],foot=[],bip=[]
  for(let i=0;i<=40;i++){
    const t=dur*i/40
    pelvis.push(worldPos(anim,'Bip001_Pelvis',t).toArray())
    const fs=chainOf('Bip001').find(n=>n.getName()==='Bip001_Footsteps')
    foot.push(fs?worldPos(anim,'Bip001_Footsteps',t).toArray():[0,0,0])
    bip.push(worldPos(anim,'Bip001',t).toArray())
  }
  console.log(clip+` (${dur.toFixed(2)}s):`)
  line('pelvis',pelvis);line('footsteps',foot);line('bip001',bip)
}
