import {makePlayer} from '../player/index.js'
import {isSpider,makeSpiderPlayer} from '../player/spider/index.js'
import {isNative,makeNativePlayer} from '../player/native/index.js'
import {away} from '../player/cut.js'
import {onSigns} from '../player/signs.js'
import {createMotor} from './motor.js'
import {createLens} from './camera.js'
import {createFiber} from './fiber.js'
import {hourWave} from './hour.js'
import {createRoutes} from './routes.js'
import {createGhost} from './ghost.js'
import {ends} from './dances.js'
import {canyon} from '../render/canyon.js'

export const beat=1/60

// `first` is who plays from the start, {id,asset,look}, when it is not Rook.
export function play(ctx,asset,first){
  const {scene,u,camera}=ctx
  // Each person is built once, when first chosen, and kept for a change back.
  // The rook slot plays Spider-Man when the model handed in carries his
  // native marker (player/spider/); the procedural character otherwise.
  const cast=new Map()
  // A pack the page cannot play must never reach the cutting table
  // (atelier.js): the table reads the game's own skeleton by name (`root`),
  // and a rig without it — say an older pack kept for its textures, or a
  // foreign model — died the whole boot there ("The scene could not load").
  // The city's own character stands in instead, the documented automatic
  // fallback, until the pack is rebuilt for the rig it claims.
  const playable=model=>{
    if(!model||isSpider(model)||isNative(model))return model
    const mesh=model.scene?.getObjectByProperty('isSkinnedMesh',true)
    return mesh?.skeleton?.bones?.some(b=>b.name==='root')?model:asset
  }
  const build=(id,model,look,sewn=null)=>{
    model=playable(model)
    // Spider-Man is rigged onto the game's own skeleton now
    // (scripts/spider-native.mjs), so the same procedural engine that moves
    // every other character moves him: makeSpiderPlayer builds the standard
    // surface on his suit mesh, look carries his height.
    if(!cast.has(id))cast.set(id,isSpider(model)?makeSpiderPlayer(model,u,look):
      isNative(model)?makeNativePlayer(model,u,look):makePlayer(model,u,look,sewn))
    return cast.get(id)
  }
  // The same, with the costly cutting done in a worker first (player/cut.js):
  // for others in the city, made while the game plays. Anyone chosen in the
  // meantime is built at once, as before, and kept.
  const others=new Set()
  const later=async(id,model,look)=>{
    if(!cast.has(id)){
      model=playable(model)
      // Spider-Man's rig is played, not cut: no worker patterns to sew.
      if(isSpider(model)||isNative(model))return build(id,model,look)
      const sewn=await away(model,id)
      if(!cast.has(id))others.add(id)
      return build(id,model,look,sewn)
    }
    return cast.get(id)
  }
  // Those built only for the others, let go when they are gone: out of the
  // GPU, and out of memory too but for Rook, whose model is the city's
  // own and cannot be cut again. Says who was let go, to be fetched again
  // if they are chosen.
  const textures=material=>new Set(Object.values(material?.uniforms??{}).map(u=>u?.value).filter(v=>v?.isTexture))
  function uncast(){
    const gone=[]
    for(const id of others){
      const made=cast.get(id)
      if(!made||made===actor)continue
      const body=made.root.getObjectByProperty('isSkinnedMesh',true)
      body?.geometry.dispose()
      if(id==='rook')continue
      others.delete(id)
      // Its paint, cloth and bones are its own; a texture the player is
      // drawn with too is left.
      const kept=textures(actor.root.getObjectByProperty('isSkinnedMesh',true)?.material)
      for(const texture of textures(body?.material))if(!kept.has(texture))texture.dispose()
      body?.skeleton.dispose()
      body?.customDepthMaterial?.dispose()
      body?.material.dispose()
      cast.delete(id)
      gone.push(id)
    }
    return gone
  }
  let playing=first?.id||'rook'
  let actor=build(playing,first?.asset||asset,first?.look)
  scene.add(actor.root)
  const motor=createMotor(ctx)
  ctx.actor=actor
  ctx.action=motor.action
  const lens=createLens(camera,motor,ctx)
  const fiber=createFiber(ctx)
  // The pose drivers aim the free run: the view yaw to steer by, and the
  // yaw of the nearest tall face to run at.
  if (typeof __TEST__!=='undefined' && __TEST__) {
    const probe=(globalThis.qa??={})
    probe.viewYaw=()=>lens.yaw
    // One sample of the airborne state, for the feel probes: what the
    // motor holds right now, and the pace the picture's marks would draw.
    probe.sample=()=>{
      const st=(a,b,x)=>{const t=Math.min(1,Math.max(0,(x-a)/(b-a)));return t*t*(3-2*t)}
      const a=motor.action,v=a.velocity
      const speed=v.length()
      const aloft=a.mode==='air'||a.mode==='jump'
      const diving=a.dive&&aloft&&v.y<-24
      const flying=aloft||a.mode==='swing'
      const pace=diving?st(speed,34,70):flying?.55*st(speed,50,76):0
      return {mode:a.mode,speed:+speed.toFixed(1),vy:+v.y.toFixed(1),
        dive:!!a.dive,aloft,flying,pace:+pace.toFixed(3),
        clearance:+(a.clearance??0).toFixed(1),tension:+(a.tension??0).toFixed(2),
        flow:+(a.flow??0).toFixed(2),age:+a.age.toFixed(2),
        releaseRise:+(a.releaseRise??0).toFixed(1),releaseQuality:+(a.releaseQuality??0).toFixed(2)}
    }
    probe.dumpShapes=(range=80)=>{
      const p=motor.position
      const geo=motor.geo
      const shapes=geo.query(p.x-range,p.z-range,p.x+range,p.z+range,[],
        Math.max(0,p.y-420),p.y+50)||[]
      return shapes.map(s=>({x:s.x,z:s.z,h:s.h,y:s.y,tag:s.tag,w:s.w,d:s.d,dist:+Math.hypot(s.x-p.x,s.z-p.z).toFixed(1)}))
        .sort((a,b)=>a.dist-b.dist)
    }
    probe.aimAtNearest=(range=70)=>{
      const p=motor.position
      const geo=motor.geo
      // The neighbours stand far below the crown; the window must reach
      // down to the street or the query returns nothing.
      const shapes=geo.query(p.x-range,p.z-range,p.x+range,p.z+range,[],
        Math.max(0,p.y-420),p.y+50)||[]
      let best=null,bestD=1e9
      for(const s of shapes){
        if(!s.h||s.h<50||s.dynamic)continue
        if(s.tag!=='building'&&s.tag!=='bridgewall')continue
        // The burst flies level: only a face that rises to near the
        // crown can be met at all.
        if((s.y??0)+s.h<p.y-90)continue
        const d=Math.hypot(s.x-p.x,s.z-p.z)
        if(d>2&&d<bestD){bestD=d;best=s}
      }
      return best?{yaw:Math.atan2(best.x-p.x,best.z-p.z),dist:bestD,h:best.h}:null
    }
  }
  // The city's race, or a course a player made in its place (course below).
  const own=createRoutes(ctx)
  let routes=own
  // The ghost: whoever a replay brings to race against, drawn with the
  // player's own pen (game/ghost.js), on the run's own clock.
  const ghost=createGhost({scene,u,make:()=>build('ghost-rig',first?.asset||asset,first?.look),
    outfit:()=>actor.outfit,routes:()=>routes})
  const shade=canyon(ctx.towers??ctx.shapes,ctx.canyon)
  const standoff=onSigns(ctx)
  const state={paused:false,paint:true,night:false,summit:false}
  let frame=0,t=0,twilight=0,origin=0
  // The hour's switch (the Print page's Hour mode — render/look.js
  // carries the modes on the gains the switches land on): on, the dusk
  // walks its round (game/hour.js); off, the stock target state.night
  // holds, exactly as it always has.
  const hourOn=()=>ctx.look?.gain?.hour>.001

  function animate(first=false){
    const p=motor.position
    const wind=.50+Math.sin(t*.97+.052*p.x)*.13+Math.cos(t*1.59+.037*p.z)*.09
    u.time.value=t
    u.wind.value=Math.min(1,wind+.28*lens.flight+.118*Math.sin(2.19*t))
    u.focus.value=lens.focus
    u.vision.value=lens.flight
    const key=shade(p,motor.velocity,first?0:beat)
    const phase=twilight*twilight*(3-2*twilight)
    u.dusk.value=phase
    u.night.value=phase+(1-phase)*key
    actor.root.rotation.y=motor.yaw
    // The solids the drawn figure may not enter, as the motor sees them now.
    motor.limits.gather(p)
    actor.limits=motor.limits
    // Swing styles are picked from the anchor, so that others see these ones.
    motor.action.shared=true
    actor.update(t,first?0:beat,motor.runSpeed,first,motor.action)
    if(!first&&Math.abs(p.y)<3.1&&actor.feet.contact)
      ctx.footfall?.(actor.feet,Math.min(1.,.3+motor.runSpeed*.113),t)
    fiber.step(t,first?0:beat,motor,actor,camera)
  }

  function reset({position,heading,view,start=0,scoreTime=start}={}){
    state.summit=false
    t=origin=start
    ctx.scoreOffset=scoreTime-start
    ctx.cut?.()
    frame=0
    // The hour on its own round (game/hour.js) rides the game clock: a
    // reset restarts it with the run, so a course keeps its own evening.
    twilight=hourOn()?hourWave(t):+state.night
    routes.reset()
    motor.reset(position,heading,start)
    actor.root.position.copy(motor.position).add(standoff(motor.position,motor.action,0))
    lens.reset(view)
    fiber.reset()
    animate(true)
  }

  function step(input,look){
    if(state.paused)return
    t=origin+(++frame)*beat
    lens.look(look)
    if(look?.locked)input.locked=true
    // Dancing: any move, jump or swing ends it; the glide moves her back.
    if(actor.dancing){
      if(ends(input))actor.toggleDance()
      else {
        // On the spot while a race waits or runs: no dance moves her there.
        if(routes.state==='idle')input.glide=actor.travel
        // After each spin she faces the way she came: the next glide goes back.
        motor.yaw+=actor.flipDance()
      }
    }
    motor.step(t,beat,input,lens.yaw,lens.pitch)
    // A thrown corner swing asks the view to come round with it.
    if(motor.action.swivel)lens.look({dx:motor.action.swivel,locked:look?.locked})
    // Climbing the face of an awning can carry the body well away
    // from the wall. The view and the rig must share that displacement.
    actor.root.position.copy(motor.position).add(standoff(motor.position,motor.action,beat))
    lens.update(beat,input,actor.root.position,routes.target)
    routes.step(t,beat,motor,input)
    ghost.step(t,beat)
    // The hour: on, the dusk walks its round (game/hour.js — a pure wave
    // of the game clock, so the same t draws the same evening); off, the
    // stock ramp to where state.night says, byte for byte as it ran.
    if(hourOn())twilight=hourWave(t)
    else twilight+=Math.min(beat,Math.max(-beat,+state.night-twilight))
    animate()
  }

  function listen(){
    const {x,y,z}=motor.position
    const {mode,age,hand,tension,impact}=motor.action
    return {t,scoreTime:t+ctx.scoreOffset,x,y,z,yaw:lens.yaw,wind:u.wind.value,foot:actor.feet.contact,
      paused:state.paused,speed:mode==='ground'||mode==='land'||mode==='swim'?motor.runSpeed:motor.velocity.length(),
      mode,age,hand,tension,impact,vy:motor.velocity.y,act:actor.feet.act,peak:actor.pace.peak,
      corners:(motor.action.cornerLeft?1:0)|(motor.action.cornerRight?2:0),
      water:motor.action.water,splash:motor.action.splash,
      immersion:motor.action.immersion,splashAge:motor.action.splashAge,stroke:actor.feet.stroke??0,
      crossing:ctx.crossing===true,borough:ctx.borough===true,placed:ctx.placedSounds!==false,
      mark:routes.mark}
  }

  function render(dt,hide=false){
    u.paint.value=+state.paint
    routes.draw(camera,{paused:state.paused,hide})
    ctx.render(t,dt,motor.position,actor)
    routes.painted(dt,ctx.canvas)
  }

  // The race starts from the summit: the clock starts on leaving the roof.
  function summit(){
    // Look out toward the river, down at the first sphere. Keep Rook
    // aligned with forward input.
    const yaw=ctx.summit?.yaw??0
    reset({position:ctx.summit?.position??[94,460,294],heading:Math.PI+yaw,start:t,
      view:{yaw,pitch:.85,zoom:6.10}})
    state.summit=true
  }

  // Someone else takes the same place, pose and outfit. Without a model,
  // Rook from the scene pack.
  function swap(id,model,look){
    const next=build(id,model||asset,look)
    if(next===actor)return next
    // The one who leaves stops dancing, so they do not resume on return.
    if(actor.dancing)actor.toggleDance()
    next.root.position.copy(actor.root.position)
    next.root.rotation.copy(actor.root.rotation)
    next.wear(actor.outfit)
    scene.remove(actor.root)
    scene.add(next.root)
    actor=ctx.actor=next
    playing=id
    // The offline capture build measures whoever plays.
    if(typeof __CAPTURE__!=='undefined'&&__CAPTURE__)globalThis.rook=next
    animate(true)
    return next
  }

  // Race a course a player made (courses/) in place of the city's, or with
  // none the city's again. `race` and what the game reports stay the city's.
  function course(other){
    if((other||own)===routes)return
    routes.draw(camera,{hide:true})
    routes=other||own
  }

  reset()
  // A person built as the player is, without playing them: for others
  // drawn as the game's own character. The same one when they do play.
  const castOf=(id,model,look)=>build(id,model||asset,look)
  return {lens,get actor(){return actor},get playing(){return playing},swap,cast:castOf,castLater:later,uncast,motor,step,render,reset,summit,state,listen,race:own,web:fiber.dye,
    course,get routes(){return routes},get t(){return t},get challengeOn(){return own.active},get finished(){return own.finished}}
}
