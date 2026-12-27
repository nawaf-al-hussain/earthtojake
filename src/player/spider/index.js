// The Spider-Man player: the re-rigged pack on the game's own skeleton.
//
// The pack (scripts/spider-native.mjs) carries his suit mesh rebound onto
// the engine's joint layout — the same bone names, hierarchy and identity
// turns every other character's skeleton has — with the fingers folded into
// the hands and no clips. This player is therefore the game's own
// procedural character (movement(), acrobat(), the dances, the wall climb,
// the swing) driving his bones directly, exactly as it drives the rook's
// and every other person's, with the suit shaded by the same palette the
// game's characters use (player/layers.js), sampled from the suit's diffuse
// map. No retargeting, no clip fades, no foreign rig.
import * as T from 'three'
import {movement} from '../movement.js'
import {hairSpring} from '../hair.js'
import {droplets} from '../wet.js'
import {wallContacts} from '../climb.js'
import {cadence,poseHold} from '../cadence.js'
import {director} from '../phases.js'
import {figureShadows} from '../shade.js'
import {bounded} from '../bounded.js'
import {dance} from '../dance.js'
import {depth} from '../layers.js'
import {aerial} from '../../render/aerial.js'
import {normalizeBind} from '../bind-normalize.mjs'

const u=value=>({value})
const V=()=>new T.Vector3()

// The discriminator play.js builds on: a native-rigged Spider-Man pack
// carries the marker node scripts/spider-native.mjs adds.
export function isSpider(asset){
  return !!asset?.scene?.getObjectByName('spider-native')
}

const vertex = /* glsl */`
#include <common>
#include <skinning_pars_vertex>
attribute vec4 pigment;
varying vec3 vNormal, vToEye;
varying vec2 vUv;
void main(){
  vUv=uv;
  #include <beginnormal_vertex>
  #include <skinbase_vertex>
  #include <skinnormal_vertex>
  #include <begin_vertex>
  #include <skinning_vertex>
  vec4 world=modelMatrix*vec4(transformed,1.);
  vNormal=normalize(mat3(modelMatrix)*objectNormal);
  vToEye=world.xyz-cameraPosition;
  gl_Position=projectionMatrix*viewMatrix*world;
}`

const fragment = /* glsl */`
uniform vec3 sun;
uniform float night, lit;
uniform sampler2D map;
varying vec3 vNormal, vToEye;
varying vec2 vUv;
float sat(float a){return clamp(a,0.,1.);}
float ss(float a,float b,float v){
  float w=sat((v-a)/(b-a));
  return w*w*(3.-2.*w);
}
void main(){
  vec3 N=normalize(vNormal);
  vec3 V=normalize(vToEye);
  if(dot(V,N)<0.) N=-N;
  vec3 dye=texture2D(map,vUv).rgb;
  // The game's palette for a figure at dusk (player/layers.js): a warm
  // key on the sun side, a cool sky above, the street's bounce below.
  float diffuse=dot(sun,N);
  float sky=ss(-.63,.85,N.y);
  float cool=sat(dot(N,vec3(-.834,.503,.212)));
  float below=ss(-.23,-.81,N.y);
  float available=lit*(1.-night);
  float key=available*sat(.04+.96*diffuse);
  float lamp=(.47*sat(diffuse)+.25*ss(.57,.76,diffuse))*available;
  float soft=ss(-.42,.71,N.y)+.1*ss(.45,.78,cool);
  vec3 bounce=vec3(.048,.063,.159)*(.28*ss(.24,.31,cool+.29*N.y)+.72*cool)*(.54+.38*sky);
  vec3 duskAmbient=vec3(.006,.001,.02)+.028*soft+below*vec3(.009,.019,.052);
  vec3 low=vec3(.42,.39,.58)+vec3(.17,.14,.15)*soft;
  vec3 c=dye*(low*.94+key*.42+vec3(.43,.327,.14)*lamp)+duskAmbient+bounce;
  // The suit's edge against the painted sky, and a whisper of the city's
  // light once the sun is gone.
  float edge=1.-sat(dot(N,V));
  c+=dye*edge*.16*available;
  c+=dye*vec3(.05,.07,.12)*night*.6;
  // Alpha 0 marks the figure, as the game's own character shaders do
  // (player/layers.js): the final pass lifts the actor mask from the
  // scene buffer's alpha, keeping the speed echoes and the world's
  // occlusion terms off his body and drawing his outline instead.
  gl_FragColor=vec4(c,0.);
}`

