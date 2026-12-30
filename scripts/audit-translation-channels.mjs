// Audit the archive's translation channels: which nodes carry animated
// translation per clip, and the sample ranges per axis. This decides the
// root-motion policy — if the pelvis motion lives on Bip001, a blanket
// root-relative subtraction erases the bounce with the travel.
import {NodeIO} from '@gltf-transform/core'
import {ALL_EXTENSIONS} from '@gltf-transform/extensions'
import {MeshoptEncoder,MeshoptDecoder} from 'meshoptimizer'

const clips=process.argv.slice(2).length?process.argv.slice(2):['idle','run','jump_from_idle','wall_move_to_ground','swing_basic_idle']
await Promise.all([MeshoptEncoder.ready,MeshoptDecoder.ready])
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({'meshopt.encoder':MeshoptEncoder,'meshopt.decoder':MeshoptDecoder})
const doc=await io.read('out/scans/spiderman/spiderman-animations.gltf')
const anims=new Map(doc.getRoot().listAnimations().map(a=>[a.getName(),a]))

for(const clip of clips){
  const anim=anims.get(clip)
  if(!anim){console.log(clip,'MISSING');continue}
  console.log('\n'+clip+':')
  for(const c of anim.listChannels()){
    if(c.getTargetPath()!=='translation')continue
    const arr=c.getSampler().getOutput().getArray()
    const n=arr.length/3
    const mn=[1e9,1e9,1e9],mx=[-1e9,-1e9,-1e9]
    for(let i=0;i<n;i++)for(let k=0;k<3;k++){
      const v=arr[i*3+k];if(v<mn[k])mn[k]=v;if(v>mx[k])mx[k]=v}
    const range=mx.map((v,k)=>(v-mn[k]).toFixed(3))
    console.log(`  ${c.getTargetNode().getName()}: ${n} keys, rest [${c.getTargetNode().getTranslation().map(v=>v.toFixed(3))}] range xyz [${range}]`)
  }
}
