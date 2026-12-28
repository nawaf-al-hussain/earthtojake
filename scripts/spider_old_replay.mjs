// Reproduce the PREVIOUS deploy's spider wiring (spiderAnimator pose:false
// over the mixer + the per-tick weight blend, available=null) on the same
// headless rig, and measure what it actually drew: is the idle on the
// clip's own track, does the held takeoff hold, does the swing pitch?
//   node scripts/spider_old_replay.mjs
import * as T from 'three'
import {LoopOnce,LoopRepeat} from 'three'
import {makeSpiderPlayer} from '../src/player/spider/index.js'
import {spiderAnimator} from '../src/player/spider/animator.js'
import {buildSpiderWorld} from './lib/spider_pack_three.mjs'

const world=await buildSpiderWorld()
const shared={sun:{value:new T.Vector3(.26,.225,-.94).normalize()},
  night:{value:0},lit:{value:1},time:{value:0},paint:{value:1},wind:{value:.65},
  look:{value:new T.Vector4()},motion:{value:new T.Vector4()},
  recognition:{value:new T.Vector3()},flow:{value:new T.Vector3()},
  curlLag:{value:new T.Vector3()},damp:{value:new T.Vector2(-1e4,0)}}
const player=makeSpiderPlayer(world.asset,shared,{})
const bones=world.bones
const proot=player.root
const TICK=1/60

// the old deploy's shape: actions keyed by the plain chain names, the zip
// remapped to the flying loop, the animator pose:false, available=null
const bank=world.asset.animations
const names=['idle','walk','run','run_stop','crouch_basic','jump_from_idle',
  'jump_from_idle_start','jump_from_run_start','jump_from_idle_high',
  'parkour_land_small','parkour_land_big','jump_over_obstacle1',
  'idle_to_wall_idle','wall_idle','wall_run','wall_move_to_ground',
  'swing_start_basic','swing_basic_idle','swing_basic_headdown','swing_dive',
  'swing_quit','grapple_to_run','grapple_flying_idle_loop']
const byName=n=>bank.find(a=>a.name==='asm2-'+n)
if(!names.every(byName))throw Error('old pack shape missing a clip')
const mixer=new T.AnimationMixer(world.asset.scene)
const actions=new Map(names.map(n=>[n,mixer.clipAction(byName(n))]))
actions.set('grapple_to_run',actions.get('grapple_flying_idle_loop'))
const animator=spiderAnimator({mixer,actions,pose:false})

const driven=[]
{
  const set=new Set()
  for(const c of bank)for(const tr of c.tracks)set.add(tr.name.replace(/\..*$/,''))
  for(const n of set){const b=bones.find(x=>x.name===n);if(b)driven.push({bone:b,pos:n==='hip'})}
}

const act=(mode,extra={})=>({mode,move:null,velocity:new T.Vector3(0,0,0),
  windup:false,dive:false,impact:0,paused:false,age:0,...extra})
const wq=name=>{
  const b=bones.find(x=>x.name===name)
  b.updateMatrixWorld(true)
  return b.getWorldQuaternion(new T.Quaternion())
}
const wp=name=>{
  const b=bones.find(x=>x.name===name)
  return new T.Vector3().setFromMatrixPosition(b.matrixWorld)
}
const clipQuat=(clipName,boneName,t)=>{
  const c=bank.find(a=>a.name==='asm2-'+clipName)
  const tr=c?.tracks.find(x=>x.name===boneName+'.quaternion')
  if(!tr)return null
  const q=new T.Quaternion(),times=tr.times,vals=tr.values
  const last=times.length-1
  const tt=t<=times[0]?0:t>=times[last]?last*1:t
  if(t<=times[0])return q.fromArray(vals,0)
  if(t>=times[last])return q.fromArray(vals,last*4)
  let lo=0,hi=last
  while(hi-lo>1){const m=(lo+hi)>>1;if(times[m]<=t)lo=m;else hi=m}
  const f=(t-times[lo])/(times[hi]-times[lo])
  return new T.Quaternion().fromArray(vals,lo*4).slerp(new T.Quaternion().fromArray(vals,hi*4),f)
}
const ang=(a,b)=>a&&b?2*Math.acos(Math.min(1,Math.abs(a.dot(b))))*180/Math.PI:null

