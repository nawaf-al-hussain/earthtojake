// The glide family, end to end in the headless solvers: the wing deploys
// from the motor's own gliding flag, spreads the arms wide enough for the
// web to read, banks into a steer, sags as the fuel runs out, reaches for
// the ground as the touchdown comes on, folds when the flag drops — and
// every bone stays finite through all of it. The membranes (wings.js) are
// built on a stand-in table over the standard rig and driven by the same
// weight the game publishes on feet.wing.
import test from 'node:test'
import assert from 'node:assert/strict'
import {Bone,BufferGeometry,Float32BufferAttribute,Group,Matrix4,Quaternion,ShaderMaterial,
  Skeleton,SkinnedMesh,Uint16BufferAttribute,Uint32BufferAttribute,Vector2,Vector3,Vector4} from 'three'
import {movement} from '../src/player/movement.js'
import {hairSpring} from '../src/player/hair.js'
import {poseHold} from '../src/player/cadence.js'
import {director,moveOf} from '../src/player/phases.js'
import {webWings} from '../src/player/wings.js'
import {tree} from '../src/crowd/rig-layout.js'
import {V} from '../src/player/atelier.js'

const names=Object.keys(tree)

// The player's own frame (player/index.js) on bones of its own: the same
// harness the crowd tests use to mirror the game's figure.
function own(){
  const root=new Group(),frame=new Group()
  root.add(frame)
  const bones=names.map(name=>{const b=new Bone();b.name=name;return b})
  bones.forEach(b=>{
    const [parent,x,y,z]=tree[b.name]
    ;(parent?bones[names.indexOf(parent)]:frame).add(b)
    b.position.set(x,y,z)
  })
  root.updateMatrixWorld(true)
  const u=v=>({value:v})
  const uniforms={time:u(0),look:u(new Vector4()),motion:u(new Vector4()),recognition:u(new Vector3()),
    curlLag:u(new Vector3()),damp:u(new Vector2(-1e4,0))}
  const feet=[new Vector3(),new Vector3()],eyes=new Vector3(),table={bones,bind:bones.map(b=>b.matrixWorld.clone())}
  const animate=movement({table,root,uniforms,feet,eyes})
  const follow=hairSpring(table,root),hold=poseHold(bones),direct=director()
  return {root,bones,feet,frame(s,t,dt,reset){
    root.position.set(s.x,s.y,s.z);root.rotation.y=s.yaw
    const action=direct(s.action,dt,reset)
    hold.restore()
    animate(t,dt,s.pace,reset,action)
    follow(dt,reset,uniforms.curlLag.value)
    if(hold.apply(t,dt,reset,action,feet.stunt))root.updateMatrixWorld(true)
    feet.stroke=0
  }}
}

const world=(bones,name)=>{
  const b=bones.find(x=>x.name===name)
  return new Vector3().setFromMatrixPosition(b.matrixWorld)
}
// How far the hand reaches from its own shoulder: a taut winged arm is
// nearly straight, the free-fall's reaching and exchange arms are bent.
const reach=(bones,side)=>{
  const k=side>0?'_l':'_r'
  return world(bones,'hand'+k).distanceTo(world(bones,'shoulder'+k))
}
const finite= bones=>bones.every(b=>b.quaternion.toArray().concat(b.position.toArray())
  .every(Number.isFinite))

const air=(extra={})=>({mode:'air',age:0,dive:false,touchdown:Infinity,clearance:150,
  velocity:new Vector3(0,-9,14),speed:0,hand:0,anchor:null,tension:0,catchAge:Infinity,catchSpeed:0,
  impact:0,windup:false,wetTouch:false,move:null,moveAge:0,hoist:null,holdDist:0,runWall:null,wall:null,
  releaseQuality:0,releaseRise:0,sample:null,grade:null,support:null,beam:null,water:null,...extra})

function settle(s,mine,frames,{steer=0}={}){
  let t=0
  for(let f=0;f<frames;f++){
    t+=1/60;s.action.age+=1/60
    s.yaw=steer?.35*Math.sin(t*2.2):s.yaw
    s.x+=s.action.velocity.x/60;s.z+=s.action.velocity.z/60
    mine.frame(s,t,1/60,f===0)
  }
  return t
}

