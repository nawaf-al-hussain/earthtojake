// Probe the perch takes' settled geometry (dev tool, not a test).
import {Bone,Group,Vector2,Vector3,Vector4} from 'three'
import {movement} from '../src/player/movement.js'
import {hairSpring} from '../src/player/hair.js'
import {poseHold} from '../src/player/cadence.js'
import {director} from '../src/player/phases.js'
import {tree} from '../src/crowd/rig-layout.js'

const names=Object.keys(tree)
function own(){
  const root=new Group(),frameG=new Group()
  root.add(frameG)
  const bones=names.map(name=>{const b=new Bone();b.name=name;return b})
  bones.forEach(b=>{const [parent,x,y,z]=tree[b.name];(parent?bones[names.indexOf(parent)]:frameG).add(b);b.position.set(x,y,z)})
  root.updateMatrixWorld(true)
  const u=v=>({value:v})
  const uniforms={time:u(0),look:u(new Vector4()),motion:u(new Vector4()),recognition:u(new Vector3()),
    curlLag:u(new Vector3()),damp:u(new Vector2(-1e4,0))}
  const feet=[new Vector3(),new Vector3()],eyes=new Vector3(),table={bones,bind:bones.map(b=>b.matrixWorld.clone())}
  const animate=movement({table,root,uniforms,feet,eyes})
  const follow=hairSpring(table,root),hold=poseHold(bones),direct=director()
  return {root,bones,feet,table,frame(s,t,dt,reset){
    root.position.set(s.x,s.y,s.z);root.rotation.y=s.yaw
    const action=direct(s.action,dt,reset)
    hold.restore()
    animate(t,dt,s.pace,reset,action)
    follow(dt,reset,uniforms.curlLag.value)
    hold.apply(t,dt,reset,action,feet.stunt)
    root.updateMatrixWorld(true)
    feet.stroke=0
  }}
}
const W=(b,n)=>new Vector3().setFromMatrixPosition(b.find(x=>x.name===n).matrixWorld)
export function hold(mine,vary,frames=190){
  const s={x:0,y:0,z:0,yaw:0,pace:0,action:null}
  const act={mode:'air',move:'point',moveAge:.3,anchor:new Vector3(0,2,30),hand:1,
    velocity:new Vector3(0,0,50),speed:50,vy:20,age:.3,dive:false,touchdown:Infinity,
    clearance:0,impact:0,windup:false,wetTouch:false,gliding:false,trickGate:false,
    catchAge:Infinity,catchSpeed:0,holdDist:0,runWall:null,wall:null,tension:0,
    releaseQuality:0,releaseRise:0,moveAge:0,sample:null,grade:null,support:null,
    beam:null,water:null,hoist:null}
  s.action=act
  mine.frame(s,0,1/60,true)
  Object.assign(act,{mode:'ground',move:null,moveAge:0,anchor:null,hand:0,
    velocity:new Vector3(0,0,0),speed:0,vy:0,age:.5,tension:0})
  mine.table.rig.beat.variation=vary
  const rows=[]
  for(let f=0;f<frames;f++){
    const t=.5+(f+1)/60
    act.age=t;act.moveAge=t
    mine.frame(s,t,1/60,false)
    rows.push({t:f/60,handL:W(mine.bones,'hand_l'),handR:W(mine.bones,'hand_r'),
      kneeL:W(mine.bones,'lowerleg_l'),kneeR:W(mine.bones,'lowerleg_r'),
      footL:W(mine.bones,'foot_l'),footR:W(mine.bones,'foot_r'),
      hip:W(mine.bones,'hip'),head:W(mine.bones,'head'),shouL:W(mine.bones,'shoulder_l'),
      shouR:W(mine.bones,'shoulder_r')})
  }
  return rows
}
function settled(rows){
  const tail=rows.slice(-60)
  const mean=k=>{const v=tail.map(r=>r[k]);return new Vector3(
    v.reduce((a,p)=>a+p.x,0)/v.length,v.reduce((a,p)=>a+p.y,0)/v.length,v.reduce((a,p)=>a+p.z,0)/v.length)}
  return {handL:mean('handL'),handR:mean('handR'),kneeL:mean('kneeL'),kneeR:mean('kneeR'),
    footL:mean('footL'),footR:mean('footR'),hip:mean('hip'),head:mean('head'),
    shouL:mean('shouL'),shouR:mean('shouR')}
}
const p=settled(hold(own(),.15)),r=settled(hold(own(),.85))
const v3=(p)=>`(${p.x.toFixed(3)},${p.y.toFixed(3)},${p.z.toFixed(3)})`
console.log('PLANT handL',v3(p.handL),'handR',v3(p.handR),'shouL',v3(p.shouL))
console.log('       footL',v3(p.footL),'kneeL',v3(p.kneeL),'hip.y',p.hip.y.toFixed(3),'head.y',p.head.y.toFixed(3))
console.log('REST  handL',v3(r.handL),'handR',v3(r.handR),'shouL',v3(r.shouL))
console.log('       footL',v3(r.footL),'kneeL',v3(r.kneeL),'hip.y',r.hip.y.toFixed(3),'head.y',r.head.y.toFixed(3))
console.log('rest handL↔kneeL',r.handL.distanceTo(r.kneeL).toFixed(3),
  '| plant handL↔kneeL',p.handL.distanceTo(p.kneeL).toFixed(3))
console.log('rest handL.y-footL.y',(r.handL.y-r.footL.y).toFixed(3),
  '| rest handR.y-footR.y',(r.handR.y-r.footR.y).toFixed(3))
console.log('head rest-plant',(r.head.y-p.head.y).toFixed(3))
