// Make the crowd's poses (src/crowd/poses.js) and the stand-ins' tracks
// (out/crowd/tracks.json) from flights recorded on the capture build: each
// tick's movement state and the player rig's joints in the figure's own
// frame (study.draw with `sample`, see tools/crowd/record.mjs).
//
//   node tools/crowd/poses.mjs DIR...   (each DIR holds a track.json)
//
// Poses: for each clip, real recorded frames, chosen as the frame nearest
// the average of the frames that share a key (the rope's lean for a swing,
// the fall speed in the air), or one stride of a run or walk cut from the
// ticks themselves. A line in the right hand is mirrored to the left, and
// the page mirrors it back: the frame shown is always one with the line in
// the left hand, nearest the average of both.
//
// With --no-tracks, only the poses: the stand-ins' tracks are left as they are.
import {readFileSync,writeFileSync,mkdirSync,existsSync} from 'node:fs'
import {join} from 'node:path'

const args=process.argv.slice(2)
const dirs=args.filter(a=>!a.startsWith('--'))
const keepTracks=args.includes('--no-tracks')
if(!dirs.length){console.log('node tools/crowd/poses.mjs [--no-tracks] DIR...');process.exit(1)}
const runs=dirs.map(d=>({dir:d,...JSON.parse(readFileSync(join(d,'track.json'),'utf8'))}))
const names=['hip','spine_02','spine_03','neck','head','head_end','upperarm_l','lowerarm_l','hand_l','middle_01_l',
  'upperarm_r','lowerarm_r','hand_r','middle_01_r','upperleg_l','lowerleg_l','foot_l','ball_l','upperleg_r','lowerleg_r','foot_r','ball_r']
const J=names.length
const swap=names.map(n=>names.indexOf(n.endsWith('_l')?n.slice(0,-2)+'_r':n.endsWith('_r')?n.slice(0,-2)+'_l':n))
const mirror=j=>{const o=new Array(j.length);for(let k=0;k<J;k++){const m=swap[k];o[k*3]=-j[m*3];o[k*3+1]=j[m*3+1];o[k*3+2]=j[m*3+2]}return o}
const gap=(a,b)=>{let s=0;for(let i=0;i<a.length;i++)s+=(a[i]-b[i])**2;return s}
// Of samples {joints,flip}: the one nearest their average, from those
// not mirrored when there are any.
function medoid(list){
  if(!list.length)return null
  const mean=new Array(J*3).fill(0)
  for(const x of list)for(let i=0;i<mean.length;i++)mean[i]+=x.joints[i]/list.length
  const own=list.filter(x=>!x.flip)
  let best=null,d=Infinity
  for(const x of own.length?own:list){const g=gap(x.joints,mean);if(g<d){d=g;best=x}}
  return best
}

const all=runs.flatMap(r=>r.samples.map(s=>({...s,run:r})))
const flight=all.filter(s=>s.seg==='flight')
const clips={},frames=[]
function add(name,list,extra={}){
  list=list.filter(Boolean)
  if(!list.length)return
  clips[name]={at:frames.length,n:list.length,...extra}
  frames.push(...list)
}

// Idle: four moments of standing still.
const idle=all.filter(s=>s.seg==='idle'&&s.t>.5)
add('idle',[0,.25,.5,.75].map(f=>idle[Math.floor(f*(idle.length-1))]))

// One stride of a gait: the longest stretch of ground ticks above a pace,
// cut from one left foot passing the right going forward to the next.
function stride(name,lo,hi,count){
  let best=null
  for(const r of runs){
    const s=r.samples
    let i=0
    while(i<s.length){
      let j=i
      while(j<s.length&&s[j].mode==='ground'&&s[j].run>lo&&s[j].run<hi&&(j===i||s[j].t-s[j-1].t<.03))j++
      if(j-i>(best?.n??20))best={s,i,n:j-i}
      i=j+1
    }
  }
  if(!best)return
  const s=best.s.slice(best.i,best.i+best.n)
  const lead=x=>x.joints[16*3+2]-x.joints[20*3+2]
  const ups=[]
  for(let k=1;k<s.length;k++)if(lead(s[k-1])<0&&lead(s[k])>=0)ups.push(k)
  if(ups.length<2)return
  // The last full stride: steadiest pace.
  const a=ups.at(-2),b=ups.at(-1)
  const cycle=s.slice(a,b)
  const speed=cycle.reduce((t,x)=>t+x.run,0)/cycle.length
  const time=s[b].t-s[a].t
  add(name,Array.from({length:count},(_,k)=>cycle[Math.floor(k/count*cycle.length)]),{stride:+(speed*time).toFixed(3)})
}
stride('walk',.5,3.2,10)
stride('run',3.2,40,12)

