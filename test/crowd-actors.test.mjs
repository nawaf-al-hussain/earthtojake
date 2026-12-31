import test from 'node:test'
import assert from 'node:assert/strict'
import {Bone,Group,Matrix4,Quaternion,Scene,Vector2,Vector3,Vector4} from 'three'
import {actors,details,paces} from '../src/crowd/actors.js'
import {movement} from '../src/player/movement.js'
import {hairSpring} from '../src/player/hair.js'
import {poseHold} from '../src/player/cadence.js'
import {director} from '../src/player/phases.js'
import {ease} from '../src/player/ease.js'
import {looks} from '../src/game/look.js'
import {pattern} from './crowd-pattern.mjs'

const settle=()=>new Promise(go=>setTimeout(go,0))
// A half of the triangles, a quarter, then an eighth, as a worker would
// thin them.
const halve=async(index,position,{share})=>index.slice(0,Math.floor(index.length*(share>.2?.5:share>.05?.25:.125)/3)*3)
async function room({size=3,people=[0,1],fail=[],thin=halve,webs=null}={}){
  const scene=new Scene()
  const asked=[],dyed=[]
  const c=actors({scene,size,cast:async person=>{asked.push(person);return fail.includes(person)?null:pattern()},
    wait:settle,dye:set=>{dyed.push(set?.id);return {}},thin,webs})
  for(const p of people)c.want(p)
  for(let i=0;i<400&&people.some(p=>!c.ready(p));i++)await settle()
  return {scene,c,asked,dyed}
}
// What someone is doing, as the crowd hands it to a character.
const doing=(mode='ground',more={})=>({mode,age:1,velocity:new Vector3(),speed:0,hand:0,anchor:null,tension:0,catchAge:Infinity,
  catchSpeed:0,impact:0,touchdown:Infinity,clearance:0,dive:false,windup:false,wetTouch:false,move:null,moveAge:0,hoist:null,
  holdDist:0,runWall:null,wall:null,releaseQuality:0,releaseRise:0,sample:null,grade:null,support:null,beam:null,water:null,...more})
let ids=0
const other=(person=0,outfit=0,action=doing())=>({id:++ids,person,outfit,x:0,y:0,z:0,yaw:0,pace:0,action,actor:null})
const posed=a=>a.bones.map(b=>b.quaternion.toArray().concat(b.position.toArray())).flat()
const differ=(a,b)=>a.reduce((most,v,i)=>Math.max(most,Math.abs(v-b[i])),0)

test('each person heard gets a fixed pool of characters before any is drawn', async () => {
  const scene=new Scene()
  const c=actors({scene,size:3,cast:async()=>pattern(),wait:settle,dye:()=>({}),thin:halve})
  const s=other(1)
  // Not ready yet: nothing is built for someone who comes near now.
  assert.equal(c.place(s,0,1/60),null)
  for(let i=0;i<400&&!c.ready(1);i++)await settle()
  assert.ok(c.ready(1))
  assert.equal(c.stats.built,3)
  assert.equal(c.stats.people,1)
  // Out of the scene until taken.
  assert.equal(scene.children.length,0)
})

test('characters are reused as others come and go, never built during play', async () => {
  const {scene,c}=await room({size:3,people:[0,1]})
  const built=c.stats.built
  const seen=new Set()
  for(let frame=0;frame<120;frame++){
    const near=[other(frame%2,frame%6),other(1-frame%2,(frame+3)%6),other(0,frame%5)]
    for(const s of near){const a=c.place(s,frame/60,1/60);assert.ok(a);seen.add(a)}
    assert.equal(scene.children.length,3)
    for(const s of near)c.free(s)
    assert.equal(scene.children.length,0)
  }
  assert.equal(c.stats.built,built)
  assert.equal(c.stats.late,0)
  assert.ok(seen.size<=built)
  assert.equal(c.count,0)
})

test('a character changes outfit with buffers made before play', async () => {
  const {c}=await room({size:2,people:[2]})
  const s=other(2,0)
  const a=c.place(s,0,1/60)
  const geometry=a.mesh.geometry,first=geometry.getAttribute('pigment')
  s.outfit=4
  assert.equal(c.place(s,1/60,1/60),a)
  assert.equal(a.mesh.geometry,geometry)
  assert.notEqual(geometry.getAttribute('pigment'),first)
  assert.equal(a.P.pigments.size,looks.outfit.length)
  // Everything else of the mesh is the person's own.
  assert.equal(geometry.getAttribute('position'),a.P.mesh.geometry.getAttribute('position'))
  // Its bounds are set, so the renderer does not skin it on the CPU to
  // find them.
  assert.ok(a.mesh.boundingSphere)
})

