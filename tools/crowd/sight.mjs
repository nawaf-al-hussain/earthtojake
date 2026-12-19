// How many others a new player sees in their first minute, from stand-ins
// placed as players really are (bots.mjs with a profile). No browser: the
// player is one more stand-in arriving on the summit, and "seen" means
// inside the camera's view and within the drawing distance. With --roofs,
// a map of roof heights ({x0,z0,step,rows}, from the capture build's
// study.heights), a figure behind a building is not counted either;
// without it the count is an upper bound.
//
//   node tools/crowd/sight.mjs [--tracks out/crowd/tracks.json] [--profile out/crowd/profile.json]
//     [--city manhattan] [--people 50,100,150] [--runs 200] [--seconds 60] [--far 400,600,800]
//     [--roofs FILE] [--swinging]
//
// With --swinging, past the first distance only those holding a line count.
import {readFileSync} from 'node:fs'
import {parseArgs} from 'node:util'
import {createBots} from './bots.mjs'

const {values:o}=parseArgs({options:{tracks:{type:'string',default:'out/crowd/tracks.json'},
  profile:{type:'string',default:'out/crowd/profile.json'},city:{type:'string',default:'manhattan'},
  people:{type:'string',default:'50,100,150'},runs:{type:'string',default:'200'},seconds:{type:'string',default:'60'},
  far:{type:'string',default:'400,600,800'},roofs:{type:'string'},swinging:{type:'boolean'}}})
const tracks=JSON.parse(readFileSync(o.tracks,'utf8'))[o.city]
const profile=JSON.parse(readFileSync(o.profile,'utf8'))
const fars=o.far.split(',').map(Number)
const roofs=o.roofs?JSON.parse(readFileSync(o.roofs,'utf8')):null
function roof(x,z){
  const {x0,z0,step,rows}=roofs,i=Math.round((z-z0)/step),j=Math.round((x-x0)/step)
  return rows[i]?.[j]??-30
}
// Whether the straight line from the eye to a point passes under a roof.
function hidden(ex,ey,ez,x,y,z){
  const d=Math.hypot(x-ex,z-ez),n=Math.ceil(d/(roofs.step*.75))
  for(let k=1;k<n;k++){
    const f=k/n
    if(roof(ex+(x-ex)*f,ez+(z-ez)*f)>ey+(y-ey)*f)return true
  }
  return false
}
// Desktop 16:9 and an upright phone, at the game's usual flying lens.
const shapes={desktop:{fov:52,aspect:16/9},phone:{fov:60,aspect:390/844}}
let seed=1
const random=()=>{seed=(seed*1664525+1013904223)>>>0;return seed/4294967296}
const room={claim:(()=>{let n=0;return ()=>++n})(),release(){}}

function seen(me,other,shape,far){
  // The camera: behind and above the player, along their heading, looking
  // down steeply while they stand and gently while they fly.
  const fx=Math.sin(me.yaw),fz=Math.cos(me.yaw)
  const standing=me.mode===0&&Math.hypot(me.vx??0,me.vz??0)<1
  const pitch=standing?.8:.35
  const ex=me.x-fx*7,ey=me.y+2.5,ez=me.z-fz*7
  const dx=other.x-ex,dy=other.y+.9-ey,dz=other.z-ez
  const d=Math.hypot(dx,dy,dz)
  if(d>far||d<2)return false
  // Into the camera's frame: forward, right, up.
  const cp=Math.cos(pitch),sp=Math.sin(pitch)
  const F=[fx*cp,-sp,fz*cp],R=[fz,0,-fx],U=[fx*sp,cp,fz*sp]
  const z=dx*F[0]+dy*F[1]+dz*F[2]
  if(z<=0)return false
  if(o.swinging&&d>fars[0]&&!other.hand)return false
  const x=dx*R[0]+dz*R[2],y=dx*U[0]+dy*U[1]+dz*U[2]
  const t=Math.tan(shape.fov*Math.PI/360)
  if(!(Math.abs(y/z)<t&&Math.abs(x/z)<t*shape.aspect))return false
  // Seen if the head or, while swinging, a point up the line is in sight.
  if(!roofs)return true
  if(!hidden(ex,ey,ez,other.x,other.y+1.6,other.z))return true
  return !!other.hand&&!hidden(ex,ey,ez,other.x+other.ax*.5,other.y+other.ay*.5,other.z+other.az*.5)
}

const DT=.2,steps=Math.round(+o.seconds/DT)
console.log(`${o.city}: ${tracks.filter(t=>t.race).length} race flights, ${tracks.filter(t=>!t.race).length} wanders; racing ${profile.racing}`)
for(const people of o.people.split(',').map(Number)){
  const sum={},any={},empty={},phases=[0,0,0,0,0,0]
  for(let run=0;run<+o.runs;run++){
    seed=run*7919+people
    const crowd=createBots(tracks,room,{random,profile})
    crowd.set(people)
    // The player: one more, just arrived on the summit and racing the main
    // course, as new players do, along one of the recorded races, and back
    // to the start at the end of each.
    const me=createBots(tracks,room,{random,profile:{...profile,racing:1,visits:[[1e9,1]]}})
    me.set(1)
    const p=me.members[0]
    p.age=0;p.clock=0;p.attemptLeft=p.length
    let now=0
    for(let k=0;k<steps;k++){
      now+=DT*1000
      crowd.step(now);me.step(now)
      const my={x:p.x,y:p.y,z:p.z,yaw:p.yaw,mode:p.mode}
      for(const far of fars)for(const [name,shape] of Object.entries(shapes)){
        let n=0
        for(const b of crowd.members)if(seen(my,b,shape,far))n++
        const key=name+' '+far
        sum[key]=(sum[key]??0)+n
        empty[key]=(empty[key]??0)+(n===0)
        if(name==='desktop'&&far===fars[0])phases[Math.min(5,Math.floor(k*DT/10))]+=n
      }
      let near=0
      for(const b of crowd.members)if(Math.hypot(b.x-p.x,b.y-p.y,b.z-p.z)<fars[0])near++
      any.near=(any.near??0)+near
    }
  }
  const frames=+o.runs*steps
  console.log(`${people} people (within ${fars[0]} m of the player in any direction: ${(any.near/frames).toFixed(1)})`)
  for(const k of Object.keys(sum))console.log(`  ${k} m: ${(sum[k]/frames).toFixed(1)} on screen, none for ${(100*empty[k]/frames).toFixed(0)}% of the time`)
  console.log('  desktop at '+fars[0]+' m, by ten seconds: '+phases.map(v=>(v/(+o.runs*steps/6)).toFixed(1)).join(' '))
}
