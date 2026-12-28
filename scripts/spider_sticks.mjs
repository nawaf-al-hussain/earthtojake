// Drive the TASM2 spider player through every state headlessly and dump
// the skeleton's world-space segments per sampled tick, for the stick
// figure renders (the visual check that survives this sandbox).
//   node scripts/spider_sticks.mjs
import {writeFile,mkdir} from 'node:fs/promises'
import * as T from 'three'
import {makeSpiderPlayer} from '../src/player/spider/index.js'
import {buildSpiderWorld} from './lib/spider_pack_three.mjs'

const world=await buildSpiderWorld()
const shared={sun:{value:new T.Vector3(.26,.225,-.94).normalize()},
  night:{value:0},lit:{value:1},time:{value:0},paint:{value:1},wind:{value:.65},
  look:{value:new T.Vector4()},motion:{value:new T.Vector4()},
  recognition:{value:new T.Vector3()},flow:{value:new T.Vector3()},
  curlLag:{value:new T.Vector3()},damp:{value:new T.Vector2(-1e4,0)}}
const player=makeSpiderPlayer(world.asset,shared,{})
const bones=world.bones
const TICK=1/60
const proot=player.root
proot.position.set(0,0,0)

const SEGMENTS=[
  ['hip','spine_01'],['spine_01','spine_02'],['spine_02','spine_03'],
  ['spine_03','neck'],['neck','head'],
  ['spine_01','shoulder_l'],['shoulder_l','upperarm_l'],['upperarm_l','lowerarm_l'],['lowerarm_l','hand_l'],
  ['spine_01','shoulder_r'],['shoulder_r','upperarm_r'],['upperarm_r','lowerarm_r'],['lowerarm_r','hand_r'],
  ['hip','upperleg_l'],['upperleg_l','lowerleg_l'],['lowerleg_l','foot_l'],
  ['hip','upperleg_r'],['upperleg_r','lowerleg_r'],['lowerleg_r','foot_r'],
]
const act=(mode,extra={})=>({mode,move:null,velocity:new T.Vector3(0,0,0),
  windup:false,dive:false,impact:0,paused:false,age:0,...extra})
const P=name=>{
  const b=bones.find(x=>x.name===name)
  return b?new T.Vector3().setFromMatrixPosition(b.matrixWorld):null
}
const sample=()=>{
  proot.updateMatrixWorld(true)
  return SEGMENTS.map(([a,b])=>{
    const pa=P(a),pb=P(b)
    return pa&&pb?[+pa.x.toFixed(4),+pa.y.toFixed(4),+pa.z.toFixed(4),
      +pb.x.toFixed(4),+pb.y.toFixed(4),+pb.z.toFixed(4)]:null
  })
}

const scenes={
  idle:{frames:150,at:[60,90,120,140],mode:'ground',speed:0},
  walk:{frames:170,at:[80,90,100,110,120,130,140,150],mode:'ground',speed:2.2,vel:2.2},
  run:{frames:170,at:[80,90,100,110,120,130,140,150],mode:'ground',speed:8,vel:8},
  jump:{frames:90,at:[8,14,20,28,40,60,80],mode:'jump',speed:8,vel:8,pre:{press:['w'],frames:70,mode:'ground',speed:8,vel:8}},
  rise:{frames:60,at:[10,20,30,45,55],mode:'air',speed:8,vy:5},
  fall:{frames:90,at:[10,30,50,70,88],mode:'air',speed:8,vy:-4},
  dive:{frames:110,at:[10,30,50,70,90,105],mode:'air',speed:9,vy:-6,dive:true,
    pre:{press:['Space'],frames:24,mode:'jump',speed:9,vel:9}},
  swing:{frames:200,at:[20,40,60,90,120,150,180,195],mode:'swing',speed:5,vel:5,
    pre:{press:['w'],frames:50,mode:'ground',speed:6,vel:6}},
  wall:{frames:100,at:[60,80,95],mode:'wall',speed:0},
  wallrun:{frames:100,at:[40,60,80],mode:'air',speed:6,move:'wallrun'},
  crouch:{frames:80,at:[40,60,78],mode:'ground',speed:0,windup:true},
  stop:{frames:100,at:[20,40,60],mode:'ground',speed:8,move:'skid',
    pre:{press:['w','Shift'],frames:120,mode:'ground',speed:14,vel:14}},
  land:{frames:60,at:[6,12,20,40,55],mode:'land',speed:3,impact:6,
    pre:{frames:30,mode:'air',speed:3,vy:-5}},
  zip:{frames:120,at:[20,50,80,110],mode:'air',speed:6,vel:6,move:'zip'},
}

const out={}
let clock=0
for(const [name,st] of Object.entries(scenes)){
  const taken=[]
  const run=(mode,speed,frames,extra)=>{
    for(let i=0;i<frames;i++){
      player.update(clock*TICK,TICK,speed,false,
        act(mode,{velocity:new T.Vector3(0,extra.vy??0,0),
          dive:!!extra.dive,move:extra.move??null,windup:!!extra.windup,
          impact:extra.impact??0,...(extra.input??{})}))
      clock++
      if(st.at&&extra.take&&st.at.includes(i))taken.push({t:+(clock*TICK).toFixed(2),segs:sample()})
    }
  }
  if(st.pre)run(st.pre.mode??st.mode,st.pre.speed??st.speed,st.pre.frames,
    {vy:st.pre.vy,dive:st.pre.dive,move:st.pre.move})
  run(st.mode,st.speed,st.frames,{vy:st.vy,dive:st.dive,move:st.move,
    windup:st.windup,impact:st.impact,take:true})
  out[name]=taken
  console.log(name,'samples',taken.length)
}
await mkdir('out/shots/poseprobe',{recursive:true})
await writeFile('out/shots/poseprobe/sticks.json',JSON.stringify(out))
console.log('sticks written')
process.exit(0)
