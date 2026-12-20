// The preview's page logic: the pack, the game's own animator and state
// machine (src/player/spider/), and the probes — a clip selector, state
// buttons that feed the machine the way the motor and the wire do, a full
// transition chain, and a root-drift guard.
import * as T from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {MeshoptDecoder} from 'meshoptimizer/meshopt_decoder.mjs'
import {spiderAnimator} from '/src/player/spider/animator.js'
import {spiderHands} from '/src/player/spider/hands.js'
import {swingBridge} from '/src/player/spider/bridge.js'
import {names,tree} from '/src/crowd/rig-layout.js'
import {states} from '/src/player/spider/clips.js'
import {spiderSkin,figureFragmentOf} from '/src/player/spider/index.js'

const stage=document.getElementById('stage')
const probe=document.getElementById('probe')
const drift=document.getElementById('drift')

// The pack rides the person-pack container: u32 json length, JSON, block.
async function loadPack(url){
  const file=await (await fetch(url)).arrayBuffer()
  const size=new DataView(file).getUint32(0,true)
  const {descriptor}=JSON.parse(new TextDecoder().decode(new Uint8Array(file,4,size)))
  const block=file.slice(4+size)
  const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
  loader.register(parser=>({name:'scene-buffer',
    beforeRoot(){parser.cache.add('buffer:0',Promise.resolve(block))}}))
  return loader.parseAsync(descriptor,'')
}

// The scene pack: the index JSON (paintings' names and the descriptor),
// the three paintings, then the embedded buffer, as src/load.js reads it.
async function loadScenePack(url){
  const file=await (await fetch(url)).arrayBuffer()
  const size=new DataView(file).getUint32(0,true)
  const index=JSON.parse(new TextDecoder().decode(new Uint8Array(file,4,size)))
  let at=4+size
  for(const [,length] of index.paintings)at+=length
  const block=file.slice(at)
  const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
  loader.register(parser=>({name:'scene-buffer',
    beforeRoot(){parser.cache.add('buffer:0',Promise.resolve(block))}}))
  return loader.parseAsync(index.descriptor,'')
}

// Synthetic actions, shaped as the motor's and the trace's views are.
const act=(mode,move=null,vy=0,speed=0,extra={})=>({mode,move,
  velocity:new T.Vector3(0,vy,0),windup:false,dive:false,impact:0,paused:false,...extra})

// The states the panel offers: the machine reads exactly what the game feeds
// it, with the pace the gait anchors would give it.
const scenarios={
  idle:{action:()=>act('ground'),speed:0},
  walk:{action:()=>act('ground'),speed:2.2},
  run:{action:()=>act('ground'),speed:8},
  stop:{action:()=>act('ground','skid'),speed:8.5},
  crouch:{action:()=>act('ground',null,0,0,{windup:true}),speed:0},
  jump:{action:()=>act('jump',null,7),speed:8},
  crest:{action:()=>act('air',null,3),speed:0},
  fall:{action:()=>act('air',null,-6),speed:0},
  dive:{action:()=>act('air',null,-9,0,{dive:true}),speed:0},
  landSmall:{action:()=>act('land',null,0,0,{impact:4}),speed:0},
  landBig:{action:()=>act('land',null,0,0,{impact:12}),speed:0},
  vault:{action:()=>act('vault'),speed:2},
  swing:{action:()=>act('swing',null,0,5,{hand:1}),speed:5},
  swingOut:{action:()=>act('air',null,-5,6),speed:6},
  wall:{action:()=>act('wall'),speed:0},
  wallRun:{action:()=>act('air','wallrun',0,9),speed:9},
  wallDown:{action:()=>act('ground'),speed:0},
  zip:{action:()=>act('air','zip',4,10),speed:10},
}
// The chain the task asks to watch: every transition that matters, in order.
const chain=['idle','walk','run','stop','idle','walk','run','jump','crest','fall',
  'landBig','run','crouch','idle','swing','swingOut','fall','landSmall','idle',
  'vault','wall','wallRun','wallDown','zip','fall','dive','landSmall','idle']

const sun=new T.Vector3(.26,.225,-.94).normalize()
const renderer=new T.WebGLRenderer({antialias:true})
renderer.setSize(innerWidth,innerHeight)
renderer.setPixelRatio(Math.min(devicePixelRatio,2))
stage.appendChild(renderer.domElement)
const scene=new T.Scene()
scene.background=new T.Color(.16,.19,.26)
const camera=new T.PerspectiveCamera(42,innerWidth/innerHeight,.1,60)
// ?cam=z|x|-x|-z puts the eye on one axis, to check which way the model
// faces (the game's characters face +Z).
const camAx=new URLSearchParams(location.search).get('cam')??'z'
const camAt={z:[0,1.5,4.6],x:[4.6,1.5,0],'-x':[-4.6,1.5,0],'-z':[0,1.5,-4.6]}[camAx]??[3.4,1.5,4.6]
camera.position.set(...camAt)
camera.lookAt(0,1,0)
// ?bare=1 hides the panel, for clean shots.
if(new URLSearchParams(location.search).has('bare'))
  document.getElementById('panel').style.display='none'
