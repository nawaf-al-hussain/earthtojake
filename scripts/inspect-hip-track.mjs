// Inspect the baked hip translation track of out/people/spider.bin —
// first/last keys, y range and net drift per clip, against the hip node's
// bind translation (the rest height the track overwrites at runtime).
import {readSpiderPack} from './spider-pack-read.mjs'

const clips=process.argv.slice(2).length?process.argv.slice(2):
  ['idle','run','swing_basic_idle','jump_from_idle','walk']
const {doc}=await readSpiderPack(process.env.PACK||'out/people/spider.bin')

const root=doc.getRoot()
const hip=root.listNodes().find(n=>n.getName()==='hip')
console.log('hip bind translation:',hip?.getTranslation().map(v=>+v.toFixed(4)))
const anims=root.listAnimations()
console.log('animations:',anims.length,'\n')

for(const clip of clips){
  const anim=anims.find(a=>a.getName()==='asm2-'+clip)
  if(!anim){console.log(clip,'MISSING\n');continue}
  const chan=anim.listChannels().find(c=>c.getTargetPath()==='translation')
  const out=chan.getSampler().getOutput().getArray()
  const input=chan.getSampler().getInput().getArray()
  const n=input.length
  const at=i=>[+out[i*3].toFixed(4),+out[i*3+1].toFixed(4),+out[i*3+2].toFixed(4)]
  let minY=1e9,maxY=-1e9
  for(let i=0;i<n;i++){const y=out[i*3+1];if(y<minY)minY=y;if(y>maxY)maxY=y}
  const drift=Math.hypot(out[(n-1)*3]-out[0],out[(n-1)*3+1]-out[1],out[(n-1)*3+2]-out[2])
  console.log(`${clip}: ${n} keys, ${input[n-1].toFixed(3)}s`)
  console.log('  first',at(0),'last',at(n-1))
  console.log(`  y range [${minY.toFixed(4)}, ${maxY.toFixed(4)}]  net drift ${drift.toFixed(4)}m`)
}
