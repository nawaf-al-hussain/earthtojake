import test from 'node:test'
import assert from 'node:assert/strict'
import {PerspectiveCamera,Vector3} from 'three'
import {createLens} from '../src/game/camera.js'
import {createMotor} from '../src/game/motor.js'
import {hold,ease,share,near,far,side,back,before,most,going,behind,facing,climb,climbing,pace,quicken,settle,foot,air,tight,roomy,toward,steep,over} from '../src/game/follow.js'

const tick=1/60,degrees=180/Math.PI
const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a))

test('a hand keeps the view for a moment, then the follow eases back in',()=>{
  assert.equal(share(0),0)
  assert.equal(share(hold),0)
  assert.equal(share(hold+ease),1)
  assert.equal(share(Infinity),1)
  // Long enough not to tug at the end of a drag, short enough not to feel broken.
  assert(hold>=.5&&hold<=1&&ease>=.8&&ease<=1.3)
})

test('the turn is gentle at low speed, quicker at speed, and leaves a small one alone',()=>{
  for(const aerial of [false,true]){
    let last=0
    for(const speed of [1,3,8,17,30,60]){
      const rate=behind(Math.PI/2,speed,aerial)
      assert(rate>=last-1e-9,'slower at '+speed+' m/s')
      assert(rate<=(aerial?air:foot)[1]+1e-9)
      assert(Math.abs(behind(-Math.PI/2,speed,aerial)+rate)<1e-12,'the other way round is the mirror image')
      last=rate
    }
    assert(last>1)
    assert.equal(behind(near*.99,40,aerial),0)
    assert(behind(far,40,aerial)>.2)
    // Standing still, there is no way to go.
    assert.equal(going(.3,aerial),0)
    assert.equal(behind(1.5,.3,aerial),0)
  }
  assert(most(7.6,false)<most(40,true))
  // With the stick leaned the pull is in proportion to how far.
  assert(behind(.4,30,true,1)<behind(.4,30,true,0))
  // Coming back toward the view.
  assert.equal(before(0),1)
  assert.equal(before(side),1)
  assert.equal(before(back),0)
  assert.equal(before(-Math.PI),0)
  // On a wall it comes part of the way round, slowly.
  assert.equal(facing(climb[0]),0)
  assert.equal(facing(climb[1]),climbing)
  assert.equal(facing(-climb[1]),-climbing)
})

test('the turn gets going and stops without a jolt',()=>{
  let rate=0
  for(let i=0;i<120;i++){
    const next=pace(rate,i<60?1.2:0,tick)
    assert(Math.abs(next-rate)<=Math.max(quicken,settle)*tick+1e-9)
    rate=next
    if(i===59)assert(Math.abs(rate-1.2)<1e-9)
  }
  assert.equal(rate,0)
})

// The real movement and view over a wide empty floor, or high over it.
function stage({assist=true,speed=0,height=0,walls=[]}={}){
  const shapes=[{x:0,y:-1,z:0,w:9000,h:2,d:9000,tag:'building',player:true,camera:true},
    ...walls.map(w=>({y:200,h:400,tag:'building',player:true,camera:true,...w}))]
  const ctx={shapes,edges:[['x',-4e3,1],['x',4e3,-1],['z',-4e3,1],['z',4e3,-1]]}
  const motor=createMotor(ctx),camera=new PerspectiveCamera(44,16/9,.1,4000),lens=createLens(camera,motor,ctx)
  motor.reset([0,height,0],Math.PI,0)
  motor.velocity.set(0,0,-speed)
  lens.reset({yaw:0,pitch:.1})
  let t=0
  const s={motor,lens,camera,p:motor.position,v:motor.velocity,mark:null,top:0,
    step(input={},look={}){
      lens.assist=assist
      lens.look(look)
      const hand=!!(look.dx||look.dy),last=lens.yaw
      const l=Math.max(1,Math.hypot(input.x??0,input.y??0))
      const i={...input,x:(input.x??0)/l,y:(input.y??0)/l}
      motor.step(t+=tick,tick,i,lens.yaw,lens.pitch)
      lens.update(tick,i,motor.position,s.mark)
      if(!hand)s.top=Math.max(s.top,Math.abs(lens.yaw-last)/tick)
    },
    run(seconds,input,look){for(let i=0;i<Math.round(seconds/tick);i++)s.step(input,look);return s},
    // How far the way she goes is off the middle of the view, in degrees.
    get off(){return wrap(Math.atan2(-s.v.x,-s.v.z)-lens.yaw)*degrees}}
  return s
}

