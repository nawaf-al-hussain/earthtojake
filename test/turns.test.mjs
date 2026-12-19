import test from 'node:test'
import assert from 'node:assert/strict'
import {PerspectiveCamera,Vector3} from 'three'
import {createLens} from '../src/game/camera.js'

const tick=1/60
// Solid boxes, [[low],[high]] corners: how far a probe of radius r gets from a toward b.
const slabs=boxes=>(a,b,r=0)=>{
  const from=[a.x,a.y,a.z],step=[b.x-a.x,b.y-a.y,b.z-a.z]
  let clear=1
  for(const [low,high] of boxes){
    let enter=0,leave=1
    for(let i=0;i<3&&enter<=leave;i++){
      if(Math.abs(step[i])<1e-9){if(from[i]<low[i]-r||from[i]>high[i]+r)leave=-1}
      else {
        const one=(low[i]-r-from[i])/step[i],other=(high[i]+r-from[i])/step[i]
        enter=Math.max(enter,Math.min(one,other))
        leave=Math.min(leave,Math.max(one,other))
      }
    }
    if(enter<=leave)clear=Math.min(clear,enter)
  }
  return clear*a.distanceTo(b)
}

// A figure standing (or flying at `speed`) among `boxes`, her view turned
// by the pointer's `look(i)` over tick i and by keys' `keys(i)` on it. A
// frame of `frame` ticks reads all of the pointer's look at once, on its
// first tick, as the game's loop does; keys turn the view a tick at a time.
// `span` tells the view how many ticks the frame runs.
function play({mode='ground',from=[0,0,0],speed=[0,0,0],boxes=[],ticks=240,look=()=>({}),keys=()=>({}),frame=1,
  span=true,captured=false,mark=null,face=-1,aspect=16/9}={}){
  const camera=new PerspectiveCamera(50,aspect,.1,4000)
  const position=new Vector3(...from),velocity=new Vector3(...speed)
  const action={mode,age:1,velocity,hand:0,anchor:null,wall:null,support:null,grade:null,sample:null,
    impact:0,tension:0,dive:false,touchdown:Infinity,clearance:mode==='air'?150:0,drop:0,releaseRise:0,catchAge:Infinity,
    catchSpeed:0,ascent:null,hoist:null}
  const lens=createLens(camera,{position,velocity,action,yaw:Math.PI,cast:slabs(boxes)},{})
  lens.reset({yaw:0,pitch:.2,zoom:5.24})
  const out=[],chest=new Vector3()
  for(let i=0;i<ticks;i++){
    let dx=0,dy=0
    if(i%frame===0)for(let j=i;j<i+frame;j++){
      dx+=look(j).dx??0
      dy+=look(j).dy??0
    }
    const key=keys(i)
    lens.look({locked:captured,dx:dx+(key.dx??0),dy:dy+(key.dy??0),...(span?{span:frame-i%frame,pointer:{dx,dy}}:{})})
    if(i===face)lens.face()
    position.addScaledVector(velocity,tick)
    lens.update(tick,{},position,mark)
    camera.updateMatrixWorld(true)
    chest.copy(position).setY(position.y+1.1).project(camera)
    out.push({i,drawn:(i+1)%frame===0,eye:camera.position.toArray(),turn:camera.quaternion.toArray(),
      yaw:lens.yaw,pitch:lens.pitch,arm:lens.arm,chest:[chest.x,chest.y],p:position.toArray()})
  }
  return out
}
const apart=(a,b)=>Math.max(...a.map((x,i)=>Math.abs(x-b[i])))

// A wall beside her and one behind, close enough that a turn sweeps the
// boom into them. A turn left and down, a pause, and a fast turn back up.
const yard=[[[1.2,-1,-6],[3,12,6]],[[-6,-1,4],[6,12,5]]]
const sweep=i=>i>=32&&i<128?{dx:1/16,dy:i<64?1/64:i<96?-1/64:0}:i>=160&&i<208?{dx:-1/8}:{}