// A floor to read the feet and the drift against.
const floor=new T.Mesh(new T.CircleGeometry(3,48),
  new T.MeshBasicMaterial({color:new T.Color(.18,.21,.28)}))
floor.rotation.x=-Math.PI/2
scene.add(floor)
const grid=new T.GridHelper(6,30,.33,.22)
scene.add(grid)

let asset,mixer,actions,animator,current=null,manual=null
let handLayer=null,bridge=null,bridgeWeight=0,hipPrev=null
let rate=1,paused=false
let driftMax=0,driftHome=null,driftState=null
const clock=new T.Clock()
const statesBox=document.getElementById('states')
for(const [name] of Object.entries(scenarios)){
  const b=document.createElement('button')
  b.textContent=name
  b.dataset.state=name
  b.onclick=()=>{
    manual=null
    document.querySelectorAll('#states button').forEach(x=>x.classList.toggle('on',x===b))
    feed(name)
  }
  statesBox.appendChild(b)
}
const clipPick=document.getElementById('clip')
let clipNames=[]
function feed(name,reset=false){
  const s=scenarios[name]
  current=name
  animator.update(0,s.action(),s.speed,reset)
}
function playClip(name,loop){
  manual=name
  const next=actions.get(name)
  if(!next)return
  next.enabled=true
  next.setLoop(loop?T.LoopRepeat:T.LoopOnce)
  next.clampWhenFinished=!loop
  next.timeScale=rate
  if(currentAction&&currentAction!==next){
    next.reset().play()
    next.crossFadeFrom(currentAction,.2,false)
  }else next.reset().play()
  currentAction=next
}
let currentAction=null
document.getElementById('sequence').onclick=async()=>{
  manual=null
  for(const name of chain){
    if(manual!==null)break
    document.querySelectorAll('#states button').forEach(x=>x.classList.toggle('on',x.dataset.state===name))
    feed(name)
    await new Promise(go=>setTimeout(go,name==='idle'?900:1100))
  }
}
const hold=document.getElementById('hold')
hold.onclick=()=>{
  paused=!paused
  hold.textContent=paused?'Resume':'Hold (pause)'
}
clipPick.onchange=()=>{if(clipPick.value)playClip(clipPick.value,document.getElementById('loop').checked)}
document.getElementById('rate').oninput=e=>{rate=Number(e.target.value)}

