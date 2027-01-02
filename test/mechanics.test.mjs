// Wall-to-wall kicks and the slingshot, on the real motor.
import test from 'node:test'
import assert from 'node:assert/strict'
import {createMotor} from '../src/game/motor.js'
import {loop} from '../src/game/motion/loop.js'
import {Vector3} from 'three'

const ground={tag:'building',x:0,y:-1,z:0,w:300,h:2,d:300}
const face=z=>({tag:'building',grip:true,x:0,y:40,z,w:40,h:80,d:10})

test('kick after kick climbs between two facing walls',()=>{
  const m=createMotor({shapes:[ground,face(-5),face(9)]}); m.reset([0,0,2],Math.PI,0)
  let t=0, on=0, kicks=0; const caught=[]
  for(let i=0;i<600;i++){
    on=m.action.mode==='wall' ? on+1 : 0
    const kick=on===20 && kicks<3
    if(on===1) caught.push([Math.sign(m.position.z-2),m.position.y])
    if(kick)kicks++
    m.step(t+=1/60,1/60,{x:0,y:kicks?0:1,run:!kicks,jump:kick,jumpPressed:kick,jumpDown:kick},0,0)
  }
  assert(kicks===3 && caught.length>=4,`kicks ${kicks}, caught ${caught.length}`)
  for(let i=1;i<4;i++){
    assert(caught[i][0]!==caught[i-1][0],'the other wall each time')
    assert(caught[i][1]>caught[i-1][1]+3,'and higher')
  }
})

function leap(wait,anchors=true){
  const roof={tag:'building',x:0,y:5,z:0,w:60,h:10,d:60,roof:true}
  // The sign she slings from: a real face eleven metres ahead of the mark,
  // low enough that the yank's arc clears it.
  const shapes=[ground,roof]
  if(anchors) shapes.push({tag:'building',grip:true,x:0,y:12,z:-15,w:26,h:4,d:8})
  const m=createMotor({shapes}); m.reset([0,10,0],0,0)
  let t=0, rise=0, far=0, launched=false
  const step=input=>m.step(t+=1/60,1/60,{x:0,y:0,...input},0,0)
  for(let i=0;i<30;i++)step({})
  for(let i=0;i<wait*60;i++)step({run:true})
  step({run:true,jump:true,jumpPressed:true,jumpDown:true})
  for(let i=0;i<60;i++){step({run:true}); rise=Math.max(rise,m.position.y-10); far=Math.hypot(m.position.x,m.position.z); launched ||= m.action.move==='launch'}
  return {rise,far,launched}
}

test('a full wind-up slings her far; a quick jump is just a jump',()=>{
  const quick=leap(.3), full=leap(1.8)
  assert(!quick.launched,'quick')
  assert(full.launched && full.rise>quick.rise+4 && full.far>quick.far+20,JSON.stringify({quick,full}))
  assert(full.far>50,'the owner asked the pull even stronger ('+full.far+')')
})

test('a bare roof slings from its own rim, both lines on the one lip',()=>{
  // The owner's round 4: when no building, post or prop takes the cones,
  // the surface she stands on offers its own ending — the roof's rim
  // ahead, a real step down — and both lines take the one lip in a Y.
  const roof={tag:'building',x:0,y:5,z:0,w:60,h:10,d:60,roof:true}
  const m=createMotor({shapes:[ground,roof]}); m.reset([0,10,0],0,0)
  let t=0
  const step=input=>m.step(t+=1/60,1/60,{x:0,y:0,...input},0,0)
  for(let i=0;i<30;i++)step({})
  for(let i=0;i<120;i++)step({run:true})
  assert(m.action.sling,'armed off the bare roof')
  const at=m.action.sling.at
  assert(at.every(Boolean),'both lines took the rim '+JSON.stringify(at.map(a=>a&&[a.x,a.y,a.z])))
  assert(at[0].distanceTo(at[1])<.3,'the one lip, the Y '+at[0].distanceTo(at[1]))
  for(const a of at){
    assert(Math.abs(a.y-10)<.3,'on the roof\'s own height '+a.y)
    assert(a.z<-28.5&&a.z>-31.5,'at the far rim '+a.z)
  }
  step({run:true,jump:true,jumpPressed:true,jumpDown:true})
  assert.equal(m.action.move,'launch')
})

