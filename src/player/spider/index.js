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
import {spiderAnimator} from './animator.js'
import {makeSwingIK} from './ik.js'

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
  const table={bones,bind}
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
  // The clip layer: when the pack carries the full baked bank (scripts/
  // spider-native.mjs bakes the same list), the game's own state machine —
  // spiderAnimator over the controller with pose:false — picks his own
  // original clip in EVERY state: the swing's catch, loop and release, the
  // wall family, the vault, the takeoff and landing, the stop and the
  // perch, and the ground gait too. The mixer writes onto the same bones
  // the procedural rig drives, and the blend below eases that pose over
  // the procedural one — the physics, the camera and the sound never see
  // a clip, only the visible body does.
  const bank=asset.animations??[]
  const byName=n=>bank.find(a=>a.name===n)
  const FULLBANK=['idle','walk','run','run_stop','crouch_basic','jump_from_idle',
    'jump_from_idle_start','jump_from_run_start','jump_from_idle_high',
    'parkour_land_small','parkour_land_big','jump_over_obstacle1',
    'idle_to_wall_idle','wall_idle','wall_run','wall_move_to_ground',
    'swing_start_basic','swing_basic_idle','swing_basic_headdown','swing_dive',
    'swing_quit','grapple_to_run','grapple_flying_idle_loop']
  const full=FULLBANK.every(n=>byName('asm2-'+n))
  let anim=null,clipState=null,clipWeight=0
  const driven=[]
  // The swing reach layer (ik.js): the motor's hand, held on the line it
  // cast, by a two-bone solve on the game-layout arm bones — both sides,
  // the side the motor names in action.hand. It rides only with the clip
  // bank (the procedural rig reaches by itself when it stands alone), and
  // it is built only when the pack's arm bones are all there.
  const swingIK=(()=>{
    if(!full)return null
    const armOf=side=>{
      const upper=bones.find(b=>b.name==='upperarm_'+side)
      const fore=bones.find(b=>b.name==='lowerarm_'+side)
      const hand=bones.find(b=>b.name==='hand_'+side)
      return upper&&fore&&hand?{upper,fore,hand}:null}
    const spines=['spine_02','spine_03'].map(n=>bones.find(b=>b.name===n))
    return makeSwingIK({left:{...armOf('l'),spines},right:{...armOf('r'),spines}},root)
  })()
  if(full){
    // The machine-checked manifest rides the pack (scripts/spider-native.mjs
    // embeds it): the bank is reconciled against what was actually baked —
    // names and measured durations — before the mixer is built. An old pack
    // without a manifest skips the check; a mismatched one fails loudly.
    const manifest=asset.manifest
    if(manifest){
      const baked=new Map(manifest.clips.map(c=>[c.name,c]))
      for(const n of FULLBANK){
        const c=baked.get(n)
        if(!c)throw Error('The pack manifest lacks the baked clip '+n)
        if(!(c.duration>0))throw Error('The pack manifest times '+n+' at '+c.duration+'s')
      }
      if(manifest.count!==FULLBANK.length)
        throw Error('The pack manifest carries '+manifest.count+' clips, the player wants '+FULLBANK.length)
    }
    const mixer=new T.AnimationMixer(asset.scene)
    const actions=new Map(FULLBANK.map(n=>[n,mixer.clipAction(byName('asm2-'+n))]))
    anim=spiderAnimator({mixer,actions,pose:false})
    const clipBones=new Set()
    for(const n of FULLBANK)
      for(const tr of byName('asm2-'+n).tracks)clipBones.add(tr.name.replace(/\..*$/,''))
    for(const n of clipBones){
      const b=bones.find(x=>x.name===n)
      // The hip is driven on both channels: its position carries the
      // root-relative pelvis track, its turn the pelvis's own rotation.
      if(b)driven.push({bone:b,pos:n==='hip'})
    }
  }
  const player={root,update,wear,feet,eyes,wrists,action:null,limits:null,
    wallContacts:wallContacts(table),cadence,pace:hold.pace,
    get outfit(){return null},
    toggleDance:groove.toggle,playDance:groove.play,
    get danceName(){return groove.current},
    get dancing(){return groove.active},get travel(){return groove.travel},
    flipDance:groove.flip,pattern}
  // No outfits for the suit: a no-op keeps the surface play.js consumes.
  function wear(){}

  function update(t,dt,speed,reset,action){
    player.action=action
    action=direct(action,dt,reset)
    bounds.restore()
    hold.restore()
    animate(t,dt,speed,reset,action)
    const dancing=groove(dt,!action||action.mode==='ground',speed,reset)
    if(dancing)root.updateMatrixWorld(true)
    // The full-bank clip layer: the machine's own decision in his original
    // clips. The dance poses the bones procedurally, so the blend weight
    // eases out while it runs and back in after.
    if(anim){
      // Two independent captures, one blend. Before the mixer advances, the
      // procedural pose is saved off the bones (position and turn, hip
      // included); anim.update then lets the mixer write its own pose onto
      // the same bones; the interpolation below walks each driven bone
      // between those two values by the eased weight.
      for(const dr of driven){
        dr.restP=dr.bone.position.clone()
        dr.restQ=dr.bone.quaternion.clone()
      }
      const d=anim.update(dt,action,speed,reset)
      if(reset)clipWeight=0
      clipWeight+=((d.clip&&!dancing?1:0)-clipWeight)*(1-Math.exp(-dt*9))
      // The blend is unconditional. At weight zero it writes the procedural
      // pose back verbatim — including through dance windows, where the
      // weight's target is zero and the pelvis must come back exactly — so
      // nothing the mixer wrote on a previous frame survives where the
      // rig should stand alone.
      for(const dr of driven){
        dr.restQ.slerp(dr.bone.quaternion,clipWeight)
        dr.bone.quaternion.copy(dr.restQ)
        if(dr.pos){
          dr.restP.lerp(dr.bone.position,clipWeight)
          dr.bone.position.copy(dr.restP)
        }
      }
      // The swing reach layer, on the blended pose (update order and the
      // frames it reads are documented in ik.js: after the blend, before
      // the sockets read the fists — the strand must leave the hand that
      // holds it). It writes nothing at zero weight, dance windows included.
      const reach=swingIK?.step({dt,action,clipWeight,dancing:!!dancing,reset})
      if(reach?.wrote||d.clip)root.updateMatrixWorld(true)
      clipState=d.clip
    }
    follow(dt,reset,uniforms.curlLag.value)
    const still=dancing&&!groove.travel
    if(clipWeight<.5&&hold.apply(t,dt,reset,action,feet.stunt||(groove.turned?'turn':still?'dance':null)))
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
        const action=player.action
        return {engine:'movement',bones:bones.length,
          anim:anim?{state:anim.state,clip:anim.clip,playing:clipState,weight:+clipWeight.toFixed(3)}:null,
          mode:action?.mode,age:+(action?.age??0).toFixed(2),
          pos:[+root.position.x.toFixed(1),+root.position.y.toFixed(1),+root.position.z.toFixed(1)],
          vy:+(action?.velocity?.y??0).toFixed(1),
          reach:swingIK?{weight:+swingIK.weight.toFixed(3),
            side:action?.hand||0,
            attached:!!(action?.anchor&&(action?.hand===1||action?.hand===-1)),
            tension:+(action?.tension??0).toFixed(3),
            err:swingIK.diag.err?+swingIK.diag.err.toFixed(4):0,
            gap:swingIK.diag.gap?+swingIK.diag.gap.toFixed(3):0}:null,
          hip:q(by('hip')),thighL:q(by('upperleg_l')),
          armR:q(by('upperarm_r')),
          hipP:[+by('hip').position.x.toFixed(3),
            +by('hip').position.y.toFixed(3),
            +by('hip').position.z.toFixed(3)]}},
      bindCheck
    }
  }
  return player
}
