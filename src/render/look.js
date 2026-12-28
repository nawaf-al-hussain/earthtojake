import {Vector2,Vector3,Vector4,MathUtils,CustomBlending,AddEquation,OneFactor,DstAlphaFactor,
  SrcAlphaFactor,OneMinusSrcAlphaFactor} from 'three'

const {smoothstep,clamp}=MathUtils

// Every printed effect has one gain. A level is a preset of all of them,
// so a slow machine can shed the print before it sheds resolution.
//   screen  dots on half-lit and lamplit surfaces    hatch  lines in shadow
//   ink     contour and crease lines                  plates colour layers out of register
//   ghost   doubled plates on fast motion             group  tone families, warm light, violet shade
//   rim     hot edge of a cast shadow, lit corners    glass  sky mirrored in dark panes
//   rooms   varied lamp colours behind windows        layers stepped haze between skylines
//   glow    screened halo of lamps and signs          flourish  bursts, speed lines, impact panels
//   grain   film grain over the picture               vignette the dark corners
//   air     the figure's own ink, at speed and after dark
//   stroke  the wet strokes and smear the street takes at speed
//   echo    the red and blue impressions that trail the figure
// The tone groups and the layered air are off at every level: they lift
// the shade into a pale violet and veil the far city, and the evening
// loses its dark canyons and its contrast. look.set() can still raise them.
// The strokes run at every level — they always have — and the echoes
// stand at zero on the bare tier, as gesture.js has always shed them
// there: with every switch on, every level draws exactly as it did
// before the Print page existed.
// Every gain is the player's to drop as well: the menu's Print page
// (game/input/print.js) keeps one switch per effect in this browser and
// hands the state to look.stock(), re-applied here over every level and
// shed scale. A switch left on is the preset's own strength; off, the
// gain is zero whatever the level. Seven of the page's effects are modes,
// not strengths — noir, the whole picture in black and white, and the
// letterbox bars cut with it, the three suit grades beside them, venom,
// 2099 and symbiote, the finished picture recoloured to a suit's own
// light, and above them the city's own hour and weather: the hour, the
// evening walking its round from dusk into night and back (game/hour.js,
// play.js carries it on the twilight the whole city already reads), and
// the rain, the shower look.js breathes onto the weather uniform for the
// finish pass's falling strokes and the roadGlaze's slick streets — and
// no preset holds any: a switch turned on carries one at full strength
// at every level (they cost a handful of sums, nothing to shed), and
// off, zero, the presets alone.
export const levels=[
  {screen:0,hatch:0,ink:.6,plates:.7,ghost:0,group:0,rim:.6,glass:1,rooms:1,layers:0,glow:0,flourish:0,grain:0,vignette:0,air:0,stroke:1,echo:0,noir:0,bars:0,venom:0,neon:0,symbiote:0,hour:0,rain:0},
  {screen:.8,hatch:.8,ink:1,plates:1,ghost:.7,group:0,rim:1,glass:1,rooms:1,layers:0,glow:.7,flourish:1,grain:1,vignette:1,air:1,stroke:1,echo:1,noir:0,bars:0,venom:0,neon:0,symbiote:0,hour:0,rain:0},
  {screen:1,hatch:1,ink:1,plates:1,ghost:1,group:0,rim:1,glass:1,rooms:1,layers:0,glow:1,flourish:1,grain:1,vignette:1,air:1,stroke:1,echo:1,noir:0,bars:0,venom:0,neon:0,symbiote:0,hour:0,rain:0}
]
// Distance between dots as a fraction of the picture height.
const pitch=1/96
const kinds={burst:0,lines:1,impact:2}
// How strongly a run at its peak draws the speed lines.
const PEAK=.8