test('open ground with no rim at all keeps the wind a plain jump',()=>{
  // The street runs rimless to its edges: no cone, no lip, no step — the
  // wind stays a crouch and the release a plain jump.
  const street={tag:'street',x:0,y:-1,z:0,w:300,h:2,d:300}
  const m=createMotor({shapes:[street]}); m.reset([0,0,0],0,0)
  let t=0
  const step=input=>m.step(t+=1/60,1/60,{x:0,y:0,...input},0,0)
  for(let i=0;i<30;i++)step({})
  for(let i=0;i<120;i++)step({run:true})
  assert.equal(m.action.sling,null,'no rim, no line')
  step({run:true,jump:true,jumpPressed:true,jumpDown:true})
  assert.notEqual(m.action.move,'launch')
})

test('the slingshot arms on any surface she stands on — the street included',()=>{
  // The old windup wound up on a building roof and nowhere else: from a
  // street, a deck or a walkway she would not even try. The same sign
  // eleven metres out, taken from plain ground.
  const street={tag:'street',x:0,y:-1,z:0,w:300,h:2,d:300}
  const sign={tag:'building',grip:true,x:0,y:2,z:-15,w:26,h:4,d:8}
  const m=createMotor({shapes:[street,sign]}); m.reset([0,0,0],0,0)
  let t=0
  const step=input=>m.step(t+=1/60,1/60,{x:0,y:0,...input},0,0)
  for(let i=0;i<30;i++)step({})
  for(let i=0;i<90;i++)step({run:true})
  assert(m.action.sling,'armed off a roof')
  assert(m.action.sling.at.every(Boolean),'two lines from the street')
  step({run:true,jump:true,jumpPressed:true,jumpDown:true})
  assert.equal(m.action.move,'launch')
})

test('one line is a haul to its anchor, not the full wind ahead',()=>{
  // A sign only the left arm can take: the pair is broken, so the yank
  // fires as a haul toward that one anchor at a fraction of the push —
  // never the full wind straight ahead on a single line. The roof runs
  // forty metres deep so its own rim lies past the edge hunt's reach:
  // the right arm finds nothing at all.
  const roof={tag:'building',x:0,y:5,z:0,w:60,h:10,d:80,roof:true}
  const sign={tag:'building',grip:true,x:-8,y:12,z:-15,w:10,h:4,d:8}
  const m=createMotor({shapes:[roof,sign]}); m.reset([0,10,0],0,0)
  let t=0
  const step=input=>m.step(t+=1/60,1/60,{x:0,y:0,...input},0,0)
  for(let i=0;i<30;i++)step({})
  for(let i=0;i<120;i++)step({run:true})
  assert(m.action.sling,'one line arms it')
  const at=m.action.sling.at
  assert(!!at[0] !== !!at[1],'exactly one line took '+JSON.stringify(at.map(a=>a&&[a.x,a.y,a.z])))
  step({run:true,jump:true,jumpPressed:true,jumpDown:true})
  assert.equal(m.action.move,'launch')
  const speed=Math.hypot(m.velocity.x,m.velocity.z)
  assert(speed<46,'the haul carries '+speed.toFixed(1)+', not the pair\'s 60')
})