loadPack('/spider.bin').then(async loaded=>{
  asset=loaded
  const mesh=asset.scene.getObjectByProperty('isSkinnedMesh',true)
  // The game's own suit shader, with the stage uniforms the page will hand
  // it — the same compile the game runs.
  const suit=mesh.material.map
  mesh.material=spiderSkin({sun:{value:sun},night:{value:0},lit:{value:1}},suit,
    new URLSearchParams(location.search).get('debug'))
  scene.add(asset.scene)
  mixer=new T.AnimationMixer(asset.scene)
  actions=new Map(asset.animations.map(c=>[c.name,mixer.clipAction(c)]))
  clipNames=asset.animations.map(c=>c.name).sort()
  for(const name of clipNames){
    const o=document.createElement('option')
    o.value=o.textContent=name
    clipPick.appendChild(o)
  }
  // Clip mode, as the game now runs him: every state walks the chains,
  // no pose states, no bridge. The bridge still builds for comparison.
  animator=spiderAnimator({mixer,actions,available:new Set(clipNames),pose:false})
  // The full player's own layers, on this rig too: the game poses the hands
  // (the pack ships no finger channels), and — with the scene pack loaded —
  // the swing bridge shadows the game's procedural rig and retargets it onto
  // the Biped bones while a pose state holds him.
  handLayer=spiderHands(mesh.skeleton)
  // The scene pack's skeleton shadows the retarget; without the pack (the
  // scans are not committed) the game rig's own layout builds the shadow —
  // the same bones, turns identity, that the crowd's characters use.
  const syntheticRook=()=>{
    const shadowRoot=new T.Group()
    const bones=names.map(name=>{const b=new T.Bone();b.name=name;return b})
    bones.forEach(b=>{
      const [parent,x,y,z]=tree[b.name]
      ;(parent?bones[names.indexOf(parent)]:shadowRoot).add(b)
      b.position.set(x,y,z)
    })
    shadowRoot.updateMatrixWorld(true)
    return {bones,bind:bones.map(b=>b.matrixWorld.clone())}
  }
  function buildBridge(shadow,note){
    const nodes=[]
    asset.scene.traverse(o=>{if(/^Bip001/.test(o.name))nodes.push(o)})
    bridge=swingBridge({
      shadow,
      spider:{nodes,bind:mesh.skeleton.boneInverses,
        bindNames:mesh.skeleton.bones.map(b=>b.name)},
      root:asset.scene,feet:[new T.Vector3(),new T.Vector3()],eyes:new T.Vector3(),
      uniforms:{look:{value:new T.Vector4()},motion:{value:new T.Vector4()},
        recognition:{value:new T.Vector3()},flow:{value:new T.Vector3()},
        curlLag:{value:new T.Vector3()},damp:{value:new T.Vector2(-1e4,0)},
        time:{value:0}},
    })
    probe.innerHTML+=' · swing bridge on ('+note+')'
  }
  loadScenePack('/out/pack.bin').then(rook=>{
    const rookMesh=rook.scene.getObjectByProperty('isSkinnedMesh',true)
    if(!rookMesh)return
    buildBridge({bones:rookMesh.skeleton.bones,bind:rookMesh.skeleton.boneInverses},
      'the game rig shadows')
  }).catch(error=>{
    console.error('scene pack:',error&&error.message||error)
    buildBridge(syntheticRook(),'the layout rig shadows (no scene pack)')
  })
  const hips=asset.scene.getObjectByName('Bip001')??mesh.skeleton.bones[0]
  driftHome=new T.Vector3().setFromMatrixPosition(hips.matrixWorld)
  feed('idle',true)
  probe.innerHTML='pack loaded · '+clipNames.length+' clips · '+
    mesh.skeleton.bones.length+' joints · texture '+(suit?.image?.width??'?')+'px'+
    ' · skeleton '+(mesh.skeleton.bones[0].name)
  window.__ready={clips:clipNames,texture:!!suit,bones:mesh.skeleton.bones.length}
  window.asset=asset
  if(new URLSearchParams(location.search).has('figures'))await showFigures(mesh)
  renderer.setAnimationLoop(tick)
}).catch(error=>{
  probe.innerHTML='<span class="bad">'+error+'</span>'
  window.__ready={error:String(error)}
})

// ?figures=1: the crowd's own light figures, on the spider's pattern and
// his recorded stances — the low-tier LOD the phones see. Three figures:
// standing, mid-stride, and hanging from a line in the right hand.
async function showFigures(mesh){
  const {figures}=await import('/src/crowd/figure.js')
  const {mirrored}=await import('/src/crowd/retarget.js')
  const {stances:spiderPose}=await import('/src/player/spider/stances.js')
  const raw=new Int16Array(Uint8Array.from(atob(spiderPose.data),c=>c.charCodeAt(0)).buffer)
  const J=spiderPose.names.length,frames=raw.length/(J*3),swing=spiderPose.clips.swing
  const joints=new Float32Array((frames+(swing?.n??0))*J*3)
  for(let i=0;i<raw.length;i++)joints[i]=raw[i]/1000
  for(let k=0;k<(swing?.n??0);k++)mirrored(joints,spiderPose.names,swing.at+k,joints,frames+k)
  const decoded={joints,names:spiderPose.names,frames:frames+(swing?.n??0),
    other:swing?frames-swing.at:0,recorded:frames}
  const geometry=mesh.geometry,index=geometry.index
  const P={mesh,bones:mesh.skeleton.bones,
    bind:mesh.skeleton.boneInverses.map(i=>i.clone().invert()),
    base:mesh.skeleton.boneInverses,
    parents:mesh.skeleton.bones.map(b=>mesh.skeleton.bones.indexOf(b.parent?.isBone?b.parent:null)),
    hang:new T.Matrix4(),seat:new T.Matrix4(),
    exits:[[{point:new T.Vector3(),index:mesh.skeleton.bones.findIndex(b=>b.name==='Bip001_L_Hand'),weight:1}],
           [{point:new T.Vector3(),index:mesh.skeleton.bones.findIndex(b=>b.name==='Bip001_R_Hand'),weight:1}]],
    levels:{index,ranges:[{start:0,count:index.count}]},kind:'spider',
    figureFragment:figureFragmentOf}
  asset.scene.visible=false // the full figure waits offstage; the crowd only
  let f
  try{
    f=figures({u:{mist:{value:new T.Vector2()}}},P,
      {pigments:[new T.Float32BufferAttribute(2370*4,4)],denim:new Float32Array(6),
       stances:decoded,limit:8})
  }catch(error){
    window.__figuresError='figures: '+error.message
    throw error
  }
  // Each instance: where, which way, the two frames it is between and how
  // far, how large it draws, its outfit and how far it has faded.
  // The Biped's bone-local space is centimetres, so the posed figure comes
  // out a hundred times the metre-sized crowd: the instance scale carries
  // the conversion (0.01), as the crowd's own pose.w does per figure.
  const SCALE=.01
  const data=f.data,put=(slot,x,z,yaw,a,b,mix,face)=>{
    const o=slot*f.stride
    data[o]=x;data[o+1]=0;data[o+2]=z;data[o+3]=yaw
    data[o+4]=a;data[o+5]=b;data[o+6]=mix;data[o+7]=SCALE
    data[o+8]=0;data[o+9]=face
  }
  put(0,-2.2,0,-.5,0,1,.5,1)                       // idle, between its frames
  put(1,0,1.2,0,4,5,.3,1)                          // mid-stride of the walk
  put(2,2.2,0,.4,14,15,.5,1)                   // run, outer right
  f.count=3;f.commit()
  scene.add(f.mesh)
  camera.position.set(0,1.1,5.4);camera.lookAt(0,1,0)
  window.__figures={instances:f.count,triangles:f.triangles,frames:decoded.frames,data:Array.from(f.data.slice(0,36))}
  window.__fig=f;window.__renderer=renderer;window.__cam=camera
}