// OLD WIRING's update, verbatim shape
let k=0,M=null
function update(dt,speed,reset,action){
  // (the procedural pose + dance ran before this in the old code)
  const rest=driven.map(d=>d.pos?d.bone.position.clone():d.bone.quaternion.clone())
  const d=animator.update(dt,action,speed,reset)
  if(reset)k=0
  k+=((d.clip?1:0)-k)*(1-Math.exp(-dt*9))
  if(k>.01&&d.clip){
    for(let i=0;i<driven.length;i++){
      const dr=driven[i]
      if(dr.pos)dr.bone.position.copy(rest[i]).lerp(dr.bone.position,k)
      else{rest[i].slerp(dr.bone.quaternion,k);dr.bone.quaternion.copy(rest[i])}
    }
    proot.updateMatrixWorld(true)
  }
  M=d.clip
}

const report={}
// idle settle: is the hip ON the asm2-idle track?
for(let i=0;i<80;i++)update(TICK,0,false,act('ground'))
proot.updateMatrixWorld(true)
{
  const c=bank.find(a=>a.name==='asm2-idle')
  const tr=c.tracks.find(x=>x.name==='hip.quaternion')
  const t=(80*TICK)%(tr.times[tr.times.length-1])
  report.idleHipDegOnTrack=+ang(wq('hip'),clipQuat('idle','hip',t)).toFixed(1)
}
// the held takeoff: jump 10 ticks, then hold 120 — does the pose stay?
for(let i=0;i<60;i++)update(TICK,8,false,act('ground',{velocity:new T.Vector3(0,0,8)}))
for(let i=0;i<10;i++)update(TICK,8,false,act('jump',{velocity:new T.Vector3(0,6,8)}))
proot.updateMatrixWorld(true)
const handAtJump=wp('hand_l').toArray().map(v=>+v.toFixed(3))
let worst=null
for(let i=0;i<120;i++){
  update(TICK,8,false,act('jump',{velocity:new T.Vector3(0,6,8)}))
  proot.updateMatrixWorld(true)
  const p=wp('hand_l')
  const m=Math.hypot(p.x,p.y,p.z)
  const qa=bones.find(b=>b.name==='upperarm_l').quaternion
  const bad=!(Number.isFinite(qa.x+qa.y+qa.z+qa.w))
  if(m>1000||bad||i%10===0){
    console.log('tick',i,'hand',p.toArray().map(v=>+v.toFixed(1)),
      'armQuat',[qa.x,qa.y,qa.z,qa.w].map(v=>+v.toFixed(2)),
      'animatorState',animator.state,'clip',animator.clip,'k',+k.toFixed(3))
    if(worst===null&&(m>1000||bad)){worst=i}
    if(worst!==null&&i>worst+2)break
  }
}
const handAtHold=wp('hand_l').toArray().map(v=>+v.toFixed(3))
report.jumpHoldDriftM=+Math.hypot(handAtHold[0]-handAtJump[0],handAtHold[1]-handAtJump[1],handAtHold[2]-handAtJump[2]).toFixed(3)
// the swing after a long hold: does the swing loop pitch the body?
for(let i=0;i<200;i++)update(TICK,5,false,act('swing',{velocity:new T.Vector3(0,0,5)}))
proot.updateMatrixWorld(true)
const up=new T.Vector3(0,1,0).applyQuaternion(wq('hip'))
report.swingHipUp=[+up.x.toFixed(3),+up.y.toFixed(3),+up.z.toFixed(3)]
console.log(JSON.stringify(report,null,1))
process.exit(0)