test('nothing vertical ahead, the ground a step below takes both lines',()=>{
  // A deck's edge over a lower lot: no wall, no prop within the cones —
  // the arms drop their rays onto the ground itself ahead, a real step
  // down, and the slingshot exists where it always falsely failed.
  const deck={tag:'building',x:0,y:3.5,z:0,w:12,h:7,d:12}
  const lot={tag:'street',x:0,y:1,z:-16,w:40,h:2,d:16}
  const m=createMotor({shapes:[deck,lot]}); m.reset([0,7,-3.8],0,0)
  let t=0
  const step=input=>m.step(t+=1/60,1/60,{x:0,y:0,...input},0,0)
  for(let i=0;i<30;i++)step({})
  for(let i=0;i<120;i++)step({run:true})
  assert(m.action.sling,'armed over the drop')
  const at=m.action.sling.at
  assert(at.every(Boolean),'both lines took the lot '+JSON.stringify(at.map(a=>a&&[a.x,a.y,a.z])))
  for(const a of at) assert(a.y<4.5,'a real step below her feet '+a.y)
  step({run:true,jump:true,jumpPressed:true,jumpDown:true})
  assert.equal(m.action.move,'launch')
})

test('the deck\'s own rim takes both lines in a Y before the ground is asked',()=>{
  // The same deck over the same lot, but standing far enough from the lip
  // for the rim to be hers to take: the edge hunt answers first, both
  // lines meeting on the deck's own top at its end — the Y — and the
  // ground tier never gets the call.
  const deck={tag:'building',x:0,y:3.5,z:0,w:12,h:7,d:12}
  const lot={tag:'street',x:0,y:1,z:-16,w:40,h:2,d:16}
  const m=createMotor({shapes:[deck,lot]}); m.reset([0,7,-1],0,0)
  let t=0
  const step=input=>m.step(t+=1/60,1/60,{x:0,y:0,...input},0,0)
  for(let i=0;i<30;i++)step({})
  for(let i=0;i<120;i++)step({run:true})
  assert(m.action.sling,'armed at the rim')
  const at=m.action.sling.at
  assert(at.every(Boolean),'both lines took the lip '+JSON.stringify(at.map(a=>a&&[a.x,a.y,a.z])))
  assert(at[0].distanceTo(at[1])<.3,'the Y')
  for(const a of at){
    assert(Math.abs(a.y-7)<.3,'on the deck\'s own top '+a.y)
    assert(a.z<-5.2&&a.z>-6.8,'at the rim '+a.z)
  }
  step({run:true,jump:true,jumpPressed:true,jumpDown:true})
  assert.equal(m.action.move,'launch')
})

test('a wound-up slingshot holds two lines on the sign ahead, through the yank',()=>{
  const roof={tag:'building',x:0,y:5,z:0,w:60,h:10,d:60,roof:true}
  const sign={tag:'building',grip:true,x:0,y:12,z:-15,w:26,h:4,d:8}
  const m=createMotor({shapes:[ground,roof,sign]}); m.reset([0,10,0],0,0)
  let t=0
  const step=input=>m.step(t+=1/60,1/60,{x:0,y:0,...input},0,0)
  for(let i=0;i<30;i++)step({})
  assert.equal(m.action.sling,null)
  for(let i=0;i<90;i++)step({run:true})
  const [left,right]=m.action.sling.at
  assert(m.action.sling.pull>.8 && left.distanceTo(right)>8)
  // Each line ends on the sign's face: nothing is fabricated.
  for(const at of [left,right]){
    assert(Math.abs(at.z+11)<.2,'on the face '+at.z)
    assert(at.y>10&&at.y<14&&Math.abs(at.x)<13,JSON.stringify(at))
  }
  step({run:true,jump:true,jumpPressed:true,jumpDown:true})
  assert.equal(m.action.move,'launch')
  // The lines hold drawn through the yank, and let go once she is past them.
  let held=0
  for(let i=0;i<45;i++){
    step({run:true})
    if(m.action.sling)held++
  }
  assert(held>5,'held through the yank '+held)
  assert.equal(m.action.sling,null,'let go past the anchors')
})