test('forward held, on foot or in the air, the path is the same with the assist on and the view never moves',()=>{
  for(const scene of [{},{speed:40,height:900}])for(const run of [false,true]){
    const [on,off]=[true,false].map(assist=>stage({...scene,assist}).run(6,{y:1,run}))
    assert.equal(on.lens.yaw,0)
    assert.deepEqual(on.p.toArray(),off.p.toArray())
  }
})

test('held sideways, the player goes round an even arc, not a spin',()=>{
  for(const [run,walk,least] of [[false,true,3],[false,false,8],[true,false,12]]){
    const s=stage().run(1,{y:1,run,walk}).run(1.5,{x:1,run,walk})
    const yaws=[]
    for(let i=0;i<240;i++){s.step({x:1,run,walk});yaws.push(s.lens.yaw)}
    const rates=yaws.slice(1).map((y,i)=>(y-yaws[i])/tick)
    // One steady turn: no speeding up as the stick and the view feed each other.
    assert(Math.max(...rates)<0)
    assert(Math.max(...rates)-Math.min(...rates)<.02)
    const radius=Math.hypot(s.v.x,s.v.z)/-rates.at(-1)
    assert(radius>least,'the arc is only '+radius.toFixed(1)+' m wide')
    assert(Math.abs(s.off+90)<3)
    // Forward again, it goes on the way the view has come to.
    s.run(.5,{y:1,run,walk})
    const yaw=s.lens.yaw
    s.run(2,{y:1,run,walk})
    assert.equal(s.lens.yaw,yaw)
    assert(Math.abs(s.off)<.1)
  }
})

test('running at the camera, or pulling back toward it, never turns the view',()=>{
  for(const input of [{y:-1},{x:1,y:-1},{x:-1,y:-1}]){
    const s=stage().run(1,{y:1}).run(5,input)
    assert.equal(s.lens.yaw,0)
    const air=stage({speed:25,height:900}).run(5,input)
    assert.equal(air.lens.yaw,0)
  }
})

// Held back, the stick points away from the view wherever the view goes: a
// view that came round would lead the player in a circle for as long as it
// is held, and never get behind.
test('held straight back, the player goes straight back for as long as it is held',()=>{
  for(const run of [false,true]){
    const s=stage().run(20,{y:-1,run})
    assert.equal(s.lens.yaw,0)
    assert(Math.abs(s.p.x)<1e-6&&s.p.z>140)
  }
})

test('the view does not turn into a wall, and turns out of one to the free side',()=>{
  assert.equal(toward(tight),0)
  assert.equal(toward(roomy),1)
  // A wall close behind her, right where the view would come to, and a body
  // that is leaving it but has not got away yet.
  const leave=yaw=>{
    const s=stage({height:100,walls:[{x:0,z:52.5,w:400,d:100}]})
    s.lens.reset({yaw,pitch:.1})
    s.motor.step=(t,dt)=>{s.motor.action.mode='air';s.v.set(0,0,-9);if(s.gone)s.p.z-=9*dt}
    return s
  }
  const s=leave(1.5).run(4,{})
  assert(s.lens.yaw>.6&&s.lens.yaw<1.5,'it waits at '+(s.lens.yaw*degrees).toFixed(0)+' degrees')
  assert(s.lens.arm>tight*5.6,'the view is left with '+s.lens.arm.toFixed(1)+' m')
  s.gone=true
  s.run(4,{})
  assert(Math.abs(s.off)<12,'it never came round: '+s.off.toFixed(0))
  // With the wall already in the way, it looks to the side.
  for(const yaw of [.1,-.1]){
    const c=leave(yaw).run(2,{})
    assert(Math.abs(c.lens.yaw)>.6&&c.lens.arm>tight*5.6,'still squeezed to '+c.lens.arm.toFixed(1)+' m')
  }
})

test('a wall never gives a view from straight above',()=>{
  // (The eye's own easing can add a few degrees.)
  // Hung on a wall that stands right where the view is, with nothing to turn to.
  for(const input of [{},{y:-1}]){
    const s=stage({height:100,walls:[{x:0,z:50.5,w:400,d:100}]})
    s.motor.step=()=>{s.motor.action.mode='wall';s.motor.action.wall=new Vector3(0,0,-1);s.v.set(0,6,0);s.p.y+=.1}
    let top=0
    for(let i=0;i<300;i++){s.step(input);top=Math.max(top,s.lens.rise)}
    assert(steep<over&&top<over+.07,'looked down '+(top*degrees).toFixed(0)+' degrees')
  }
})

test('standing still the view stays where the player left it',()=>{
  const s=stage().run(1,{}).run(.5,{},{dx:.03})
  const yaw=s.lens.yaw
  s.run(8,{})
  assert.equal(s.lens.yaw,yaw)
})