test('the denim of each colour is made once for everyone', async () => {
  const {dyed}=await room({size:1,people:[0,1,2,3]})
  assert.equal(new Set(dyed).size,dyed.length)
})

test('someone whose person cannot come is drawn as Rook', async () => {
  const {c,asked}=await room({size:2,people:[3],fail:[3]})
  for(let i=0;i<400&&!c.ready(3);i++)await settle()
  assert.ok(c.ready(3))
  assert.deepEqual(asked,[3,0])
  assert.ok(c.place(other(3),0,1/60))
})

test('a character is moved by the game\'s own animation, from what it is doing', async () => {
  const {c}=await room({size:2,people:[0]})
  const runner=other(0,0,doing('ground')),stander=other(0,0,doing('ground'))
  runner.pace=7;runner.action.velocity.set(0,0,7);runner.action.speed=7
  let a,b,start
  for(let f=0;f<90;f++){
    runner.z=f*7/60
    a=c.place(runner,f/60,1/60)
    b=c.place(stander,f/60,1/60)
    if(f===30)start=posed(a)
  }
  // Running moves the bones from frame to frame, and apart from standing.
  assert.ok(differ(posed(a),start)>.05)
  assert.ok(differ(posed(a),posed(b))>.05)
  for(const v of posed(a))assert.ok(Number.isFinite(v))
  // It stands where its slot says.
  assert.ok(Math.abs(a.group.position.z-runner.z)<1e-9)
  // The face and the cloth are its own, as is its time.
  assert.notEqual(a.uniforms.time,b.uniforms.time)
  assert.notEqual(a.uniforms.look.value,b.uniforms.look.value)
  assert.notEqual(a.uniforms.time.value,b.uniforms.time.value)
})

test('every way of moving poses a character, with nothing left undefined', async () => {
  const {c}=await room({size:1,people:[0]})
  const anchor=new Vector3(3,22,14)
  const ways=[
    doing('swing',{hand:1,anchor,tension:.6,velocity:new Vector3(0,-6,24),speed:25,clearance:30}),
    doing('swing',{hand:-1,anchor,tension:.2,hoist:.3,velocity:new Vector3(0,9,2),speed:9}),
    doing('air',{velocity:new Vector3(0,-30,12),speed:32,touchdown:.2,clearance:6,releaseQuality:.9,releaseRise:8}),
    doing('air',{dive:true,velocity:new Vector3(0,-60,5),speed:60,touchdown:1.5,clearance:90}),
    doing('air',{move:'wallrun',runWall:new Vector3(1,0,0),velocity:new Vector3(0,1,9),speed:9}),
    doing('jump',{age:.1,velocity:new Vector3(0,7,4),speed:8}),
    doing('land',{age:.05,impact:30,velocity:new Vector3(0,0,8)}),
    doing('land',{age:.05,impact:12,velocity:new Vector3(0,0,2)}),
    doing('wall',{wall:new Vector3(0,0,-1),velocity:new Vector3(0,3,0)}),
    doing('vault',{wall:new Vector3(0,0,-1),velocity:new Vector3(0,2,2)}),
    doing('swim',{impact:9,velocity:new Vector3(0,0,2)}),
    doing('ground',{windup:true}),
    doing('ground',{move:'skid',velocity:new Vector3(0,0,9)})
  ]
  let t=0
  for(const action of ways){
    const s=other(0,0,action)
    s.pace=Math.hypot(action.velocity.x,action.velocity.z)
    let a
    for(let f=0;f<24;f++){action.age+=1/60;a=c.place(s,t+=1/60,1/60)}
    for(const v of posed(a))assert.ok(Number.isFinite(v),action.mode+' '+(action.move??''))
    for(const w of a.wrists)assert.ok(Number.isFinite(w.x+w.y+w.z))
    c.free(s)
  }
})