test('walking to the lip hangs her there; she shimmies, and climbs on letting go',()=>{
  const tower={tag:'building',grip:true,x:0,y:7,z:-12,w:30,h:14,d:8}
  const m=createMotor({shapes:[ground,tower]}); m.reset([0,0,-2],Math.PI,0)
  let t=0
  const step=(n,input)=>{for(let i=0;i<n;i++)m.step(t+=1/60,1/60,{x:0,y:0,...input},0,0)}
  step(200,{y:1,run:true,walk:false})
  m.reset([0,0,-2],Math.PI,0)
  for(let i=0;i<400 && m.action.ledge==null;i++)step(1,{y:1,run:m.position.y<8,walk:m.position.y>8})
  assert.notEqual(m.action.ledge,null,'hanging')
  step(30,{walk:true})
  const x=m.position.x, y=m.position.y
  assert(Math.abs(14-1.98-y)<.1,'below the lip '+y)
  step(60,{walk:true,x:1})
  assert(Math.abs(m.position.x-x)>1 && Math.abs(m.position.y-y)<.1,'shimmied')
  for(let i=0;i<120 && m.action.mode!=='ground';i++)step(1,{y:1,run:true})
  assert(m.position.y>13.8,'over the top '+m.position.y)
})

test('a fast held swing with room goes all the way round; a slow one does not',()=>{
  const air={clear:()=>true}
  const run=speed=>{
    const p={x:0,y:40,z:0}, anchor={x:0,y:58,z:0}
    const pos=new Vector3(p.x,p.y,p.z), v=new Vector3(0,0,speed), action={}
    const ring=loop(air,pos,v,action)
    if(!ring.begin(anchor))return null
    let top=pos.y
    for(let i=0;i<600 && ring.step(1/60);i++)top=Math.max(top,pos.y)
    return {top,end:v.z}
  }
  assert.equal(run(20),null)
  const out=run(45)
  assert(out.top>58+10 && out.end>20,JSON.stringify(out))
})

test('the slingshot fires where the camera looks',()=>{
  const roof={tag:'building',x:0,y:5,z:0,w:200,h:10,d:200,roof:true}
  // A low sign eleven metres out on every side: the lines always have
  // something real ahead to take them, whatever way the camera looks.
  const sign=(x,z,w,d)=>({tag:'building',grip:true,x,y:12,z,w,h:4,d})
  const shapes=[ground,roof,sign(0,-15,26,8),sign(0,15,26,8),sign(-15,0,8,26),sign(15,0,8,26)]
  for(const yaw of [0,Math.PI/2,2.4]){
    const m=createMotor({shapes}); m.reset([0,10,0],0,0)
    let t=0
    const step=(n,input)=>{for(let i=0;i<n;i++)m.step(t+=1/60,1/60,{x:0,y:0,...input},yaw,0)}
    step(30,{}); step(100,{run:true}); step(1,{run:true,jump:true,jumpPressed:true,jumpDown:true}); step(30,{run:true})
    const off=(m.position.x*-Math.sin(yaw)+m.position.z*-Math.cos(yaw))/Math.hypot(m.position.x,m.position.z)
    assert(off>.97,`yaw ${yaw}: ${off.toFixed(2)}`)
  }
})

test('falling past a lip with walk held she takes it by the hands',()=>{
  const tower={tag:'building',grip:true,x:0,y:7,z:-12,w:30,h:14,d:8}
  const drop=walk=>{
    const m=createMotor({shapes:[ground,tower]}); m.reset([0,13.6,-7.2],Math.PI,0)
    let t=0, lowest=99
    for(let i=0;i<120;i++){ m.step(t+=1/60,1/60,{x:0,y:1,walk},0,0); lowest=Math.min(lowest,m.position.y) }
    return {hung:m.action.ledge!=null,lowest,y:m.position.y}
  }
  const held=drop(true)
  assert(held.hung && Math.abs(held.y-(14-1.98))<.15,JSON.stringify(held))
  assert(!drop(false).hung,'without walk she does not')
})

test('a loop with no room for the full circle reels in tighter',()=>{
  const anchor={x:0,y:58,z:0}
  const tight={clear:(x,y)=>y<58+12}   // a ceiling the widest circle would hit
  const v=new Vector3(0,0,45), ring=loop(tight,new Vector3(0,40,0),v,{})
  assert(ring.begin(anchor),'took a smaller circle')
})