test('a slow frame draws a turn as the same view a tick at a time would',()=>{
  const smooth=play({boxes:yard,look:sweep})
  for(const frame of [2,4]){
    const drawn=play({boxes:yard,look:sweep,frame})
    for(const f of drawn.filter(f=>f.drawn)){
      const g=smooth[f.i]
      assert(apart(f.eye,g.eye)<1e-9&&apart(f.turn,g.turn)<1e-9,
        `${60/frame} fps, tick ${f.i}: the eye is ${Math.hypot(...f.eye.map((x,k)=>x-g.eye[k])).toFixed(2)} m off the view at 60`)
    }
    // The aim turns at once, on the frame's first tick, as it always has:
    // the figure is steered and aims her line as before.
    const before=play({boxes:yard,look:sweep,frame,span:false})
    assert(drawn.every((f,i)=>f.yaw===before[i].yaw&&f.pitch===before[i].pitch),'The aim changed')
    // Drawn all at once, the same turn puts the eye somewhere else.
    const off=Math.max(...before.filter(f=>f.drawn).map(f=>Math.hypot(...f.eye.map((x,k)=>x-smooth[f.i].eye[k]))))
    assert(off>.05,`${60/frame} fps: the check must cover a turn the walls draw differently (${off.toFixed(3)} m)`)
  }
  // Keys turn the view a tick at a time at any frame rate, and the eye
  // draws their turn as it comes, tick by tick.
  const keyed=play({boxes:yard,keys:sweep})
  for(const frame of [2,4]){
    const drawn=play({boxes:yard,keys:sweep,frame})
    assert(drawn.every((f,i)=>apart(f.eye,keyed[i].eye)===0&&apart(f.turn,keyed[i].turn)===0),`${60/frame} fps: keys drew another view`)
  }
})

test('a fast turn keeps the figure steady in the frame',()=>{
  // Flying in open sky, the view swung round at 16 rad/s, a turn a fast
  // flick makes, and held there.
  for(const captured of [false,true]){
    const frames=play({mode:'air',from:[0,270,0],speed:[0,0,-50],ticks:150,captured,look:i=>i>=60&&i<120?{dx:16*tick}:{}})
    const steps=frames.slice(30).map((f,i)=>Math.hypot(f.chest[0]-frames[i+29].chest[0],f.chest[1]-frames[i+29].chest[1]))
    assert(Math.max(...steps)<.03,`The figure jumped ${Math.max(...steps).toFixed(3)} of the half frame in a tick`)
    // Seen from the turning view, the eye keeps its place behind her, give
    // or take the shoulder's lean into the flight: no tick where it lags out
    // to the side and then snaps back.
    const side=frames.slice(30).map(f=>(f.eye[0]-f.p[0])*Math.cos(f.yaw)-(f.eye[2]-f.p[2])*Math.sin(f.yaw))
    const slips=side.map((x,i)=>i?Math.abs(x-side[i-1]):0)
    assert(Math.max(...slips)<.3,`The eye slipped ${Math.max(...slips).toFixed(3)} m sideways in a tick`)
  }
})

test('the view turns on through a half turn and round again without a jump',()=>{
  // Round and round at 3 rad/s, through ±180° many times, at 60 and at 15 fps.
  for(const frame of [1,4]){
    const frames=play({ticks:600,frame,look:i=>i>=32&&i<568?{dx:3*tick}:{}})
    const around=frames.map(f=>Math.atan2(f.eye[0]-f.p[0],f.eye[2]-f.p[2]))
    const steps=around.map((a,i)=>i?Math.atan2(Math.sin(a-around[i-1]),Math.cos(a-around[i-1])):0).slice(33,567)
    assert(steps.every(s=>Math.abs(s-3*tick)<.002),`${60/frame} fps: the eye stepped `+Math.max(...steps.map(Math.abs)).toFixed(3)+' rad round her')
    assert(frames.at(-1).yaw>8*Math.PI,'The check must turn the view round several times')
  }
  // Facing a mark just past the half turn goes the short way round.
  const start=Math.PI-.05+2*Math.PI*3,mark=new Vector3(-Math.sin(-Math.PI+.05)*2000,0,-Math.cos(-Math.PI+.05)*2000)
  const faced=play({ticks:60,mark,face:10,look:i=>i===0?{dx:start}:{}})
  assert(Math.abs(faced.at(-1).yaw-(start+.1))<.01,'The view turned '+(faced.at(-1).yaw-start).toFixed(2)+' rad to face it')
})