test('a character farther off is drawn with fewer of its triangles', async () => {
  const {c}=await room({size:1,people:[0]})
  const s=other(0)
  const whole=c.place(s,0,1/60,details[0].tall+50).mesh.geometry.drawRange.count
  const mid=c.place(s,1/60,1/60,details[1].tall+20).mesh.geometry.drawRange.count
  const small=c.place(s,2/60,1/60,details[2].tall+20).mesh.geometry.drawRange.count
  const far={...c.place(s,2/60,1/60,20).mesh.geometry.drawRange}
  assert.ok(whole>mid&&mid>small&&small>far.count&&far.count>0)
  assert.deepEqual(c.stats.triangles[0],[whole/3,mid/3,small/3,far.count/3])
  // All from one index, so nothing is made when the distance changes.
  const index=s.actor.mesh.geometry.index
  assert.ok(far.start+far.count<=index.count)
  assert.equal(c.place(s,3/60,1/60,1000).mesh.geometry.index,index)
  // A level is not left the moment it is entered.
  c.place(s,4/60,1/60,details[0].tall-5)
  assert.equal(s.actor.level,0)
  c.place(s,5/60,1/60,details[0].tall*.8)
  assert.equal(s.actor.level,1)
})

test('without a way to thin them, characters are drawn whole', async () => {
  for(const thin of [null,async()=>{throw new Error('no')},async()=>null]){
    const {c}=await room({size:1,people:[0],thin})
    const s=other(0)
    const whole=c.place(s,0,1/60,1000).mesh.geometry.drawRange.count
    assert.equal(c.place(s,1/60,1/60,10).mesh.geometry.drawRange.count,whole)
  }
})

test('a character holding a line draws it from its own hands', async () => {
  const steps=[],resets=[]
  const webs={fine:[1,.4,.25,.2],make:()=>({step:(...a)=>steps.push(a),reset:()=>resets.push(1)})}
  const {c}=await room({size:1,people:[0],webs})
  const anchor=new Vector3(2,30,10)
  const s=other(0,0,doing('swing',{hand:1,anchor,tension:.5,velocity:new Vector3(0,0,20)}))
  s.x=5
  const tint=[1,0,0]
  c.place(s,0,1/60,1000,tint)
  const a=c.place(s,1/60,1/60,50,tint)
  assert.equal(resets.length,1)
  assert.equal(steps.length,2)
  // Nothing is drawn of the frame a character first stands in.
  assert.equal(steps[0][1],0)
  const [,dt,body,at,action,yaw,colour,glow,fine]=steps[1]
  assert.equal(dt,1/60)
  // From where its wrists and feet are now.
  assert.equal(body.wrists,a.wrists)
  assert.equal(body.feet.length,2)
  assert.equal(at,a.group.position)
  assert.equal(action,s.action)
  assert.equal(yaw,s.yaw)
  assert.equal(colour,tint)
  assert.ok(glow>=0)
  // In full only where the whole character is drawn.
  assert.equal(steps[0][8],1)
  assert.equal(fine,.2)
  assert.ok(Math.abs(a.wrists[0].x-5)<2)
})

// The player's own frame (player/index.js) on bones of its own, to compare.
function own(){
  const p=pattern()
  const root=new Group(),frame=new Group()
  p.hang.decompose(frame.position,frame.quaternion,frame.scale)
  root.add(frame)
  const bones=p.bones.map(b=>{const n=new Bone();n.name=b.name;return n})
  bones.forEach((b,i)=>{const at=p.bones.indexOf(p.bones[i].parent);(at<0?frame:bones[at]).add(b)})
  const u=v=>({value:v})
  const uniforms={time:u(0),look:u(new Vector4()),motion:u(new Vector4()),recognition:u(new Vector3()),curlLag:u(new Vector3()),
    damp:u(new Vector2(-1e4,0))}
  const feet=[new Vector3(),new Vector3()],eyes=new Vector3(),table={bones,bind:p.bind}
  const animate=movement({table,root,uniforms,feet,eyes})
  const follow=hairSpring(table,root),hold=poseHold(bones),direct=director(),smooth=ease(root,bones)
  return {root,bones,feet,frame(s,t,dt,reset){
    root.position.set(s.x,s.y,s.z);root.rotation.y=s.yaw
    const action=direct(s.action,dt,reset)
    hold.restore()
    smooth.restore()
    animate(t,dt,s.pace,reset,action)
    follow(dt,reset,uniforms.curlLag.value)
    smooth.apply(dt,reset,action.mode==='vault',action.mode+' '+action.move)
    hold.apply(t,dt,reset,action,feet.stunt,!!feet.turn);root.updateMatrixWorld(true)
    feet.stroke=0
  }}
}

