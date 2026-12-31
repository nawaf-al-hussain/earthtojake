import {Vector3,Quaternion,Group,Vector2,Vector4,MeshBasicMaterial} from 'three'
import {load} from './real.mjs'
import {cuttingTable} from '../../src/player/atelier.js'
import {cut} from '../../src/player/cut.js'
import {movement} from '../../src/player/movement.js'
import {hairSpring} from '../../src/player/hair.js'
import {poseHold} from '../../src/player/cadence.js'
import {ease} from '../../src/player/ease.js'
import {director} from '../../src/player/phases.js'
import {bounded} from '../../src/player/bounded.js'
export const V=(x,y,z)=>new Vector3(x,y,z)
export const air=(extra={})=>({mode:'air',age:0,dive:false,touchdown:Infinity,clearance:150,velocity:V(0,-9,14),speed:0,hand:0,anchor:null,tension:0,catchAge:Infinity,catchSpeed:0,
  impact:0,windup:false,wetTouch:false,move:null,moveAge:0,hoist:null,holdDist:0,runWall:null,wall:null,releaseQuality:0,releaseRise:0,sample:null,grade:null,support:null,beam:null,water:null,...extra})
// cadence off by default: the sheets and measures read every drawing
export async function own(mesh=true){
  const asset=await load(), table=cuttingTable(asset)
  const actor=mesh ? table.finish(new MeshBasicMaterial(),cut(table,{})) : null
  const root=new Group(); root.add(asset.scene); root.updateMatrixWorld(true)
  const bones=table.bones
  const u=v=>({value:v})
  const uniforms={time:u(0),look:u(new Vector4()),motion:u(new Vector4()),recognition:u(new Vector3()),curlLag:u(new Vector3()),damp:u(new Vector2(-1e4,0))}
  const feet=[V(),V()],eyes=V(),t2={bones,bind:table.bind}
  const animate=movement({table:t2,root,uniforms,feet,eyes})
  const follow=hairSpring(t2,root),hold=poseHold(bones),direct=director()
  const smooth=ease(root,bones)
  // The game's last pass keeps shoes and hands out of solids. Pass a motor's
  // limits as s.limits, or contact will look far worse than it is in play.
  const bounds=bounded({table:t2,root,feet,eyes})
  return {root,bones,feet,actor,table:t2,frame(s,t,dt,reset){
    root.position.set(s.x,s.y,s.z);root.rotation.y=s.yaw
    const action=direct(s.action,dt,reset)
    bounds.restore()
    hold.restore()
    smooth.restore()
    animate(t,dt,s.pace,reset,action)
    s.after?.(t,dt,reset)
    follow(dt,reset,uniforms.curlLag.value)
    smooth.apply(dt,reset,!!s.dancing || action?.mode==='vault',action && action.mode+' '+action.move)
    root.updateMatrixWorld(true)
    if(s.limits){s.limits.gather(root.position);bounds.apply(dt,reset,action,s.limits);root.updateMatrixWorld(true)}
    feet.stroke=0
  }}
}
export const W=(bones,n)=>bones.find(b=>b.name===n).getWorldPosition(V())