test('a drag wins at once, is kept for a moment, and the view then eases back behind',()=>{
  const s=stage({speed:30,height:900}).run(1,{})
  s.run(.5,{},{dx:.05})
  const held=s.lens.yaw
  assert(Math.abs(held-1.5)<1e-9,'the drag is the whole turn while it lasts')
  s.run(hold-tick,{})
  assert.equal(s.lens.yaw,held,'the view moved during the wait')
  s.run(.2,{})
  assert(held-s.lens.yaw<.02,'the return starts gently')
  s.run(2.8,{})
  assert(Math.abs(s.off)<12,'still '+s.off.toFixed(1)+' degrees off')
  assert(s.top<=air[1]+1e-9)
  // Looking round a corner with forward held is where she means to fly: the
  // body comes round to the view, not the view back to the body.
  const turn=stage({speed:25,height:900}).run(.5,{y:1})
  turn.run(.5,{y:1},{dx:.05})
  const aim=turn.lens.yaw
  turn.run(3,{y:1})
  assert(Math.abs(turn.lens.yaw-aim)<.05,'the corner was taken back by '+((aim-turn.lens.yaw)*degrees).toFixed(1)+' degrees')
  assert(Math.abs(turn.off)<5)
})

test('in a race it follows the player, not the sphere, and a turn to the sphere is not undone at once',()=>{
  const s=stage({speed:30,height:900})
  s.mark=new Vector3(-400,880,-100)
  s.run(1.5,{y:1})
  assert.equal(s.lens.yaw,0)
  s.lens.face()
  s.run(.4,{})
  const faced=s.lens.yaw
  assert(faced>1,'the sphere is off to the left: '+faced.toFixed(2))
  s.run(1.5,{})
  assert(Math.abs(s.lens.yaw-faced)<.02,'the turn to the sphere was taken back')
  s.run(3.5,{})
  assert(Math.abs(s.off)<12)
})

test('on a wall the view is calm: it comes to the wall for forward alone, and not on a wall run',()=>{
  // A body held on a wall off to the side, as the movement reports one.
  const hang=(input,set)=>{
    const s=stage({height:0})
    const {action}=s.motor
    s.motor.step=()=>{action.mode='wall';action.wall=new Vector3(Math.sin(1.4),0,Math.cos(1.4));s.v.set(0,6,0);set?.(action,s)}
    return s.run(5,input)
  }
  const s=hang({y:1})
  assert(Math.abs(1.4-s.lens.yaw-climb[0])<.15,'it stopped '+((1.4-s.lens.yaw)*degrees).toFixed(0)+' degrees short')
  assert(s.top<=climbing+1e-9)
  assert.equal(hang({x:1}).lens.yaw,0)
  assert.equal(hang({y:1},(a,s)=>{a.mode='air';a.move='wallrun';a.wall=null;s.v.set(-9,0,0)}).lens.yaw,0)
})

// The view without the assist, over a fixed flight with every kind of look:
// the numbers are what the game gave before the assist became a follow.
test('with the assist off the view is the one the game always had',()=>{
  const s=stage({assist:false,speed:20,height:600}),seen=[]
  s.mark=new Vector3(-300,420,-500)
  const looks=[{},{dx:.02},{dy:-.01},{locked:true,dx:-.03,dy:.004},{},{zoom:-.02}]
  const sticks=[{},{y:1},{x:1},{x:-.4,y:.8},{},{y:-1,run:true}]
  for(let i=0;i<900;i++){
    if(i===400)s.lens.face()
    s.step(sticks[Math.floor(i/70)%sticks.length],i%150<40?looks[Math.floor(i/150)%looks.length]:{})
    if(i%150===149)seen.push([s.lens.yaw,s.lens.pitch,s.camera.fov,...s.camera.position.toArray()])
  }
  // Yaw, pitch, field of view and where the eye is, every two and a half seconds.
  const was=[[0,0.863361,60.101233,0.207685,534.942123,-45.921232],
    [0.8,1.082791,66.833209,21.507383,357.018593,-95.635769],
    [0.732639,-0.403727,69.034134,39.425671,128.882271,-138.503972],
    [-0.467361,-0.145512,44.740278,58.003218,0.593318,-158.248253],
    [-0.467361,-0.145512,44.004974,62.442474,0.596199,-164.317488],
    [-0.467361,-0.145512,44.036978,55.172043,0.712147,-149.910621]]
  for(const [i,row] of was.entries())for(const [k,n] of row.entries())
    assert(Math.abs(seen[i][k]-n)<1e-4,`after ${(i+1)*2.5} s, ${seen[i][k]} was ${n}`)
})