// The light figures' fragment: the suit's own, with the crowd's fade —
// a screen of dots, so a far figure never blends over the player — and
// the city's aerial haze, as figure.js gives every other person's. The
// haze reads the suit's own eye vector (vToEye), not the character
// shader's.
export function figureFragmentOf(source){
  source=source.replace('void main(){',`${aerial}
varying float crowdFade;
void main(){
  vec2 crowdCell=mod(floor(gl_FragCoord.xy),4.);
  if(crowdFade<mod(crowdCell.x*4.+crowdCell.y*7.,16.)/16.+1./32.)discard;`)
  return source.replace('gl_FragColor=vec4(c,0.);',
    'c=air(c,cameraPosition-vToEye*.3);\n  gl_FragColor=vec4(max(c,vec3(.005)),0.);')
}

// The suit's material: the game's lighting palette on the suit's own diffuse
// map. `shared` carries the stage's uniforms so the suit sees the same sun,
// dusk and night the city does.
export function spiderSkin({sun,night,lit},map){
  if(map)map.colorSpace=T.NoColorSpace
  return new T.ShaderMaterial({name:'Spider suit',
    uniforms:{sun,night,lit,map:{value:map}},
    vertexShader:vertex,fragmentShader:fragment,side:T.DoubleSide})
}

