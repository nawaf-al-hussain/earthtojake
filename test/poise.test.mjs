// How the figure carries itself as it flies in the course maker: it leans
// into its travel, within bounds, with no jumps, the same at 30 and 60
// frames a second, and comes upright again at rest.
import test from 'node:test'
import assert from 'node:assert/strict'
import {Object3D,Vector3} from 'three'
import {flight} from '../src/game/courses/flight.js'
import {poise,PIVOT,BACK,AHEAD,SIDE,SETTLED} from '../src/game/courses/poise.js'

const D=180/Math.PI
// The view's yaw and pitch, the hands, and how long: one leg of a flight.
const legs=[
  ['hover',2,{}],['forward',2,{y:1}],['boost',2.5,{y:1,boost:true}],['turn',1,{y:1},2.35],['stop',1.5,{}],
  ['climb',2,{y:1},0,-.9],['dive',2,{y:1},0,1.2],['dive boost',1.5,{y:1,boost:true}],['level',.6,{},0,0],
  ['left',1.5,{x:-1}],['right',1.5,{x:1}],['back',1.5,{y:-1}],['ahead',1.5,{y:1}],['reverse',1.5,{y:-1}],
  ['rise',1.5,{z:1}],['sink',1.5,{z:-1}],['boost back',2,{y:-1,boost:true}],['hard turn',1.5,{y:1,boost:true},4],
  ['rest',2.5,{}]
]
function fly(fps,see=()=>{}){
  const dt=1/fps,wings=flight(),body=poise(),end={}
  let yaw=0,pitch=0
  for(const [name,span,hands,turn=0,aim] of legs){
    if(aim!=null)pitch=aim
    for(let t=0;t<span-1e-9;t+=dt){
      yaw+=turn*dt
      const v=wings.step(dt,hands,yaw,pitch)
      see(name,body.step(dt,v,yaw),v,yaw)
    }
    end[name]={...body.state,yaw}
  }
  return end
}

test('the body leans into its travel: forward, further at a boost, back, and to the side',()=>{
  const end=fly(60)
  assert(Math.abs(end.hover.pitch-SETTLED)<.05&&Math.abs(end.hover.roll)<.05,'Upright hovering')
  assert(end.forward.pitch>.3,'Leans into a flight forward: '+(end.forward.pitch*D).toFixed(0))
  assert(end.boost.pitch>end.forward.pitch+.2,'Further at a boost')
  assert(end.dive.pitch>end.forward.pitch+.3,'Further down into a dive')
  assert(end.climb.pitch<end.forward.pitch-.2,'Less up a climb')
  assert(end['dive boost'].pitch>Math.PI/2,'Head first down a fast dive')
  assert(end.back.pitch<SETTLED-.2,'Sits back flying backwards')
  assert(end.left.roll<-.2&&end.right.roll>.2,'Leans into a strafe, left and right')
  assert(end.turn.roll<-.3,'Banks into a turn to the left')
  assert(Math.abs(end.rise.pitch-SETTLED)<.1&&Math.abs(end.sink.pitch-SETTLED)<.1,'Feet first straight up or down')
})

test('it faces the way the view looks, so a reversal or a strafe never turns it round',()=>{
  let most=0
  fly(60,(name,s,v,yaw)=>{
    if(['left','right','back','ahead','reverse','rise','sink'].includes(name)){
      const off=Math.abs(Math.atan2(Math.sin(s.heading-yaw-Math.PI),Math.cos(s.heading-yaw-Math.PI)))
      most=Math.max(most,off)
    }
  })
  assert(most<.01,'Off the view by '+(most*D).toFixed(1)+' degrees')
})

test('the lean stays in bounds, changes without a jump, and comes upright at rest',()=>{
  for(const fps of [30,60,144]){
    let last=null,step=0,turn=0
    const end=fly(fps,(name,s)=>{
      assert(s.pitch>=BACK-.05&&s.pitch<=AHEAD+.05,'Pitch out of bounds: '+(s.pitch*D).toFixed(0))
      assert(Math.abs(s.roll)<=SIDE+.05,'Roll out of bounds: '+(s.roll*D).toFixed(0))
      if(last){
        step=Math.max(step,Math.abs(s.pitch-last.pitch),Math.abs(s.roll-last.roll))
        turn=Math.max(turn,Math.abs(Math.atan2(Math.sin(s.heading-last.heading),Math.cos(s.heading-last.heading))))
      }
      last={pitch:s.pitch,roll:s.roll,heading:s.heading}
    })
    // A spring, not a snap: a few hundred degrees a second at the most.
    assert(step*fps*D<300,fps+' fps: the lean jumps '+(step*fps*D).toFixed(0)+' degrees a second')
    assert(turn*fps*D<400,fps+' fps: the heading jumps '+(turn*fps*D).toFixed(0)+' degrees a second')
    assert(Math.abs(end.rest.pitch-SETTLED)<.06&&Math.abs(end.rest.roll)<.06,fps+' fps: upright at rest')
    assert(Math.abs(end.stop.pitch-SETTLED)<.1,fps+' fps: upright soon after stopping')
  }
})

test('the path is the same at 30 and 60 frames a second',()=>{
  const at30=fly(30),at60=fly(60)
  for(const name of Object.keys(at60)){
    assert(Math.abs(at30[name].pitch-at60[name].pitch)<.06,name+': pitch '+(at30[name].pitch*D).toFixed(1)+' and '+(at60[name].pitch*D).toFixed(1))
    assert(Math.abs(at30[name].roll-at60[name].roll)<.06,name+': roll')
  }
})

test('the pose is given a gentle fall under the travel, never a dive',()=>{
  fly(60,(name,s,v)=>{
    assert(s.felt.y<0&&s.felt.y>-17,'Fall '+s.felt.y)
    const flat=Math.hypot(s.felt.x,s.felt.z),real=Math.hypot(v.x,v.z)
    assert(flat<=real+1e-6,'No faster across than it flies')
  })
})

test('the figure turns about its middle, which stays where it is',()=>{
  const body=poise(),root=new Object3D(),feet=new Vector3(12,40,-7),middle=new Vector3()
  const wings=flight()
  for(let i=0;i<120;i++){
    const v=wings.step(1/60,{y:1,x:.5,boost:true},.7,.4)
    body.step(1/60,v,.7)
    body.place(root,feet)
    root.updateMatrixWorld()
    middle.set(0,PIVOT,0).applyMatrix4(root.matrixWorld)
    assert(middle.distanceTo(new Vector3(12,40+PIVOT+body.state.lift,-7))<1e-9)
    assert.equal(root.rotation.order,'YXZ')
    assert(Math.abs(root.rotation.y-body.state.heading)<1e-9,'The yaw the pose reads is the heading')
  }
})