test('up close a character is posed on every frame, exactly as the game poses the player', async () => {
  const {c}=await room({size:1,people:[0]})
  const anchor=new Vector3(3,22,14)
  const acts=[
    doing('ground',{velocity:new Vector3(0,0,6),speed:6}),
    doing('jump',{age:0,velocity:new Vector3(0,7,6),speed:9}),
    doing('swing',{age:0,hand:1,anchor,tension:.6,velocity:new Vector3(0,-6,24),speed:25,clearance:30}),
    doing('air',{age:0,velocity:new Vector3(0,-12,18),speed:22,clearance:40,touchdown:2}),
    doing('land',{age:0,impact:14,velocity:new Vector3(0,0,8)})
  ]
  const s=other(0),mine=own()
  let t=0,a
  for(const action of acts){
    s.action=action;s.pace=action.mode==='ground'?6:0
    for(let f=0;f<40;f++){
      const reset=t===0
      t+=1/60;action.age+=1/60
      s.z+=action.velocity.z/60;s.y=Math.max(0,s.y+action.velocity.y/60);s.yaw=.3*Math.sin(t)
      a=c.place(s,t,1/60,details[0].tall+100)
      mine.frame(s,t,1/60,reset)
      assert.ok(differ(posed(a),posed({bones:mine.bones}))<1e-9,action.mode+' at frame '+f)
    }
    // And stands in the world as the player would.
    const far=a.bones.reduce((most,b,i)=>Math.max(most,differ(b.matrixWorld.elements,mine.bones[i].matrixWorld.elements)),0)
    assert.ok(far<1e-9)
  }
  assert.equal(c.stats.posed,c.stats.placed)
})

test('a character farther off is posed less often, and still moves on every frame', async () => {
  const {c}=await room({size:1,people:[0]})
  const s=other(0,0,doing('ground',{velocity:new Vector3(0,0,6),speed:6}))
  s.pace=6
  const tall=paces[1].tall+10,at=new Vector3(),was=new Vector3(),shift=new Matrix4()
  let t=0,a,held=0
  for(let f=0;f<120;f++){
    t+=1/60;s.z=6*t;s.yaw=.2*Math.sin(t)
    const before=c.stats.posed
    a=c.place(s,t,1/60,tall)
    // Drawn where its slot says, whether or not it was posed.
    assert.ok(at.setFromMatrixPosition(a.mesh.matrixWorld).distanceTo(new Vector3(s.x,s.y,s.z))<1e-9)
    // Its skin is carried from where it was posed to where it is now.
    shift.multiplyMatrices(a.mesh.matrixWorld,a.mesh.bindMatrixInverse)
    if(c.stats.posed>before){
      assert.ok(differ(shift.elements,new Matrix4().elements)<1e-9)
      assert.equal(a.joints.posed,true)
      // The renderer takes the bones once.
      a.joints.update()
      assert.equal(a.joints.posed,false)
      was.copy(a.wrists[0])
    }else{
      held++
      const sent=Array.from(a.joints.boneMatrices)
      a.joints.update()
      assert.deepEqual(Array.from(a.joints.boneMatrices),sent)
      // And its wrists with it, for its line.
      const moved=was.clone().applyMatrix4(shift)
      assert.ok(moved.distanceTo(a.wrists[0])<1e-6)
    }
  }
  // About thirty poses a second here.
  const share=c.stats.posed/c.stats.placed
  assert.ok(share>.45&&share<.55,String(share))
  assert.ok(held>50)
  // Smaller still, fewer.
  const start=c.stats.posed
  for(let f=0;f<120;f++){t+=1/60;s.z=6*t;c.place(s,t,1/60,paces[2].tall+10)}
  assert.ok((c.stats.posed-start)/120<.4)
  // Whatever its size, a change of what it does shows on its own frame.
  for(const [mode,more] of [['jump',{}],['air',{}],['swing',{hand:1,anchor:new Vector3(0,40,s.z+20)}],['air',{hand:0,anchor:null}],['land',{}]]){
    c.place(s,t+=1/60,1/60,20)
    Object.assign(s.action,more,{mode,age:0})
    const before=c.stats.posed
    c.place(s,t+=1/60,1/60,20)
    assert.equal(c.stats.posed,before+1,mode)
  }
})

test('a character held between two poses keeps its own clock in its shader', async () => {
  const {c}=await room({size:1,people:[0]})
  const s=other(0,0,doing('air',{velocity:new Vector3(0,-3,10),speed:10,clearance:50,touchdown:5}))
  // Its own clock reaches the shader on every frame.
  let t=0,a
  for(let f=0;f<30;f++){
    a=c.place(s,t+=1/60,1/60,paces[2].tall+5)
    assert.ok(Math.abs(a.uniforms.time.value-t)<1e-9)
  }
  assert.ok(Math.abs(a.owed)<.06)
})