function tick(){
  const dt=Math.min(.1,clock.getDelta())*rate
  let action=null
  let decision=null
  if(!paused&&current&&!manual){
    const s=scenarios[current]
    action=s.action()
    decision=animator.update(dt,action,s.speed)
  }else if(!paused){
    mixer.update(dt)
  }
  mixer.timeScale=rate
  // The player's own layers, exactly as the game runs them: hands posed by
  // the state (a fist on the web), and the swing bridge taking the bones
  // while a pose state holds him, easing out through a clip state's fade.
  if(handLayer){
    const st=animator.state
    const onWeb=st==='swing'||st==='swingStart'||st==='swingHead'||st==='zip'
    handLayer.apply(paused?0:dt,onWeb?'fist':'relaxed',manual?0:1)
  }
  if(bridge&&current){
    const pose=!manual&&!!states[animator.state]?.pose
    const fade=states[animator.state]?.fade??.2
    const target=manual?0:pose?1:0
    bridgeWeight+=(target-bridgeWeight)*(1-Math.exp(-(paused?0:dt||.016)*4/fade))
    if(!paused&&bridgeWeight>.002)
      bridge.apply(clock.elapsedTime,paused?0:dt,scenarios[current]?.speed??0,false,
        action??scenarios[current]?.action(),Math.min(1,bridgeWeight))
    // The game's contract: the root carries the character's travel and the
    // rig's hips only sway. The rig hands its hip place out; the root
    // follows the horizontal part of how it moved, so a walk crosses the
    // stage instead of drifting the rig away from its own root.
    if(bridge&&!paused&&bridgeWeight>.5){
      const hp=bridge.hipPlace
      if(hipPrev){
        asset.scene.position.x+=hp.x-hipPrev.x
        asset.scene.position.z+=hp.z-hipPrev.z
      }
      ;(hipPrev??=new T.Vector3()).copy(hp)
    }
  }
  // The drift guard: the root bone's horizontal wander against where the
  // state began. Vertical motion is the pose itself (a crouch drops, a
  // swing lifts); horizontal wander would be the animation steering.
  const hips=asset.scene.getObjectByName('Bip001')
  if(hips){
    const at=new T.Vector3().setFromMatrixPosition(hips.matrixWorld)
    if(!driftHome||animator.state!==driftState){
      driftHome=at.clone();driftState=animator.state;driftMax=0
    }
    driftMax=Math.max(driftMax,Math.hypot(at.x-driftHome.x,at.z-driftHome.z))
    drift.textContent='root drift ('+driftState+') '+driftMax.toFixed(3)+' m'+
      (driftMax>.3?'  — too far':'')
    drift.className=driftMax>.3?'bad':''
    window.__probe={drift:driftMax,state:animator.state,clip:animator.clip,
      playing:animator.playing?.getClip().name??null}
  }
  renderer.render(scene,camera)
}
addEventListener('resize',()=>{
  camera.aspect=innerWidth/innerHeight
  camera.updateProjectionMatrix()
  renderer.setSize(innerWidth,innerHeight)
})
// A state a test or a curious tab can jump straight to.
window.__state=name=>{
  if(scenarios[name]){manual=null;feed(name,true);return name}
  if(actions.has(name)){playClip(name,true);return name}
  return null
}