export function look(ctx){
  const {u,camera}=ctx
  const gain={...levels[2]}
  const tone=u.tone={value:new Vector4()}
  const grade=u.grade={value:new Vector4()}
  const press=u.press={value:new Vector4()}
  const extra=u.extra={value:new Vector4()}
  // The motion family's gains, on their own uniform: the strokes and
  // smear the street takes at speed (x) and the red and blue impressions
  // trailing the figure (y). The menu's Print page switches both.
  const trace=u.trace={value:new Vector2()}
  // Noir's own uniform (finish.frag): the amount (x), the letterbox's bar
  // (y), the grain's seed (z) and the projector's flicker (w). The seed
  // steps at the projector's shutter, twenty-four times a second, and the
  // flicker is drawn here on the CPU, where it can be irregular without an
  // unbounded time inside a shader hash. A player who asks the browser for
  // reduced motion holds both still: the seed stands, the lamp holds.
  const noir=u.noir={value:new Vector4()}
  // The suit grades' own uniform (finish.frag): the venom charge (x),
  // Spider-2099 (y) and the symbiote (z), one switch each, the fourth
  // channel spare. A grade is a still read of the finished picture — no
  // clock of its own, nothing to hold under a reduced-motion request —
  // and it rides no preset: the modes map below carries it whole.
  const suit=u.suit={value:new Vector4()}
  // The weather's own uniform (render/index.js made it; wash.frag and
  // finish.frag read it): the shower's amount (x), its fall clock (y,
  // held under a reduced-motion request, as noir's seed is), the gust's
  // breath (z), w spare. The roadGlaze (world/street/rain.js) and the
  // finish pass's falling strokes (finish.frag) both read it.
  const weather=u.weather??={value:new Vector4()}
  const still=typeof matchMedia==='function'&&matchMedia('(prefers-reduced-motion: reduce)').matches
  let shutter=-1,seed=0,throb=-1,exposure=1
  // The shower's own clock: the amount eased toward the switch (in over
  // about two seconds, out under one — weather arrives and lifts), the
  // fall walked frame by frame and held by the reduced-motion request,
  // and the gust's breath read off the clock itself, so nothing here is
  // random and a replay draws the shower it drew.
  let rainEnv=0,rainFall=0
  function noirClock(t){
    if(gain.noir<=.001){noir.value.set(0,0,0,0);return}
    if(!still){
      const frame=Math.floor(t*24)
      if(frame!==shutter){shutter=frame;seed=(seed+1)&63}
      const beat=Math.floor(t*16)
      if(beat!==throb){throb=beat
        const dip=Math.random()<.04?-.03:0
        exposure=1+(Math.random()-.5)*.024+.008*Math.sin(t*7.3)*Math.sin(t*2.1)+dip}
    }else exposure=1
    // The bars are the gate a 2.39:1 print cuts out of this screen's own
    // shape: half the height a wider picture would leave over, nothing
    // where the screen is already that wide.
    const bars=gain.bars>.001?Math.max(0,Math.min(.5,(1-(camera.aspect||1.7778)/2.39)*.5)):0
    noir.value.set(1,bars,seed,exposure)
  }
  // The gain of the layered air, and the hour without the shade of a canyon.
  const mist=u.mist={value:new Vector2()}
  // Screen position, age from 0 to 1 and strength of each flourish.
  const burst=u.burst={value:new Vector4(.5,.5,1,0)}
  const dash=u.dash={value:new Vector4(.5,.5,0,0)}
  const panel=u.panel={value:new Vector4(.5,.5,1,0)}
  const marks=[burst,dash,panel].map((uniform,i)=>({uniform,at:new Vector3(),start:-10,life:[.3,.2,.34][i],power:0}))
  const point=new Vector3()
  let level=2,hold=0,armed=false,holding=false,was='ground',fall=0,sweep=0,auto=true

  let chosen=2,ceiling=2
  // The player's per-effect switches (game/input/print.js), or none. On a
  // level change the preset lands first, then the switches: on, the
  // preset's own value — full strength for a mode, which no preset holds —
  // off, zero. So a switch survives every Graphics
  // cycle and every shed scale, and nothing the presets do can turn one
  // back on.
  let stock=null
  const modes={noir:1,bars:1,venom:1,neon:1,symbiote:1,hour:1,rain:1}
  function quality(n){
    chosen=clamp(Math.round(n),0,levels.length-1)
    level=Math.min(chosen,ceiling)
    Object.assign(gain,levels[level])
    if(stock)for(const name in stock)gain[name]=stock[name]?(modes[name]??levels[level][name]):0
    return level
  }
  // The frame clock shrinks the picture when a machine falls behind.
  // The print goes with it: screens and doubled plates first, then the
  // halos and accents. scale is the side of the picture as a share of
  // its full size. The print returns once the picture has grown back.
  function fit(scale){
    const next=scale<.7?0:scale<.8?Math.min(ceiling,1):scale<.88?1:scale<.96?Math.max(ceiling,1):2
    if(next===ceiling)return
    ceiling=next
    quality(chosen)
  }
  function place(mark){
    point.copy(mark.at).project(camera)
    const behind=point.z>1
    mark.uniform.value.x=behind?.5:point.x*.5+.5
    mark.uniform.value.y=behind?.5:point.y*.5+.5
  }
  // ctx.flourish(kind,position,strength) draws one accent over the picture.
  //   'burst'   a jagged star at a point, 0.3 s: a catch, a pickup, a gate
  //   'lines'   short speed strokes thrown out from a point, clear of the
  //             middle of the view, 0.2 s after the last call: call it
  //             every frame while the rush lasts
  //   'impact'  wedges and a ground ring from a point, 0.34 s. Above 0.6
  //             the picture also holds for a twentieth of a second
  // position is a Vector3 in the world and is followed as the view moves,
  // or nothing for the middle of the view. strength runs from 0 to 1.5.
  // A new call of the same kind replaces the one in flight. Nothing is
  // allocated and nothing is drawn while no accent is live.
  function flourish(kind,position,strength=1){
    const mark=marks[kinds[kind]]
    if(!mark||!(strength>0)||gain.flourish<=0)return
    if(position)mark.at.copy(position)
    else camera.getWorldDirection(mark.at).multiplyScalar(30).add(camera.position)
    mark.start=u.time.value
    mark.power=Math.min(1.5,strength)
    if(kind==='impact'&&strength>.6){
      hold=strength>1?.05:.034
      armed=true
    }
  }
  // The player's own moments need no call. A swing caught at speed
  // bursts at its anchor, a steep dive draws lines toward where it is
  // heading and a hard landing strikes at the feet. look.auto(false)
  // leaves all three to the caller.
  function watch(dt){
    const a=ctx.action
    if(!auto||!a||!ctx.actor)return
    const p=ctx.actor.root.position
    const speed=a.velocity.length()
    if(a.mode==='swing'&&was!=='swing'&&fall>26)
      flourish('burst',a.anchor||p,smoothstep(fall,26,58)*.75+.35)
    if(a.mode==='land'&&was!=='land'&&a.impact>19)
      flourish('impact',p,smoothstep(a.impact,19,44)*.9+.3)
    const aloft=a.mode==='air'||a.mode==='jump'
    const diving=a.dive&&aloft&&a.velocity.y<-24
    const flying=aloft||a.mode==='swing'
    // A dive draws them in full. Any flight or swing at racing pace
    // draws them fainter, and slower than that draws none. A run at its
    // peak draws them at any pace, stronger than pace alone does.
    const pace=diving?smoothstep(speed,34,70):flying?.55*smoothstep(speed,50,76):0
    const rush=Math.max(pace,flying&&speed>12?PEAK*(ctx.actor.pace?.peak??0):0)
    sweep+=(rush-sweep)*(1-Math.exp(-dt*(rush>sweep?5:9)))
    if(sweep>.02){
      const mark=marks[1]
      mark.at.copy(a.velocity).normalize().multiplyScalar(60).add(camera.position)
      mark.start=u.time.value
      mark.power=sweep
    }
    was=a.mode
    fall=a.mode==='swing'?0:Math.max(0,-a.velocity.y)*.6+speed*.4
  }
  ctx.tick((t,dt)=>{
    const paint=u.paint.value
    // Draw the frame of the impact first, then hold it. The flourishes
    // wait with the picture. The hold is measured in time, so a slow
    // screen holds fewer frames.
    holding=dt>0&&hold>dt*.6&&!armed
    if(holding){
      hold-=dt
      for(const mark of marks)mark.start+=dt
      return
    }
    if(!armed)hold=0
    armed=false
    if(dt>0)watch(dt)
    const fov=2*Math.tan(camera.fov*Math.PI/360)
    tone.value.set(gain.screen*paint,gain.hatch*paint,fov*pitch,gain.rooms*paint)
    grade.value.set(gain.group*paint,gain.rim*paint,gain.glass*paint,gain.layers*paint)
    press.value.set(gain.ink,gain.plates,gain.ghost,gain.glow)
    // The picture's own extras: the flourishes' gain, then the three
    // switches this file carries for the printed pass (finish.frag) and
    // the figure's ink (player/edge.js) — grain, vignette, airborne ink.
    extra.value.set(gain.flourish*paint,gain.grain,gain.vignette,gain.air)
    trace.value.set(gain.stroke,gain.echo)
    suit.value.set(gain.venom,gain.neon,gain.symbiote,0)
    // The weather: the amount eased toward the switch and breathing with
    // a slow gust (a shower arrives, thickens, lifts — never a step), the
    // fall clock walked frame by frame and held where a reduced-motion
    // request stands, the gust's own breath on z for the shaders that
    // want a second hand on it. Off and settled, all zeros: the streets
    // and the picture as they always were.
    const raining=gain.rain>.001
    rainEnv+=((raining?1:0)-rainEnv)*(1-Math.exp(-(raining?.55:1.7)*(dt>0?dt:0)))
    // The fall walks while the shower stands or is still lifting out;
    // settled, the whole uniform holds its zeros, the streets and the
    // picture exactly as they were before the switch was ever on.
    if(dt>0&&!still&&(raining||rainEnv>.0005))rainFall+=dt
    if(rainEnv>.0005){
      const gust=.62+.38*(.5+.5*Math.sin(t*1.31+Math.sin(t*.47)*1.7))
      weather.value.set(rainEnv*gust,rainFall,gust,0)
    }else{
      rainEnv=0
      weather.value.set(0,0,0,0)
    }
    mist.value.set(gain.layers*paint,u.dusk?.value??0)
    noirClock(t)
    for(const mark of marks){
      const age=(t-mark.start)/mark.life
      const live=age>=0&&age<1
      mark.uniform.value.z=live?age:1
      mark.uniform.value.w=live?mark.power*gain.flourish*paint:0
      if(live)place(mark)
    }
  })
  // ctx.beam(material) makes a material a shaft of light for the picture:
  // a column, a ray, a gate of light drawn by any part of the game. Its
  // colour is added to what is behind it, and the picture knows where it
  // shines: the colour plates stay in register there, and none of it is
  // dragged into the strokes of a wall going by. The shader writes the
  // light already multiplied by its strength, with that strength, from
  // 0 to 1, as alpha. No line is inked round it: it writes no depth.
  function beam(material){
    return Object.assign(material,{transparent:true,depthWrite:false,blending:CustomBlending,blendEquation:AddEquation,
      blendSrc:OneFactor,blendDst:OneFactor,blendSrcAlpha:DstAlphaFactor,blendDstAlpha:OneFactor})
  }
  // ctx.mark(material) is the same for a sign painted over the picture,
  // a ring to fly through or an arrow: it covers what is behind it by
  // its alpha as paint does, and the picture treats it as it treats a
  // shaft. The shader writes its colour and, as alpha, its cover.
  function sign(material){
    return Object.assign(beam(material),{blendSrc:SrcAlphaFactor,blendDst:OneMinusSrcAlphaFactor})
  }
  quality(ctx.low?1:2)
  ctx.flourish=flourish
  ctx.beam=beam
  ctx.mark=sign
  ctx.look={
    gain,levels,quality,fit,flourish,
    get level(){return level},
    set(name,value){if(name in gain)gain[name]=+value},
    // The menu's Print page hands its whole state here: kept for every
    // level change after it, and applied at once (quality() below), so a
    // switch lands in the picture in the same frame. state() null clears
    // the switches and restores the presets alone.
    stock(state){stock=state?{...state}:null;return quality(chosen)},
    auto(on){auto=!!on},
    // A landing holds its drawing for two or three frames.
    held:()=>holding,
    // A reset or a teleport: drop the hold and every accent in flight.
    cut(){
      hold=0
      holding=armed=false
      was='ground'
      fall=sweep=0
      for(const mark of marks)mark.start=-10
    }
  }
  if(typeof __CAPTURE__!=='undefined'&&__CAPTURE__)globalThis.look=ctx.look
  return ctx.look
}
