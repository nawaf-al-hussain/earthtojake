import test from 'node:test'
import assert from 'node:assert/strict'
import {PerspectiveCamera,Vector3} from 'three'
import {createLens} from '../src/game/camera.js'

const tick=1/60,STREET=-19.2
// Standing on a street that is no solid of the city's, as on the island's
// streets: only the body's own level holds her up. Water lies past z = 20.
function stand({street=true,from=[0,STREET,0],yaw=0,look=()=>null,seconds=3,aspect=16/9}={}){
  const camera=new PerspectiveCamera(50,aspect,.1,4000)
  const position=new Vector3(...from),velocity=new Vector3()
  const action={mode:'ground',age:1,velocity,hand:0,anchor:null,wall:null,support:null,grade:null,sample:null,
    impact:0,tension:0,dive:false,touchdown:Infinity,clearance:0,drop:0,releaseRise:0,catchAge:Infinity,
    catchSpeed:0,ascent:null,hoist:null}
  const motor={position,velocity,action,yaw:Math.PI,cast:(a,b)=>a.distanceTo(b),
    ...(street?{street:(x,z)=>z>20?-Infinity:STREET}:{})}
  const lens=createLens(camera,motor,{crossing:true})
  lens.reset({yaw,pitch:.1,zoom:5.24})
  const frames=[],chest=new Vector3()
  for(let i=1;i<=seconds/tick;i++){
    const t=i*tick
    lens.look({...look(t)})
    lens.update(tick,{},position)
    const e=camera.position
    chest.copy(position).setY(position.y+1.1).project(camera)
    frames.push({t,y:e.y,over:e.z>20?e.y+22.2:e.y-STREET,x:e.x,z:e.z,arm:lens.arm,rise:lens.rise,pitch:lens.pitch,
      chest:[chest.x,chest.y]})
  }
  return frames
}
// Tilt the view all the way up over the first second, then turn it round.
const upAndRound=t=>t<1?{dy:-.025}:t<3?{dx:Math.PI*tick}:null

test('looking up from the street, the eye stays over it and draws in along it',()=>{
  const frames=stand({look:upAndRound})
  const lowest=Math.min(...frames.map(f=>f.over))
  assert(lowest>=.14-1e-9,'The eye went '+lowest.toFixed(3)+' m over the street')
  // Looking up, the boom draws in along the street rather than stopping the view.
  const up=frames.filter(f=>f.t>1.2)
  assert(Math.max(...up.map(f=>f.arm))<2.2,'The boom stayed out at '+Math.max(...up.map(f=>f.arm)).toFixed(2)+' m')
  assert(Math.max(...up.map(f=>f.rise))< -.6,'The view stopped looking up at '+Math.max(...up.map(f=>f.rise)).toFixed(2))
  // It slides in as smoothly as the hand tilts it, the figure kept in frame.
  const kinks=frames.map((f,i)=>i>1?Math.hypot(f.x-2*frames[i-1].x+frames[i-2].x,f.y-2*frames[i-1].y+frames[i-2].y,
    f.z-2*frames[i-1].z+frames[i-2].z):0)
  assert(Math.max(...kinks)<.15,'The eye lurched '+Math.max(...kinks).toFixed(2)+' m in a tick')
  const shifts=frames.map((f,i)=>i?Math.hypot(f.chest[0]-frames[i-1].chest[0],f.chest[1]-frames[i-1].chest[1]):0)
  assert(Math.max(...shifts)<.1,'The figure jumped '+Math.max(...shifts).toFixed(2)+' of the half frame')
  assert(frames.every(f=>Math.abs(f.chest[0])<.6&&Math.abs(f.chest[1])<.6),'The figure left the middle of the frame')
  // A view at its usual angle keeps its usual length.
  const level=stand()
  assert(Math.abs(level.at(-1).arm-5.24)<.05,'The usual boom is '+level.at(-1).arm.toFixed(2)+' m')
  // The same look with no street under the probes goes under it.
  const under=Math.min(...stand({street:false,look:upAndRound}).map(f=>f.over))
  assert(under< -1,'The check must cover a view that went under the street: '+under.toFixed(2))
})

test('over water the view keeps to the surface, past the street\'s edge',()=>{
  // On the quay, turned to look up with the water behind her.
  const frames=stand({from:[0,STREET,18],yaw:0,look:t=>t<1?{dy:-.025}:null,seconds:2})
  const water=frames.filter(f=>f.z>20)
  assert(water.length,'The check needs the eye out over the water')
  assert(Math.min(...water.map(f=>f.y))>=-22.2+.277-1e-9,'The eye went under the water')
  assert(Math.min(...frames.filter(f=>f.z<=20).map(f=>f.over))>=.14-1e-9,'The eye went under the quay')
})