// Swing: by the rope's lean forward of straight up, in the figure's frame.
const swings=flight.filter(s=>s.mode==='swing'&&s.anchor&&s.hand).map(s=>{
  const c=Math.cos(s.ry),n=Math.sin(s.ry)
  const rx=s.anchor[0]-s.p[0],ry=s.anchor[1]-s.p[1],rz=s.anchor[2]-s.p[2]
  return {key:Math.atan2(n*rx+c*rz,Math.max(.01,ry)),joints:s.hand===-1?mirror(s.joints):s.joints,flip:s.hand===-1}
})
function keyed(name,list,keys,width){
  const chosen=[],kept=[]
  for(const k of keys){
    const near=list.filter(x=>Math.abs(x.key-k)<width)
    if(near.length<3)continue
    chosen.push(medoid(near));kept.push(+k.toFixed(3))
  }
  add(name,chosen,{keys:kept})
}
keyed('swing',swings,[-1.2,-.9,-.6,-.3,0,.3,.6,.9,1.2],.15)

// In the air: by the speed of the fall (negative rising).
const air=flight.filter(s=>(s.mode==='air'||s.mode==='jump')&&!s.dive).map(s=>({key:-s.v[1],joints:s.joints}))
keyed('air',air,[-20,-8,0,10,25,45],6)
const dive=flight.filter(s=>s.mode==='air'&&s.dive).map(s=>({key:-s.v[1],joints:s.joints}))
keyed('dive',dive,[10,40,70],15)
// On a wall: eight ticks spread over its longest stretch, looped.
{
  let best=null
  for(const r of runs){
    const s=r.samples
    let i=0
    while(i<s.length){let j=i;while(j<s.length&&s[j].mode==='wall')j++;if(j-i>(best?.n??24))best={s,i,n:j-i};i=j+1}
  }
  if(best)add('wall',Array.from({length:8},(_,k)=>best.s[best.i+Math.floor(k/8*best.n)]))
}
const land=flight.filter(s=>s.mode==='land')
if(land.length>=3)add('land',[medoid(land)],{keys:[0]})
const swim=flight.filter(s=>s.mode==='swim')
if(swim.length>=30)add('swim',Array.from({length:6},(_,k)=>swim[Math.floor(k/6*swim.length)]))

const ints=new Int16Array(frames.length*J*3)
frames.forEach(({joints:j},f)=>{for(let i=0;i<J*3;i++)ints[f*J*3+i]=Math.max(-32767,Math.min(32767,Math.round(j[i]*1000)))})
const data=Buffer.from(ints.buffer).toString('base64')
writeFileSync('src/crowd/poses.js',`// The crowd's poses, made by tools/crowd/poses.mjs from flights of the
// player's own rig: joints in millimetres in the figure's frame (+Y up,
// facing +Z), little endian int16, frames x names x 3, as base64. A clip is
// a run of frames: looped, or chosen by a key (a swing's rope lean in
// radians, the speed of a fall in m/s). A stride is metres a loop.
export const poses={
  names:${JSON.stringify(names)},
  clips:${JSON.stringify(clips)},
  data:'${data}'
}
`)
console.log('poses',frames.length,'frames',Object.entries(clips).map(([k,c])=>k+' '+c.n+(c.stride?' ('+c.stride+' m)':'')).join(', '))

if(keepTracks)process.exit(0)

// Tracks: each flight at ten samples a second, cut where it stalls.
// The modes as the stand-ins read them (tools/crowd/bots.mjs).
const recorded=['ground','air','swing','wall','swim','dive','jump','land']
const tracks={}
for(const r of runs){
  const city=r.map==='manhattan'?'manhattan':'sunset'
  const s=r.samples.filter(x=>x.seg==='flight')
  const data=[]
  let still=0
  for(let i=0;i<s.length;i+=6){
    const x=s[i]
    const moving=Math.hypot(...x.v)>2
    still=moving?0:still+.1
    // A pilot left creeping or hanging for long is no longer flying.
    if(still>8)break
    const mode=x.mode==='air'&&x.dive?5:Math.max(0,recorded.indexOf(x.mode))
    const hand=x.anchor?(x.hand===-1?2:1):0
    const a=x.anchor||x.p
    data.push(...x.p,...x.v,x.yaw,mode,hand,...a)
  }
  // Leave out the end of a flight that only crept along.
  const rows=data.length/12
  let end=rows
  for(let k=rows-1;k>0;k--){
    const back=Math.max(0,k-50)
    const moved=Math.hypot(data[k*12]-data[back*12],data[k*12+1]-data[back*12+1],data[k*12+2]-data[back*12+2])
    if(moved>40){end=k+1;break}
  }
  const kept=data.slice(0,end*12).map(v=>Math.round(v*100)/100)
  if(kept.length/12<100)continue
  ;(tracks[city]??=[]).push({dt:.1,from:r.dir.split('/').at(-1),race:!!r.race,data:kept})
}
mkdirSync('out/crowd',{recursive:true})
writeFileSync('out/crowd/tracks.json',JSON.stringify(tracks))
for(const [c,list] of Object.entries(tracks))console.log(c,list.map(t=>t.from+' '+(t.data.length/120).toFixed(0)+' s').join(', '))