// The player. `shared` carries the stage's own uniforms; `look` may carry a
// height. The engine pieces are the game's own, untouched.
export function makeSpiderPlayer(asset,shared={},look={}){
  const root=new T.Group()
  root.name='Spider-Man'
  root.add(asset.scene)
  if(look.height)asset.scene.scale.setScalar(look.height)
  const mesh=asset.scene.getObjectByProperty('isSkinnedMesh',true)
  if(!mesh)throw Error('Spider pack has no skinned mesh')
  mesh.material=spiderSkin(shared,mesh.material.map)
  mesh.name='Spider-Man'
  mesh.frustumCulled=false
  mesh.castShadow=true
  mesh.customDepthMaterial=depth(shared)
  figureShadows.add(mesh)

  const uniforms={
    sun:u(V().set(.26,.225,-.94).normalize()),paint:u(1),wind:u(.65),
    night:u(0),lit:u(1),time:u(0),...shared,
    look:u(new T.Vector4()),motion:u(new T.Vector4()),recognition:u(new T.Vector3()),
    flow:u(new T.Vector3()),curlLag:u(new T.Vector3()),damp:u(new T.Vector2(-1e4,0))
  }
  const bones=mesh.skeleton.bones
  const bind=mesh.skeleton.boneInverses.map(m=>m.clone().invert())
  // The rip's bind re-aimed onto the tuned convention (bind-normalize.mjs):
  // every solver aim inherits the bind's limb directions, and the imported
  // rips ship their own — arms 54-71° out (Carla: 45°), TASM2 a wide-stride
  // thigh bind. The skin's inverses are rebuilt with it, so the skinning
  // stays exact at the new bind.
  normalizeBind(bones, bind, mesh.skeleton.boneInverses)
  // The pack's own standing pelvis height: ground→hip in the bind (the rips
  // hang their skeletons off a pelvis-anchored origin — hip reads ~0 — so
  // the feet mark the ground). movement() reads it with the default rig's
  // .923 as the fallback, so every pack strides at its own height instead
  // of the rook's.
  const bindY=name=>{
    const i=bones.findIndex(b=>b.name===name)
    if(i<0)return null
    const p=new T.Vector3(),q=new T.Quaternion(),s=new T.Vector3()
    bind[i].decompose(p,q,s)
    return Number.isFinite(p.y)?p.y:null
  }
  const hipY=bindY('hip')
  const ground=Math.min(...['foot_l','foot_r','ball_l','ball_r'].map(bindY)
    .filter(v=>v!==null))
  const pelvisY=hipY!==null&&Number.isFinite(ground)?hipY-ground:undefined
  // The body the stance reads: the mesh's own hip-band half-width in
  // metres. The stance constants in movement() are absolute metres tuned
  // on the rook — on the imported casts they splay the slim rips and cramp
  // the bulky ones, and the 57-joint bind every rip shares cannot tell the
  // bodies apart (the skeletons measure .083-.085 hips across the whole
  // roster; the MESH is where Venom-class is wide and Black Cat slim).
  // The packs ship unit-box vertices whose metre reconstruction is baked
  // into the skinning (nodeWorld·IBM is one uniform scale+shift at bind —
  // measured k .87-1.21 across the builders), so the band's |x| spread
  // through that composite is the hips the player sees. Torso-driven
  // vertices only: the A-pose arms cross the band and would read as hips.
  // Measured roster: the lean rips .131-.134, the slim cluster .15-.163,
  // Agent Venom .179, Spider-Ham .272, Iron Spider .317. Recorded beside
  // pelvisY; movement() guards it and falls back to the tuned constants
  // when a pack carries none (rook-class, the crowd wire rigs).
  const bulk=(()=>{
    try{
      const idx=bones.findIndex(b=>b.name==='hip')
      const pa=mesh.geometry.attributes.position
      const si=mesh.geometry.attributes.skinIndex
      const sw=mesh.geometry.attributes.skinWeight
      if(idx<0||!pa||!si||!sw)return undefined
      root.updateMatrixWorld(true)
      const hipWorld=new T.Vector3()
      bones[idx].getWorldPosition(hipWorld)
      const eff=new T.Matrix4().multiplyMatrices(bones[idx].matrixWorld,
        mesh.skeleton.boneInverses[idx])
      const p=new T.Vector3(),q=new T.Quaternion(),s=new T.Vector3()
      eff.decompose(p,q,s)
      const k=s.x
      // The dequantization must be a uniform scale+shift to mean anything.
      if(!(k>.3&&k<3)||Math.abs(s.y-k)>1e-3||Math.abs(s.z-k)>1e-3)return undefined
      const N={Int8Array:127,Int16Array:32767,Uint8Array:255,Uint16Array:65535}
      const nrm=pa.normalized?(N[pa.array.constructor.name]??1):1
      const wsr=sw.array.constructor===Uint8Array?255
        :sw.array.constructor===Uint16Array?65535:1
      const TORSO=/^(hip|spine|pelvis|root)/
      const xs=[]
      for(let i=0;i<pa.count;i++){
        const y=k*pa.array[i*3+1]/nrm+p.y
        if(y<hipWorld.y-.05||y>hipWorld.y+.10)continue
        let best=-1,bw=0
        for(let j=0;j<4;j++){
          const w=sw.array[i*4+j]/wsr
          if(w>bw){bw=w;best=si.array[i*4+j]}
        }
        if(!TORSO.test(bones[best]?.name??''))continue
        xs.push(Math.abs(k*pa.array[i*3]/nrm+p.x))
      }
      if(xs.length<20)return undefined
      xs.sort((a,b)=>a-b)
      const half=xs[Math.min(xs.length-1,Math.floor(.9*xs.length))]
      return half>.08&&half<.4?half:undefined
    }catch{return undefined}
  })()
  const table={bones,bind,pelvisY,bulk}
  // The web lines' sockets: each hand's own origin, as the spool reads it.
  const hand=name=>bones.find(b=>b.name===name)
  const exits=['hand_l','hand_r'].map(name=>{
    const bone=hand(name)
    if(!bone)throw Error('Spider rig has no '+name)
    return [{point:new T.Vector3(),bone,weight:1}]
  })
  const feet=[V(),V()]
  const eyes=V()
  const animate=movement({table,root,uniforms,feet,eyes})
  // The baked ASM2 locomotion (scripts/spider-native.mjs): his own bank's
  // idle/walk/run, retargeted onto the layout rig at build time. A mixer
  // blends them over the procedural pose on the ground states only — every
  // other state, and every other character, stays the game's procedural
  // system. Without the clips in the pack this layer is absent and he is
  // the pure procedural character.
  const bank=asset.animations??[]
  const byName=n=>bank.find(a=>a.name===n)
  const LOCOMOTION={idle:byName('asm2-idle'),walk:byName('asm2-walk'),run:byName('asm2-run')}
  let clipMixer=null,clipActions=null,clipState=null,clipWeight=0
  const driven=[]
  if(LOCOMOTION.idle&&LOCOMOTION.walk&&LOCOMOTION.run){
    clipMixer=new T.AnimationMixer(asset.scene)
    clipActions=Object.fromEntries(Object.entries(LOCOMOTION).map(([k,c])=>{
      const a=clipMixer.clipAction(c)
      a.setLoop(T.LoopRepeat,Infinity)
      return [k,a]}))
    const clipBones=new Set()
    for(const c of Object.values(LOCOMOTION))
      for(const tr of c.tracks)clipBones.add(tr.name.replace(/\..*$/,''))
    for(const n of clipBones){
      const b=bones.find(x=>x.name===n)
      if(b)driven.push({bone:b,pos:n==='hip'})
    }
  }
  const groove=dance(table.rig)
  const follow=hairSpring(table,root)
  const hold=poseHold(bones)
  const direct=director()
  const bounds=bounded({table,root,feet,eyes})
  const wrists=[V(),V()]
  const where=V()
  const draft=V()
  const up=V().set(0,1,0)
  let spray
  const player={root,update,wear,feet,eyes,wrists,action:null,limits:null,
    wallContacts:wallContacts(table),cadence,pace:hold.pace,
    get outfit(){return null},
    toggleDance:groove.toggle,playDance:groove.play,
    get danceName(){return groove.current},
    get dancing(){return groove.active},get travel(){return groove.travel},
    flipDance:groove.flip,pattern}
  // The test build answers the pose drivers (scripts/verify_poses.mjs):
  // the bones and the root they hang from, under the page's qa hooks.
  if(typeof __TEST__!=='undefined' && __TEST__) {
    const probe=(globalThis.qa??={})
    probe.rookRoot=root
    probe.rookBones=bones
  }
  // No outfits for the suit: a no-op keeps the surface play.js consumes.
  function wear(){}

  function update(t,dt,speed,reset,action){
    player.action=action
    action=direct(action,dt,reset)
    if(typeof __TEST__!=='undefined' && __TEST__)(globalThis.qa??={}).rookAction=action
    bounds.restore()
    hold.restore()
    animate(t,dt,speed,reset,action)
    const dancing=groove(dt,!action||action.mode==='ground',speed,reset)
    if(dancing)root.updateMatrixWorld(true)
    // The clip layer: captured procedural pose, mixer pose on top, blended
    // by a weight that eases in on the ground states and back out — at
    // weight zero the procedural pose survives untouched.
    if(clipMixer){
      const target=!dancing&&(!action||action.mode==='ground'||action.mode==='land')
        ?(speed<.7?'idle':speed<5?'walk':'run'):null
      if(reset){clipWeight=0;clipState=null;clipMixer.stopAllAction()}
      clipWeight+=((target?1:0)-clipWeight)*(1-Math.exp(-dt*9))
      if(clipWeight<.01&&!target){
        if(clipState){clipState=null;clipMixer.stopAllAction()}
      }else{
        for(const d of driven)
          if(d.pos)d.restP=d.bone.position.clone()
          else d.restQ=d.bone.quaternion.clone()
        if(target&&target!==clipState){
          if(clipState)clipActions[clipState].fadeOut(.15)
          clipState=target
          clipActions[target].reset().fadeIn(.15).setEffectiveTimeScale(
            target==='run'?Math.min(Math.max(speed/5.7,.8),2.2)
              :target==='walk'?Math.min(Math.max(speed/1.4,.8),1.5):1)
        }
        clipMixer.update(dt)
        for(const d of driven){
          if(d.pos)d.bone.position.copy(d.restP).lerp(d.bone.position,clipWeight)
          else{d.restQ.slerp(d.bone.quaternion,clipWeight);d.bone.quaternion.copy(d.restQ)}
        }
        root.updateMatrixWorld(true)
      }
    }
    follow(dt,reset,uniforms.curlLag.value)
    const still=dancing&&!groove.travel
    if(clipWeight<.5&&hold.apply(t,dt,reset,action,
      feet.stunt||(groove.turned?'turn':still?'dance':null)))
      root.updateMatrixWorld(true)
    if(player.limits)bounds.apply(dt,reset,action,player.limits)
    const velocity=action?.velocity||where.set(0,0,speed).applyAxisAngle(up,root.rotation.y)
    draft.lerp(velocity,reset?1:1-Math.exp(-dt*13))
    uniforms.flow.value.copy(draft).applyAxisAngle(up,-root.rotation.y)
    for(let i=0;i<2;i++){
      wrists[i].setScalar(0)
      for(const {point,bone,weight} of exits[i]){
        wrists[i].addScaledVector(where.copy(point).applyMatrix4(bone.matrixWorld),weight)
      }
    }
    feet.stroke=0
    if(action?.mode==='swim'||spray?.active||(reset&&spray)){
      spray??=droplets(root,bones,feet,uniforms)
      spray.update(t,dt,reset,action)
    }
  }
  // What others drawn as Spider-Man share (crowd/actors.js): the suited
  // mesh, its rig, the wrist sockets, the stage uniforms and the frame the
  // bones hang in. The standard fields, so the crowd draws him like anyone.
  function pattern(){
    root.updateMatrixWorld(true)
    const top=bones.find(b=>!b.parent?.isBone)
    const hang=root.matrixWorld.clone().invert().multiply(top.parent.matrixWorld)
    return {mesh:actor(),bones,bind,exits,uniforms,hang,
      cut:null,parts:null,accent:null,kind:'spider',
      figureFragment:figureFragmentOf}
  }
  function actor(){return mesh}
  // A read-only probe for the animation work: ?spiderprobe=1 exposes what
  // the engine is doing, so the motion is judged from numbers, not from a
  // settled still. The page answers nothing without the flag in the
  // address.
  if(typeof location!=='undefined'&&location.search.includes('spiderprobe')){
    const q=b=>{const t=b.quaternion
      return [+t.x.toFixed(3),+t.y.toFixed(3),+t.z.toFixed(3),+t.w.toFixed(3)]}
    const by=name=>bones.find(b=>b.name===name)
    // Bind consistency: each bone's world times its inverse must be the
    // identity at rest; a mismatched inverse lifts that bone's vertices —
    // the stretched membranes. Also the skin slots actually used.
    const bindCheck=()=>{
      root.updateMatrixWorld(true)
      const m=new T.Matrix4(),e=new T.Matrix4().elements
      let worst=0,worstName=''
      for(let i=0;i<bones.length;i++){
        m.multiplyMatrices(bones[i].matrixWorld,bind[i])
        const dev=Math.max(
          Math.abs(m.elements[0]-1),Math.abs(m.elements[5]-1),
          Math.abs(m.elements[10]-1),Math.abs(m.elements[12]),
          Math.abs(m.elements[13]),Math.abs(m.elements[14]))
        if(dev>worst){worst=dev;worstName=bones[i].name}
      }
      const slots={}
      const si=mesh.geometry.getAttribute('skinIndex').array
      for(let i=0;i<si.length;i++)slots[bones[si[i]].name]=(slots[bones[si[i]].name]??0)+1
      return {worst:+worst.toFixed(4),worstName,slots}
    }
    window.__spider={
      root,
      info:()=>{root.updateMatrixWorld(true)
        return {engine:'movement',bones:bones.length,
          hip:q(by('hip')),thighL:q(by('upperleg_l')),
          armR:q(by('upperarm_r')),
          hipP:[+by('hip').position.x.toFixed(3),
            +by('hip').position.y.toFixed(3),
            +by('hip').position.z.toFixed(3)]}},
      bindCheck
    }
  }
  // The offline capture build can measure the rig between replayed ticks,
  // same hook the shared player exposes (player/index.js).
  if(typeof __CAPTURE__!=='undefined' && __CAPTURE__){
    player.bones=bones
    player.animations=asset.animations??[]
    globalThis.rook=player
  }
  return player
}
