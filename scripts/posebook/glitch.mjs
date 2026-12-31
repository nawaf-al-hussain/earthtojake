// Glitch hunt: the real motor plays seeded random input through a small block
// city, the real rig draws every frame, and three faults are counted:
//   pop   a joint jumps in one frame, against quiet frames either side
//   clip  a joint ends inside a solid after the game's own limit pass
//   knee  a knee folds the wrong way
// Run: node scripts/posebook/glitch.mjs [seeds] [seconds] [firstSeed]
import {Vector3} from 'three'
import {createMotor} from '../../src/game/motor.js'
import {own,W} from './rig.mjs'
// The film cadence holds drawings on purpose (cadence.js); measure without it.
import {cadence} from '../../src/player/cadence.js'
cadence.twos=false

const dt=1/60
export function city(){
  const shapes=[{tag:'building',x:0,y:-5,z:0,w:800,h:10,d:800}]
  const box=(tag,x,z,w,h,d,y=h/2,extra={})=>shapes.push({tag,x,y,z,w,h,d,grip:true,...extra})
  for(let i=-3;i<=3;i++)for(let k=-3;k<=3;k++){
    if(!i&&!k)continue
    box('building',i*34,k*34,16,[9,22,48,70][(i*3+k*5+40)%4],16)
  }
  for(let i=0;i<14;i++){
    const a=i*2.4, r=7+i%5*2.5, h=[.8,1,1.2,.5][i%4]
    box('prop',Math.sin(a)*r,Math.cos(a)*r,3,h,i%2?.45:1.4,h/2,{player:true,roof:true})
  }
  return shapes
}
function random(seed){return()=>{seed=seed+0x6D2B79F5|0;let t=Math.imul(seed^seed>>>15,1|seed);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}}
// One held intention at a time, so states last long enough to hand over.
function driver(rnd){
  let left=0, input={}, yaw=0, turn=0, last={}
  return()=>{
    if(--left<=0){
      left=8+rnd()*rnd()*150|0
      const k=rnd()
      input={x:0,y:0}
      if(k<.1){}
      else{
        input.y=rnd()<.82?1:rnd()<.5?-1:0
        input.x=rnd()<.25?(rnd()<.5?-1:1):0
        input.run=rnd()<.55; input.walk=!input.run&&rnd()<.15
        input.jump=rnd()<.3; input.grip=rnd()<.3; input.dive=rnd()<.12; input.glide=rnd()<.06
      }
      turn=rnd()<.3?(rnd()-.5)*5:0
    }
    yaw+=turn*dt
    const now={...input,jumpDown:!!input.jump&&!last.jump,gripDown:!!input.grip&&!last.grip,gripUp:!input.grip&&!!last.grip,trickDown:rnd()<.004}
    last=input
    return {input:now,yaw}
  }
}
const names=['hip','head','hand_l','hand_r','lowerarm_l','lowerarm_r','lowerleg_l','lowerleg_r','foot_l','foot_r','ball_l','ball_r']
const inside=(p,s)=>Math.min(s.w/2-Math.abs(p.x-s.x),s.h/2-Math.abs(p.y-s.y),s.d/2-Math.abs(p.z-s.z))

export async function play(seed,seconds,{keep}={}){
  const shapes=city(), motor=createMotor({shapes}), rnd=random(seed), drive=driver(rnd)
  motor.reset([(rnd()-.5)*8,0,(rnd()-.5)*8],rnd()*6,0)
  const m=await own(false), s={x:0,y:0,z:0,yaw:0,pace:0,action:motor.action,limits:globalThis.NOLIMITS?undefined:motor.limits}
  const frames=[]; let t=0
  for(let i=0;i<seconds*60;i++){
    const {input,yaw}=drive()
    motor.step(t+=dt,dt,input,yaw,0)
    const p=motor.position, a=motor.action
    Object.assign(s,{x:p.x,y:p.y,z:p.z,yaw:motor.yaw,pace:motor.runSpeed,action:a})
    m.frame(s,t,dt,i===0)
    const joints=names.map(n=>W(m.bones,n))
    let clip=0, at=''
    for(let j=0;j<joints.length;j++)for(const b of shapes){
      const d=inside(joints[j],b)
      if(d>clip){clip=d;at=names[j]+(b.tag==='prop'?'@prop':b.y<0?'@street':'@wall')}
    }
    // Knee: the shin folds behind the thigh about the pelvis's left-right axis.
    const hl=W(m.bones,'upperleg_l'), hr=W(m.bones,'upperleg_r'), lat=hl.clone().sub(hr).normalize()
    let knee=0
    for(const [u,k,f] of [[hl,joints[6],joints[8]],[hr,joints[7],joints[9]]]){
      const th=k.clone().sub(u).normalize(), sh=f.clone().sub(k).normalize()
      const bend=new Vector3().crossVectors(th,sh).dot(lat)
      knee=Math.min(knee,bend)
    }
    frames.push({rel:joints.map(j=>j.clone().sub(p)),state:a.mode+(a.move?':'+a.move:''),clip,at,knee,
      input,p:p.clone(),yaw:motor.yaw,speed:a.velocity.length()})
    keep?.(i,m,motor)
  }
  return frames
}
export function faults(frames){
  const out=[]
  const step=frames.map((f,i)=>i?f.rel.map((p,j)=>p.distanceTo(frames[i-1].rel[j])):f.rel.map(()=>0))
  const hand=i=>{let k=i;while(k>0&&frames[k].state===frames[i].state)k--;return frames[k].state+'>'+frames[i].state}
  for(let i=4;i<frames.length-4;i++){
    const f=frames[i]
    let worst=0,who=''
    for(let j=0;j<names.length;j++){
      const around=Math.max(step[i-3][j],step[i-2][j],step[i+2][j],step[i+3][j])
      const jump=step[i][j]-around*2
      if(step[i][j]>.14&&jump>worst){worst=jump;who=names[j]}
    }
    const from=frames[i-1].state===f.state?(frames[i-6]?.state!==f.state?hand(i):f.state):frames[i-1].state+'>'+f.state
    if(worst>0)out.push({kind:'pop',key:from,i,size:worst,who})
    if(f.clip>.06)out.push({kind:'clip',key:f.state,i,size:f.clip,who:f.at})
    if(f.knee<-.45)out.push({kind:'knee',key:f.state,i,size:-f.knee,who:''})
  }
  return out
}
if(process.argv[1].endsWith('glitch.mjs')){
  const [seeds=20,seconds=40,first=1]=process.argv.slice(2).map(Number), table=new Map(), seen=new Map()
  for(let seed=first;seed<first+seeds;seed++){
    const frames=await play(seed,seconds)
    for(const f of frames)seen.set(f.state,(seen.get(f.state)||0)+1)
    for(const x of faults(frames)){
      const k=x.kind+' '+x.key, row=table.get(k)||{n:0,size:0}
      row.n++; if(x.size>row.size)Object.assign(row,{size:x.size,seed,i:x.i,who:x.who})
      table.set(k,row)
    }
  }
  console.log('frames by state',[...seen].sort((a,b)=>b[1]-a[1]).map(x=>x.join(' ')).join(', '))
  for(const [k,r] of [...table].sort((a,b)=>b[1].n*b[1].size-a[1].n*a[1].size))
    console.log(k.padEnd(44),'n',String(r.n).padStart(4),'max',r.size.toFixed(2),'seed',r.seed,'frame',r.i,r.who)
}
