// The Spider-Man player: the supplied character on its own Biped rig, driven
// by the game's own procedural rig (the swing bridge — bridge.js) in every
// state: the same movement()/acrobat() that moves the scene character moves
// him, so the walk, the run, the air, the wall, the vault, the zip and the
// swing all carry the game's own feel, at the pace the motor asks. The pack's
// clips stay as the fallback for a build without the scene rig (the animator
// runs then with the bridge absent), and nothing else. The same player
// surface play.js, the crowd, the sound and the web lines already consume.
// The procedural character (player/index.js) stays the fallback whenever
// this pack is absent — see docs/plans/SPIDER-ANIMATION.md.
//
// The suit is shaded by a small companion of the game's own character
// shader: the same sun, sky, bounce and dusk/night palette (player/layers.js),
// sampled from the suit's diffuse map instead of sewn cloth.
import * as T from 'three'
import {spiderAnimator} from './animator.js'
import {spiderHands} from './hands.js'
import {swingBridge} from './bridge.js'
import {figureShadows} from '../shade.js'
import {aerial} from '../../render/aerial.js'

// The Spider-Man pack is the only asset whose skeleton is a Biped: the
// discriminator play.js builds on, so the procedural character never meets
// these clips.
export function isSpider(asset){
  const mesh=asset?.scene?.getObjectByProperty('isSkinnedMesh',true)
  return !!mesh?.skeleton?.bones.some(b=>b.name==='Bip001_Pelvis')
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
  #ifdef DEBUG_UV
  gl_FragColor=vec4(vUv,0.,1.);return;
  #endif
  #ifdef DEBUG_DYE
  gl_FragColor=vec4(dye,1.);return;
  #endif
  #ifdef DEBUG_NORMAL
  gl_FragColor=vec4(N*.5+.5,1.);return;
  #endif
  // The game's own palette for a figure at dusk (player/layers.js): a warm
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
  gl_FragColor=vec4(c,1.);
}`

// The suit's material: the game's lighting palette on the suit's own diffuse
// map. `shared` carries the stage's uniforms so the suit sees the same sun,
// dusk and night the city does; the preview hands plain stand-ins in. The
// map is read as the game reads its own: raw colours, no decode — the
// palette constants below are matched to that.
export function spiderSkin({sun,night,lit},map,debug=null){
  if(map)map.colorSpace=T.NoColorSpace
  const defines=debug==='dye'?{DEBUG_DYE:1}:debug==='normal'?{DEBUG_NORMAL:1}
    :debug==='uv'?{DEBUG_UV:1}:undefined
  return new T.ShaderMaterial({name:'Spider suit',
    uniforms:{sun,night,lit,map:{value:map}},
    vertexShader:vertex,fragmentShader:fragment,side:T.DoubleSide,defines})
}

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
  return source.replace('gl_FragColor=vec4(c,1.);',
    'c=air(c,cameraPosition-vToEye*.3);\n  gl_FragColor=vec4(max(c,vec3(.005)),0.);')
}

// A person's height above the ground, for the sound's step weight.
const topSpeed=17.4

// The player. `shared` carries the stage's own uniforms (render/index.js), so
// the suit sees the same sun, dusk and night the city does. `rook` is the
// game's own character (the scene pack's), whose skeleton the swing bridge
// shadows: Spider-Man swings on the game's procedural rig through it.
export function makeSpiderPlayer(asset,shared={},rook=null){
  const root=new T.Group()
  root.name='Spider-Man'
  root.add(asset.scene)
  // Every skinned part takes the suit — the pack ships one mesh, but a
  // multi-primitive loader split stays dressed either way. The figure is
  // the largest of them: it owns the skeleton the game reads.
  const parts=[]
  asset.scene.traverse(o=>{if(o.isSkinnedMesh)parts.push(o)})
  if(!parts.length)throw Error('Spider pack has no skinned mesh')
  const mesh=parts.reduce((a,b)=>b.geometry.getAttribute('position').count>
    a.geometry.getAttribute('position').count?b:a)
  for(const part of parts)part.material=spiderSkin(shared,part.material.map)
  mesh.name='Spider-Man'
  mesh.frustumCulled=false
  mesh.castShadow=true
  figureShadows.add(mesh)

  const bones=mesh.skeleton.bones
  const named=name=>bones.find(b=>b.name===name)
  const hands=[named('Bip001_L_Hand'),named('Bip001_R_Hand')]
  const feetBones=[named('Bip001_L_Foot'),named('Bip001_R_Foot')]
  // The web lines' sockets: each hand's own origin, as the spool reads it.
  const exits=hands.map(bone=>[{point:new T.Vector3(),bone,weight:1}])
  const uniforms=mesh.material.uniforms

  const mixer=new T.AnimationMixer(asset.scene)
  const clips=asset.animations??[]
  const available=new Set(clips.map(c=>c.name))
  const actions=new Map(clips.map(c=>[c.name,mixer.clipAction(c)]))
  // The pack ships no finger channels (scripts/spider.mjs drops them: the
  // exporter's own curls render inside-out), so the game poses the hands:
  // relaxed off the web, a fist on it. Nothing else writes these bones.
  const handLayer=spiderHands(mesh.skeleton)
  let bridge=null
  const feet=[new T.Vector3(),new T.Vector3()]
  const eyes=new T.Vector3()
  // The swing bridge: the game's own procedural rig (a shadow of the scene
  // character's skeleton, driven by movement()/acrobat() on the same action
  // the clips read) retargeted onto the Biped bones while a web holds him.
  // Without the scene rig — a pack-only build — swinging falls back to the
  // clips, and the bridge is simply absent.
  let bridgeWeight=0
  if(rook){
    const rookMesh=rook.scene.getObjectByProperty('isSkinnedMesh',true)
    if(rookMesh){
      // The Biped's own node subtree: the skin's joints plus the plain nodes
      // the skin skips (the forearm hangs the hand off its own node).
      const nodes=[]
      asset.scene.traverse(o=>{if(/^Bip001/.test(o.name))nodes.push(o)})
      bridge=swingBridge({
        shadow:{bones:rookMesh.skeleton.bones,bind:rookMesh.skeleton.boneInverses},
        spider:{nodes,bind:mesh.skeleton.boneInverses,
          bindNames:mesh.skeleton.bones.map(b=>b.name)},
        root,feet,eyes,
      uniforms:{look:{value:new T.Vector4()},motion:{value:new T.Vector4()},
        recognition:{value:new T.Vector3()},flow:{value:new T.Vector3()},
        curlLag:{value:new T.Vector3()},damp:{value:new T.Vector2(-1e4,0)},
        time:{value:0}},
      })
    }
  }

  const wrists=[new T.Vector3(),new T.Vector3()]
  const animator=spiderAnimator({mixer,actions,available,pose:!!bridge})
  const pace={peak:0}
  let state=null

  function update(t,dt,speed,reset,action){
    const d=animator.update(dt,action,speed,reset)
    state=d.state
    // A web line is held by the swing family and the zip; the wall run hangs
    // by the fingers, not a fist, and the fist would rub the wall.
    const onWeb=state==='swing'||state==='swingStart'||state==='swingHead'
      ||state==='zip'
    handLayer.apply(dt,onWeb?'fist':'relaxed')
    // The swing bridge takes the bones while the pose states hold him, and
    // hands them back through the next state's fade (its weight eases at the
    // decision's own rate, so the hand-off carries no snap).
    if(bridge){
      const target=d.pose?1:0
      bridgeWeight+=(target-bridgeWeight)*(1-Math.exp(-(dt||.016)*4/(d.fade||.2)))
      if(bridgeWeight>.002)bridge.apply(t,dt,speed,reset,action,Math.min(1,bridgeWeight))
      else if(bridgeWeight>0){bridgeWeight=0;root.updateMatrixWorld(true)}
    }
    // The mixer has turned the bones; the sockets and the feet read after.
    root.updateMatrixWorld(true)
    for(let i=0;i<2;i++){
      feet[i].setFromMatrixPosition(feetBones[i].matrixWorld)
      wrists[i].setFromMatrixPosition(hands[i].matrixWorld)
    }
    eyes.setFromMatrixPosition(named('Bip001_Head').matrixWorld)
    // The steps: with the bridge standing, the rig's own gait writes the
    // contacts — the step side, a skid, a stunt — the same writes the sound
    // reads for every other character, so his footsteps are the game's, not
    // a clip timeline's. The pack-only fallback reads the playing loop's
    // phase, as it always did.
    if(bridge&&bridgeWeight>.5){
      feet.contact=bridge.feet.contact??0
      feet.act=bridge.feet.act??null
      feet.stroke=bridge.feet.stroke??0
      feet.stunt=bridge.feet.stunt
    }else{
      const playing=animator.playing
      const gait=playing&&(state==='walk'||state==='run')
      feet.contact=gait?(playing.time/playing.getClip().duration)%1<.5?1:-1:0
      feet.act=state==='stop'?'skid':null
      feet.stroke=0
    }
    pace.peak+=(Math.min(1,speed/topSpeed)-pace.peak)*(1-Math.exp(-(dt||.016)*9))
  }

  // What others drawn as Spider-Man share (crowd/actors.js): the suited
  // mesh, its rig, the hand sockets, the stage uniforms and the frame the
  // bones hang in. `bind` is each bone at rest in the character's own frame
  // — the mesh's bind world, which the light figures' retargeting reads —
  // and `figureFragment` adapts the suit's shader for those figures.
  function pattern(){
    root.updateMatrixWorld(true)
    const top=bones.find(b=>!b.parent?.isBone)
    const hang=root.matrixWorld.clone().invert().multiply(top.parent.matrixWorld)
    return {mesh,bones,bind:mesh.skeleton.boneInverses.map(i=>i.clone().invert()),
      base:mesh.skeleton.boneInverses,exits,uniforms,hang,
      cut:null,parts:null,accent:null,kind:'spider',clips,figureFragment:figureFragmentOf}
  }
  // A read-only probe for the animation work: ?spiderprobe=1 exposes what
  // the machine, the mixer and the bridge are doing, so the motion is
  // judged from numbers, not from a settled still. Ships read-only; the
  // page answers nothing without the flag in the address.
  if(typeof location!=='undefined'&&location.search.includes('spiderprobe')){
    window.__spider={
      root,
      bones:()=>bones.map(b=>b.name),
      info:()=>{root.updateMatrixWorld(true)
        const q=b=>{const t=named(b).quaternion
          return [+t.x.toFixed(3),+t.y.toFixed(3),+t.z.toFixed(3),+t.w.toFixed(3)]}
        return {state,playing:animator.playing?.getClip().name??null,
          clip:animator.clip,bridge:bridge?{weight:+bridgeWeight.toFixed(3),
            hip:bridge.hipPlace?[+bridge.hipPlace.x.toFixed(2),+bridge.hipPlace.y.toFixed(2)]:null}:null,
          pelvis:q('Bip001_Pelvis'),thighL:q('Bip001_L_Thigh'),
          armR:q('Bip001_R_UpperArm'),
          pelvisP:[+named('Bip001_Pelvis').position.x.toFixed(3),
            +named('Bip001_Pelvis').position.y.toFixed(3),
            +named('Bip001_Pelvis').position.z.toFixed(3)]}}
    }
  }

  // One suit: the wardrobe's colours have nothing to repaint. Dancing waits
  // for clips of its own.
  return {root,update,pattern,feet,eyes,wrists,action:null,limits:null,wallContacts:null,
    pace,cadence:null,
    get outfit(){return null},wear(){},
    toggleDance(){},playDance(){},flipDance(){return 0},
    get danceName(){return null},get dancing(){return false},get travel(){return 0}}
}