test('the wing deploys from the gliding flag and spreads the arms wide',()=>{
  const mine=own(),s={x:0,y:40,z:0,yaw:0,pace:0,action:air()}
  settle(s,mine,50)
  assert.ok(finite(mine.bones),'plain air stays finite')
  const plainL=world(mine.bones,'hand_l'),plainR=world(mine.bones,'hand_r')
  const shoulderL=world(mine.bones,'shoulder_l'),shoulderR=world(mine.bones,'shoulder_r')
  // How far each hand rides above or below its own shoulder, and how far
  // apart the two arms' heights sit: the free-fall exchange shape reaches
  // with one arm and trails the other, the wing holds both near level.
  const plainAsym=Math.abs((plainL.y-shoulderL.y)-(plainR.y-shoulderR.y))
  const plainReach=reach(mine.bones,1)
  // A new action with the flag on: the director keys the glide move.
  s.action=air({gliding:true,glide:1})
  settle(s,mine,50)
  assert.ok(finite(mine.bones),'glide stays finite')
  const glideL=world(mine.bones,'hand_l'),glideR=world(mine.bones,'hand_r')
  const glideAsym=Math.abs((glideL.y-shoulderL.y)-(glideR.y-shoulderR.y))
  const glideReach=reach(mine.bones,1)
  // The web wants both arms level under it: taut and symmetric, where the
  // free-fall shape reaches and trails.
  assert.ok(glideAsym<Math.max(.06,plainAsym*.5),'the wing holds both arms level',
    `plain asym ${plainAsym.toFixed(3)} glide asym ${glideAsym.toFixed(3)}`)
  // The absolute ride height differs between this identity-bind stand-in
  // (whose droop compensation is the rig's own 45) and the Carla scan the
  // capture probe measures; the structure is what guards here: symmetric,
  // taut, and near the shoulder line on both rigs.
  assert.ok(Math.abs(glideL.y-shoulderL.y)<.5,
    `the arm rides near the shoulder line: dy ${(glideL.y-shoulderL.y).toFixed(3)}`)
  assert.ok(glideReach>=plainReach-.01,
    `the arm stays taut: plain ${plainReach.toFixed(3)} glide ${glideReach.toFixed(3)}`)
  // The deploy weight rode the same easing the meshes read.
  assert.ok(mine.feet.wing>.85,'feet.wing carries the eased deploy weight',
    `wing=${mine.feet.wing?.toFixed(3)}`)
})

test('the wing folds again when the flag drops',()=>{
  const mine=own(),s={x:0,y:40,z:0,yaw:0,pace:0,action:air({gliding:true,glide:1})}
  settle(s,mine,50)
  assert.ok(mine.feet.wing>.85,'wing out while gliding')
  s.action=air()
  settle(s,mine,50)
  assert.ok(mine.feet.wing<.15,'wing folded after the flag drops',
    `wing=${mine.feet.wing?.toFixed(3)}`)
  assert.ok(finite(mine.bones),'fold stays finite')
})

test('the glide banks into a steer',()=>{
  const mine=own(),s={x:0,y:40,z:0,yaw:0,pace:0,action:air({gliding:true,glide:1})}
  settle(s,mine,40)
  const levelL=world(mine.bones,'hand_l'),levelR=world(mine.bones,'hand_r')
  const level=Math.abs(levelL.y-levelR.y)
  settle(s,mine,40,{steer:1})
  const bankL=world(mine.bones,'hand_l'),bankR=world(mine.bones,'hand_r')
  const banked=Math.abs(bankL.y-bankR.y)
  assert.ok(banked>level+.02,'a steer rolls the wing',
    `level ${level.toFixed(3)} banked ${banked.toFixed(3)}`)
})

test('out of fuel the arms sag',()=>{
  const mine=own(),s={x:0,y:40,z:0,yaw:0,pace:0,action:air({gliding:true,glide:1})}
  settle(s,mine,50)
  const full=world(mine.bones,'hand_l')
  s.action=air({gliding:true,glide:.12})
  settle(s,mine,50)
  const spent=world(mine.bones,'hand_l')
  assert.ok(spent.y<full.y-.01,'a spent tank droops the wing',
    `full ${full.y.toFixed(3)} spent ${spent.y.toFixed(3)}`)
})

test('the brace reaches for the ground as the touchdown comes on',()=>{
  const mine=own(),s={x:0,y:40,z:0,yaw:0,pace:0,action:air({gliding:true,glide:1})}
  settle(s,mine,50)
  const calm=world(mine.bones,'hand_r')
  s.action=air({gliding:true,glide:1,touchdown:.25,clearance:2})
  settle(s,mine,30)
  const braced=world(mine.bones,'hand_r')
  assert.ok(braced.z>calm.z+.03,'the arms sweep ahead for the landing',
    `calm ${calm.z.toFixed(3)} braced ${braced.z.toFixed(3)}`)
  assert.ok(finite(mine.bones),'brace stays finite')
})

test('the director names the glide only where the wing can be out',()=>{
  // The motor never names the move — the director derives it from the flag.
  assert.equal(moveOf(air({gliding:true})),null,'moveOf stays with the motor\'s moves')
  const direct=director()
  assert.equal(direct(air({gliding:true}),1/60,false).move,'glide')
  assert.equal(direct(air(),1/60,false).move,null)
  // On a line the swing owns the body, whatever the flag says.
  const held=direct(air({gliding:true,anchor:{x:0,y:40,z:0},mode:'swing',hand:1}),1/60,false)
  assert.equal(held.move,null)
  // On the ground the dance owns the glide key.
  assert.equal(direct(air({gliding:true,mode:'ground'}),1/60,false).move,null)
})

// A stand-in cutting table over the standard rig, with the real vertex
// contract (bind-space millimetres in, metres out, four weights a vertex).
function standInTable(bones){
  const index=Object.fromEntries(bones.map((b,i)=>[b.name,i]))
  const pos=[],idx=[],ir=[],wt=[],pig=[],brush=[],uv=[]
  const table={
    index,
    joint(name){
      const b=bones.find(x=>x.name===name)
      return V(b.position.x*1000,b.position.y*1000,b.position.z*1000)
    },
    panel(cols,rows,sample){
      let last=[]
      for(let j=0;j<=rows;j++){
        const row=[]
        for(let i=0;i<=cols;i++){
          row[i]=sample(i/cols,j/rows,i,j)
          if(!i||!j)continue
          const a=last[i-1],b2=last[i],c=row[i],d=row[i-1]
          idx.push(a,b2,d, b2,c,d)
        }
        last=row
      }
    },
    put(p,bindTo,colour,group,st=[0,0]){
      const id=pos.length/3
      pos.push(p.x/1000,p.y/1000,p.z/1000)
      const pairs=Array.isArray(bindTo)?bindTo:[bindTo,1]
      for(let q=0;q<8;q+=2){ir.push(index[pairs[q]]??0);wt.push(pairs[q+1]??0)}
      pig.push((colour>>16)/255,(colour>>8&255)/255,(colour&255)/255,group)
      uv.push(...st)
      brush.push(0,0,0,0)
      return id
    },
    sew(){
      const geometry=new BufferGeometry()
      geometry.setAttribute('position',new Float32BufferAttribute(pos,3))
      geometry.setAttribute('pigment',new Float32BufferAttribute(pig,4))
      geometry.setAttribute('brush',new Float32BufferAttribute(brush,4))
      geometry.setAttribute('uv',new Float32BufferAttribute(uv,2))
      geometry.setAttribute('skinWeight',new Float32BufferAttribute(wt,4))
      geometry.setAttribute('skinIndex',new Uint16BufferAttribute(ir,4))
      geometry.setIndex(new Uint32BufferAttribute(idx,1))
      geometry.computeVertexNormals()
      return {geometry,parts:new Uint8Array(pos.length/3)}
    }
  }
  return table
}

function wingFixture(){
  const root=new Group(),frame=new Group()
  root.add(frame)
  const bones=names.map(name=>{const b=new Bone();b.name=name;return b})
  bones.forEach(b=>{
    const [parent,x,y,z]=tree[b.name]
    ;(parent?bones[names.indexOf(parent)]:frame).add(b)
    b.position.set(x,y,z)
  })
  root.updateMatrixWorld(true)
  const geometry=new BufferGeometry()
  geometry.setAttribute('position',new Float32BufferAttribute(new Float32Array(12*3),3))
  const material=new ShaderMaterial({uniforms:{},vertexShader:'void main(){}',fragmentShader:'void main(){}'})
  const actor=new SkinnedMesh(geometry,material)
  root.add(actor)
  actor.bind(new Skeleton(bones),new Matrix4())
  return {root,actor,bones,open:()=>standInTable(bones)}
}

test('the membranes fold away, deploy on the weight, and sag out of fuel',()=>{
  const {actor,open,bones}=wingFixture()
  const wings=webWings(open,actor)
  assert.equal(wings.meshes.length,2,'one membrane a side')
  for(const {mesh} of wings.meshes){
    assert.equal(mesh.visible,false,'folded by default')
    const g=mesh.geometry
    assert.equal(g.getAttribute('position').count,(7+1)*(5+1),'the grid cut')
    assert.ok(g.getIndex().count>0,'triangles sewn')
    const w=g.getAttribute('skinWeight'),s=g.getAttribute('skinIndex')
    let bad=0
    for(let i=0;i<w.count;i++){
      const sum=w.array[i*4]+w.array[i*4+1]+w.array[i*4+2]+w.array[i*4+3]
      if(Math.abs(sum-1)>1e-4)bad++
      for(let k=0;k<4;k++)if(!bones[s.array[i*4+k]])bad++
    }
    assert.equal(bad,0,'weights sum to one and name real bones')
  }
  const [{mesh:left},{mesh:right}]=wings.meshes
  wings.update(0,1/60,false,null,0)
  assert.equal(left.visible,false,'folded at weight 0')
  wings.update(0,1/60,false,{glide:1},.5)
  assert.equal(left.visible,true,'shown while deploying')
  assert.ok(Math.abs(left.scale.x-.5)<.01,'span tracks the weight')
  wings.update(0,1/60,false,{glide:1},1)
  assert.equal(left.scale.x,1,'full span')
  assert.ok(Math.abs(left.rotation.z)<1e-9,'no sag on a full tank')
  wings.update(0,1/60,false,{glide:.15},1)
  // The sag rotates each tip down around its own side of the axis.
  assert.ok(left.rotation.z!==0&&right.rotation.z!==0,'a spent tank sags')
  assert.ok(Math.sign(left.rotation.z)!==Math.sign(right.rotation.z),'the sags mirror')
  wings.update(0,1/60,false,{glide:1},0)
  assert.equal(left.visible,false,'folded again')
})
