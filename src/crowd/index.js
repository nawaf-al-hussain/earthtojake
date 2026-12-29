// Everyone else in the city: other players, who do nothing to the game.
// Loaded once play has begun (main.js), and never with ?crowd=off. It
// joins the city's room on this page's own server, sends this player's
// state RATE times a second while playing, and draws the others about a
// quarter of a second behind, moving between their updates as the game
// would have moved them (trace.js). A site says whether it has a crowd
// when asked plainly at /crowd, before anything here is built or fetched
// and before any socket is opened: without one the game plays as it would
// alone, at the cost of that one question. When a room goes away it is
// asked for again now and then.
//
// The nearest are the game's own character, in their own person and
// outfit, animated as the player is from what each is doing, with their
// lines drawn as the player's are (actors.js, strands.js). Everyone
// farther off is a light figure: the same person's mesh at its lightest,
// in the same outfit and under the same paint, posed from recorded frames
// (figure.js), one instanced draw a person and one for their lines, at the
// same cost whoever moves. No more than the nearest SHOWN are drawn at
// once, however full the room. A budget watches the frame rate and the
// crowd's own cost, and sheds characters, figures and lines well before
// the game's own quality governor would shed anything of the game's.
//
// A phone or a low-memory device (ctx.low) has little memory to spare and
// loses its graphics when it runs out, so there the others cost as near to
// nothing as they can. Nothing of them is made while the city loads, when
// such a device holds the most it ever will: they begin only once the city
// has settled (calm.js), their figures first, made and drawn before the
// room is joined. No one is drawn as a full character. Everyone is a light
// figure of the person this player plays, in their own outfit and with
// their own line and name: that person's mesh and paint are on the device
// already, so no one else's is fetched, built or held. As many are drawn
// as anywhere, a light figure costing a frame next to nothing, with fewer
// lines (LOW_STEP); the budget sheds them only when that makes the frames
// quicker, as most of what the crowd costs a phone is hearing everyone,
// which no step sheds (budget.js). The names have a smaller canvas, with
// room for those in sight (LOW_NAMES).
import {Frustum,Matrix4,Scene,Sphere,Vector3,WebGLRenderTarget} from 'three'
import {encodeUp,encodeName,encodeChatUp,readDown,blank,modeOf,moveOf,since,aloft,modes,moves,RATE,RENAMES,RENAME,OFF,AIR,SWING,WALL,
  VAULT,SWIM,JUMP,LAND,WALLRUN,HOIST,PAUSE,PAUSE_EVERY} from './wire.js'
import {trace,clear,push,read} from './trace.js'
import {mirrored} from './retarget.js'
import {lines} from './lines.js'
import {tags,fade as legible} from './tags.js'
import {looks} from '../game/look.js'
import {webs as ropeKinds} from '../game/fiber/webs.js'
import {poses} from './poses.js'
import {choose} from './choose.js'
import {budget} from './budget.js'
import {settled} from './calm.js'
import {sighted} from './sight.js'
import {seeker} from './rooms.js'
import {overlays as makeOverlays} from './overlays.js'
import {prefs} from './prefs.js'

// Each other player is drawn far enough behind their news to be drawn
// between two updates, not guessed past the newest: just over the longest
// the newest has lately had to last before the next came. At least DELAY ms,
// at most LATEST (those far off, sent once a second, and a little late).
// A longer wait is taken at once; a shorter one is come down to over a
// moment, EASE ms each ms, rather than leaping ahead.
//
// The fork runs the room at twenty updates a second (wire.js), so one
// update is 50 ms and its jitter is small; the floor is 130, which leaves
// room for a lost frame or two where upstream's 225 reserved for
// five-updates-a-second silence. For anyone the room sends more slowly
// (past the nearest NEAR, once a second), the measured gap lifts the wait
// exactly as upstream's does, and eases back down when the news steadies.
export const DELAY=130, LATEST=1400, EASE=.7
// News came `need` ms after the moment of the newest before it.
export function behind(slot,need){
  slot.need=need>slot.need?need:(slot.need+need)/2
  slot.want=Math.min(LATEST,Math.max(DELAY,slot.need+25))
  if(slot.want>slot.delay)slot.delay=slot.want
}
// A frame `ms` after the last: closer to their news, if they can be.
export function ease(slot,ms){
  if(slot.delay>slot.want)slot.delay=Math.max(slot.want,slot.delay-ms*EASE)
}
// Most others held at once.
const ROOM=320
// Most others drawn at once, as characters and light figures together:
// the nearest.
export const SHOWN=50
// The steps of the budget: figures drawn, lines drawn, how far, how far
// for someone swinging, and how many of the nearest are drawn as the
// game's own character. A character costs a frame many times what a
// light figure does, so the first steps give up characters and leave the
// room as full as it was; the room itself thins only after.
export const tiers=[
  {figures:50,lines:24,reach:400,swing:800,full:12},
  {figures:50,lines:24,reach:400,swing:800,full:8},
  {figures:50,lines:16,reach:400,swing:800,full:5},
  {figures:50,lines:16,reach:400,swing:800,full:3},
  {figures:40,lines:8,reach:300,swing:500,full:2},
  {figures:24,lines:4,reach:200,swing:200,full:1},
  {figures:8,lines:0,reach:120,swing:120,full:0},
  {figures:0,lines:0,reach:0,swing:0,full:0}
]
// The fullest step a phone or a low-memory device climbs to.
export const LOW_STEP=2
// The step anything but a phone or a low-memory device starts at: three
// full characters, as a desktop in a busy part of the city usually holds,
// rather than the fullest. It
// climbs from there as the frames allow (budget.js), so the first seconds
// of play, when the city and the others are still being made, stay light.
export const START_STEP=3
// At most this many full characters on a phone or a low-memory device,
// whatever the step: the one number to change for phones. None: each
// person drawn full is a second player's worth of mesh, paint and bones.
export const FULL_LOW=0
// The names a phone or a low-memory device has on its canvas at once, as
// cells across and down (tags.js): those in sight, and those lately in
// sight for LOW_NAMED ms after.
export const LOW_NAMES={cols:4,rows:20}
const LOW_NAMED=4000
// Full characters only within FULL_REACH metres, and only while they would
// stand FULL_TALL pixels tall on screen: smaller, the light figure shows
// as much.
const FULL_REACH=80, FULL_TALL=40
// At most FULL_ENTER others turn from a light figure into a full character
// in one frame; the rest follow over the next frames.
export const FULL_ENTER=2
// No one is drawn past FAR metres, but someone on a line is, to FAR_LINE
// metres: from afar, a line and a small shape are what show that the city
// is full of people. Figures stand at least SHAPE pixels tall on screen.
const FAR=400, FAR_LINE=800, SHAPE=24
// Nearer than this to the camera, or to the player, a light figure fades
// out. A full character does not: it is someone standing there, as solid
// as the player, until the camera is all but inside it (INSIDE metres).
// The fork's own (prefs.js `near`) keeps the player's side of it off by
// default: someone standing next to the player is someone standing there,
// not a shape to fade away — the camera's side stays either way.
const CLEAR_CAMERA=[1.6,4.5], CLEAR_PLAYER=[1.2,3.2], INSIDE=.7
// Most light figures holding a line drawn as a full character's is (the
// fork's own, prefs.js `webs`): the nearest first, one surface of their
// own (strands.js), the rest as the room's straight stroke.
const LIGHT_LINES=24
// A name is drawn from this far above someone's feet, in metres.
const HEAD=1.9
// Someone unheard for SILENT ms, or paused for as long as anyone is shown
// paused (wire.js), fades out over FADE ms and is gone.
export const SILENT=4000, FADE=500
// A pause heard at `now`, first or again, `s` saying how long it has been:
// they stay on show as long as it may.
export function hold(slot,s,now){
  slot.last=now
  slot.until=now+PAUSE-s.pausedFor*1000
}
// How much of someone is still shown at `now` as they leave: all of them
// while heard, and from the moment they are not, less and less until none.
export function going(slot,now){
  if(!slot.fading&&(now-slot.last>SILENT||slot.still&&now>slot.until))slot.fading=now
  return slot.fading?Math.max(0,1-(now-slot.fading)/FADE):1
}

const ropes=ropeKinds.map(w=>w.tint)

const smooth=(a,b,x)=>{const t=Math.min(1,Math.max(0,(x-a)/(b-a)));return t*t*(3-2*t)}

// The recorded poses, as frames x joints x 3, in metres. A swing is
// recorded with the line in the left hand: its frames follow again at the
// end, mirrored, for a line in the right.
export function decode(){
  const bytes=Uint8Array.from(atob(poses.data),c=>c.charCodeAt(0))
  const raw=new Int16Array(bytes.buffer)
  const J=poses.names.length,frames=raw.length/(J*3),swing=poses.clips.swing
  const joints=new Float32Array((frames+(swing?.n??0))*J*3)
  for(let i=0;i<raw.length;i++)joints[i]=raw[i]/1000
  for(let k=0;k<(swing?.n??0);k++)mirrored(joints,poses.names,swing.at+k,joints,frames+k)
  // `other` is added to a swing's frame for the one in the other hand.
  return {joints,names:poses.names,frames:frames+(swing?.n??0),other:swing?frames-swing.at:0,recorded:frames}
}

// `who`: this player on the leaderboard, {id, name}, or null (board.js).
// Whether this page's site has a crowd: "on" where it has, asked plainly
// at /crowd. A site that says anything else, or does not know the
// question, has none. One that cannot be reached is asked again, less and
// less often. It goes with the page's own cookies, as the socket does: a
// site behind a sign-in answers only a request that carries one.
// `once` asks only once, and takes no answer for no.
async function present(once=false){
  for(let wait=1500;;wait=Math.min(30000,wait*2)){
    try{
      const response=await fetch('/crowd',{credentials:'same-origin',cache:'no-store'})
      return response.ok&&(await response.text()).trim()==='on'
    }catch{}
    if(once)return false
    await new Promise(done=>setTimeout(done,wait*(.75+.5*Math.random())))
  }
}

// How much this device draws at most: the fullest step it climbs to and
// its full characters. For measuring: ?crowdtier=N holds one step whatever
// the frames do, and ?crowdfull=N the number of full characters.
function most(low){
  const search=new URLSearchParams(location.search)
  const pinned=/^[0-7]$/.test(search.get('crowdtier')??'')?Number(search.get('crowdtier')):null
  const pinnedFull=/^\d{1,2}$/.test(search.get('crowdfull')??'')?Number(search.get('crowdfull')):null
  const floor=low?LOW_STEP:0
  return {pinned,pinnedFull,floor,top:tiers[Math.min(floor,pinned??floor)],
    pool:pinnedFull??Math.min(tiers[0].full,low?FULL_LOW:Infinity)}
}

// A moment of the crowd's, on the browser's performance timeline, for
// whoever is looking: crowd:calm, crowd:joined, crowd:drawn,
// crowd:sight (every ten seconds), crowd:gone and crowd:left.
function moment(name,detail){
  try{performance.mark('crowd:'+name,{detail});performance.clearMarks('crowd:'+name)}catch{/* No timeline. */}
}

// Whether this tab is in the room, kept for the page after: one that finds
// it still in was not left as a page is left (its graphics were lost, or
// it died outright, as a phone kills a page out of memory without a word),
// and does not join again by itself (main.js). On a phone it is in from
// the moment the others begin to be made.
function mark(on){
  try{
    if(on)sessionStorage.setItem('swing-crowd','in')
    else sessionStorage.removeItem('swing-crowd')
  }catch{/* This page only. */}
}

// Resolves to the crowd, or to nothing on a site without one. `wanted()`
// false means multiplayer was turned off on the way: what is made so far
// is let go, the room is not joined, and nothing comes. `away()` is called
// if the crowd leaves of itself, as the frames say it must.
// `room`: a room of the city asked for by number (rooms.js), as by an
// invite, else null for the first with space; `told(text)` is given a
// line for the player when they land somewhere else than they asked.
export async function crowd({ctx,game,city,bots=null,look=()=>({}),paused=()=>false,perf=null,report=null,cast=null,
  who=()=>null,wanted=()=>true,away=null,room:invited=null,told:say=()=>{}}){
  if(!await present()||!wanted())return null
  const {scene,camera,renderer}=ctx
  const low=!!ctx.low
  // The fork's own switches (prefs.js): how the others show and play.
  const set=prefs()
  // The fullest step this device draws, and so the most of anything made.
  const {pinned,pinnedFull,floor,top,pool}=most(low)
  // On a phone, not before the city has settled: nothing below is made,
  // and no room is joined, until it has.
  if(low)await new Promise(begin=>{
    const gate=settled(),t0=performance.now()
    const wait=()=>{
      if(wanted()&&!gate.frame(performance.now(),ctx.island?.pending>0))return
      ctx.untick?.(wait)
      moment('calm',{ms:Math.round(performance.now()-t0)})
      begin()
    }
    ctx.tick(wait)
  })
  if(!wanted())return null
  // A phone whose page dies from here on, before the room or in it, does
  // not begin the others again by itself. Left as a page is left, it may.
  const left=()=>mark(false)
  if(low){mark(true);addEventListener('pagehide',left)}
  const quit=()=>{if(low){removeEventListener('pagehide',left);mark(false)}return null}
  const stances=decode(),joints=stances.joints,J=poses.names.length
  const hands=[poses.names.indexOf('hand_l'),poses.names.indexOf('hand_r')]
  const ropesDrawn=lines(ctx,Math.max(1,top.lines))
  // Compile the lines off the main thread where the browser can, before
  // they are drawn: only these, and into a target in the frame's own form
  // (render/finish.js), so the program made is the one it will use.
  const pass=new Scene(),target=ctx.stand?.()??new WebGLRenderTarget(1,1)
  pass.add(ropesDrawn.mesh)
  // The names over the others' heads (tags.js), compiled with the lines.
  const labels=low?tags(ctx,top.figures,undefined,undefined,LOW_NAMES):tags(ctx,SHOWN)
  labels.mesh.visible=true
  pass.add(labels.mesh)
  const active=renderer.getRenderTarget()
  let compiled
  ctx.act?.('others')
  try{
    renderer.setRenderTarget(target)
    compiled=renderer.compileAsync(pass,camera,scene)
  }finally{renderer.setRenderTarget(active)}
  // A driver that never reports the compile (some software renderers, and
  // one was seen in the wild) would hold the whole crowd here for good:
  // bound the wait and let the shaders compile on their first drawn frame.
  try{await Promise.race([compiled,new Promise(done=>setTimeout(done,10000))])}catch{}
  target.dispose()
  if(!wanted()){
    ropesDrawn.dispose();labels.dispose()
    return quit()
  }
  scene.add(ropesDrawn.mesh)
  labels.mesh.visible=false
  scene.add(labels.mesh)
  // Each person in the room, the first time they are heard, gets their
  // light figures and as many full characters as can ever be drawn at
  // once, made over a few frames and kept for the whole visit (actors.js).
  // With no full characters on a phone, everyone is drawn as one person:
  // the one this player plays as the others begin.
  const one=low&&!pool?Math.max(0,looks.person.indexOf(look().person)):-1
  let characters=null,webs=null,lightWeb=null,lightFree=[]
  if(cast){
    const loading=[import('./actors.js'),import('./strands.js')]
    const [{actors},lined]=await Promise.all(loading)
    if(!wanted()){
      scene.remove(ropesDrawn.mesh,labels.mesh);ropesDrawn.dispose();labels.dispose()
      return quit()
    }
    // The fork's own: light figures hold their lines on a surface of their
    // own (strands.js), the nearest LIGHT_LINES of them, so everyone's web
    // is drawn as the player's own is — not the room's straight stroke —
    // while the pref and the budget say so (prefs.js `webs`). Full
    // characters share the player's own surface, where there are any.
    if(lined){webs=pool>0?lined.strands(ctx,pool):null;lightWeb=lined.strands(ctx,LIGHT_LINES)}
    ctx.act?.('others')
    characters=actors({scene,cast,size:pool,renderer,camera,webs,stances,light:{ctx,most:low?top.figures:SHOWN},stand:ctx.stand})
    // On a phone, everyone's figures are made, compiled and first drawn
    // before anyone is heard, a piece a frame, rather than with the room
    // coming in.
    if(one>=0)await characters.made(one)
    if(!wanted()){
      characters.dispose()
      scene.remove(ropesDrawn.mesh,labels.mesh);ropesDrawn.dispose();labels.dispose();lightWeb.dispose()
      return quit()
    }
  }

  // ---- Others -------------------------------------------------------
  // Each slot holds what was heard of one other (trace.js), where they are
  // drawn this frame, and what they are doing as the game's animation
  // reads it of the player (`action`, as the motor's own).
  const slots=[],byId=new Map(),free=[]
  for(let i=0;i<ROOM;i++){
    slots.push({id:0,heard:trace(),ts:0,clock:0,offset:0,last:0,
      cx:0,cy:0,cz:0,x:0,y:0,z:0,vx:0,vy:0,vz:0,yaw:0,mode:0,age:0,hand:0,serial:0,dye:0,outfit:0,person:0,
      ax:0,ay:0,az:0,touchdown:Infinity,impact:0,quality:0,clearance:0,tension:0,dive:false,windup:false,wet:false,
      need:0,want:DELAY,delay:DELAY,
      move:0,moveAge:0,wall:0,paused:false,still:false,until:0,fading:0,frozen:false,heldT:0,heldClock:0,
      line:false,hold:0,phase:0,clip:-1,from:0,to:0,blend:1,mirror:1,frame:0,d2:0,fade:0,seen:false,
      full:false,actor:null,lweb:null,lbody:null,pace:0,rise:0,caught:-Infinity,catchSpeed:0,flip:0,
      anchors:[new Vector3(),new Vector3()],runWall:new Vector3(),facing:new Vector3(),
      action:{shared:true,mode:'ground',age:0,velocity:new Vector3(),speed:0,hand:0,anchor:null,tension:0,catchAge:Infinity,catchSpeed:0,
        impact:0,touchdown:Infinity,clearance:0,dive:false,windup:false,wetTouch:false,move:null,moveAge:0,hoist:null,
        holdDist:0,runWall:null,wall:null,releaseQuality:0,releaseRise:0,sample:null,grade:null,support:null,beam:null,water:null}})
    free.push(slots[i])
  }
  const live=[]
  const stats={down:0,up:0,messages:0,decode:0,frames:0,work:0,figures:0,lit:0,shapes:0,lines:0,farthest:0,tier:0,others:0,full:0,connected:false,
    long:0,tags:0,steps:[],since:performance.now()}
  if(report)globalThis.crowdStats=stats
  if(report&&characters)stats.characters=characters.stats

  // Where a slot is at local time r, as heard, into `was`.
  const was=blank()
  function take(id,s){
    let slot=byId.get(id)
    const now=performance.now()
    let again=false,need=-1
    if(!slot){
      slot=free.pop()
      if(!slot)return
      slot.id=id;clear(slot.heard);slot.cx=slot.cy=slot.cz=0;slot.clip=-1;slot.line=false;slot.hold=0;slot.seen=false
      slot.mode=0;slot.serial=0;slot.pace=slot.rise=slot.catchSpeed=0;slot.caught=-Infinity
      slot.clock=s.time;slot.offset=now-s.time;slot.phase=Math.random()
      slot.still=slot.frozen=false;slot.fading=0
      slot.need=0;slot.want=slot.delay=DELAY
      byId.set(id,slot)
      live.push(slot)
    }else{
      // Unwrap the sender's 16-bit clock; drop anything not newer. A pause
      // said again keeps them on show; anything after it, however long
      // after, begins them again from where they are held.
      const step=since(slot.ts,s.time)
      if(slot.still&&step)again=true
      else{
        if(step<=0){
          if(slot.still&&s.paused)hold(slot,s,now)
          return
        }
        need=now-slot.clock-slot.offset
        slot.clock+=step
      }
    }
    let r=now-slot.delay
    const had=read(slot.heard,r,was)
    const ox=was.x+slot.cx,oy=was.y+slot.cy,oz=was.z+slot.cz
    if(again){clear(slot.heard);slot.clock=s.time;slot.offset=now-s.time}
    else{
      // The sender's clock against ours: the quickest arrival sets it, and it
      // creeps later by a millisecond a second so a drifting clock is followed.
      const seen=now-slot.clock
      slot.offset=seen<slot.offset?seen:slot.offset+Math.min(5,(now-slot.last)/1000)
    }
    slot.ts=s.time
    slot.last=now
    slot.fading=0
    slot.still=s.paused
    if(s.paused)hold(slot,s,now)
    push(slot.heard,slot.clock+slot.offset,s)
    if(need>=0){behind(slot,need);r=now-slot.delay}
    slot.outfit=s.outfit;slot.person=one<0?s.person:one
    characters?.want(slot.person)
    // Whatever the new news moves, the figure glides there.
    if(had){
      read(slot.heard,r,was)
      const dx=ox-was.x,dy=oy-was.y,dz=oz-was.z
      if(dx*dx+dy*dy+dz*dz<40*40){slot.cx=dx;slot.cy=dy;slot.cz=dz}
      else slot.cx=slot.cy=slot.cz=0
    }
  }
  function drop(id){
    const slot=byId.get(id)
    if(!slot)return
    byId.delete(id)
    sight?.gone(id)
    if(slot.lweb){slot.lweb.reset();lightFree.push(slot.lweb);slot.lweb=null}
    slot.lbody=null
    characters?.free(slot);slot.full=false
    slot.id=0
    live.splice(live.indexOf(slot),1)
    free.push(slot)
  }

  // A line for a light figure (strands.js), kept for its slot: made once,
  // reset when its holder goes, the next holder takes it as it was.
  function heldWeb(s){
    if(!lightWeb)return null
    s.lbody??={wrists:[new Vector3(),new Vector3()],feet:[new Vector3(),new Vector3()],at:new Vector3()}
    return s.lweb=lightFree.pop()??lightWeb.make()
  }

  // ---- The room -----------------------------------------------------
  let socket=null,wait=1500,timer=0,stopped=false,me=0,sent=0
  // The room this page asks for and is in (rooms.js), and everyone heard
  // from in it, to count it.
  const seek=seeker(invited)
  const heard=new Set()
  // The names the room has approved, by id, kept until their player leaves
  // the room: someone out of sight for a while is still who they were.
  // Each is given to the labels as it comes and goes (tags.js).
  // A phone's canvas has cells only for those in sight (sight.js).
  const names=new Map()
  const sight=low?sighted(labels,names,LOW_NAMED):null

  // The fork's overlays over the room: locator chips, link chip, roster,
  // chat bubbles and the emote bar (overlays.js). `say` sends a line on
  // this page's socket and says whether it went; the room relays it to
  // everyone under its own budget (room.js chat()).
  const link={me:0,ping:null,ok:null,asked:0}
  const ui=makeOverlays({names,
    player:()=>game.motor.position,
    say(text){
      if(!socket||socket.readyState!==1)return false
      const bytes=encodeChatUp(text)
      if(!bytes)return false
      socket.send(bytes)
      return true
    },
    stat:link})
  const named=(id,text)=>sight?sight.named(id,text):labels.name(id,text)
  function hear(id,s){
    try{globalThis.__mpTake=(globalThis.__mpTake||0)+1;globalThis.__mpLive=live.length}catch{}
    const fresh=!byId.has(id)
    // Not someone paused for as long as anyone is shown paused.
    if(fresh&&s.paused&&s.pausedFor*1000>=PAUSE)return
    take(id,s)
    // Somewhere to be on the map before their first frame is drawn.
    const slot=fresh&&byId.get(id)
    if(slot){slot.x=s.x;slot.y=s.y;slot.z=s.z}
  }
  function unname(id){
    if(names.delete(id))named(id,null)
  }
  const handlers={
    onWelcome(id,room){
      me=id;link.me=id
      const said=seek.welcomed(room)
      if(said)say(said)
    },
    onState(id,s){heard.add(id);hear(id,s)},
    onGone(id){heard.delete(id);drop(id);unname(id);ui.gone(id)},
    onChat(id,text){if(id!==me)ui.bubble(id,text)},
    onName(id,text){
      // This player's own: only whether the room shows it.
      if(id===me){shown=!!text;return}
      if(!text)return unname(id)
      names.set(id,text)
      named(id,text)
    }}
  const scratch=blank()

  // This player's name on the leaderboard, if they have one, told to the
  // room on joining and again when it changes, with the key the room
  // checks it by (wire.js). The room takes only so many from a connection
  // (RENAMES, RENAME): one changed sooner waits here and goes when it may.
  // The room sends back the name it shows, and says nothing of one it
  // does not: a name it has not shown after a while is sent twice more,
  // in case its check could not be made the first time.
  let told='',asked='',shown=false,tries=0,credit=0,credited=0,teller=0,asker=0
  function tell(){
    clearTimeout(teller)
    if(!socket||socket.readyState!==1)return
    const racer=who()
    if(!racer||racer.name===told)return
    const now=performance.now()
    credit=Math.min(RENAMES,credit+(now-credited)/(RENAME*1.1))
    credited=now
    if(credit<1){teller=setTimeout(tell,(1-credit)*RENAME*1.1+50);return}
    const bytes=encodeName(racer.name,racer.id)
    if(!bytes)return
    credit--
    if(racer.name!==asked){asked=racer.name;tries=0}
    told=racer.name
    shown=false
    stats.up+=bytes.byteLength+6
    socket.send(bytes)
    clearTimeout(asker)
    if(tries<2)asker=setTimeout(()=>{
      if(shown)return
      tries++
      told=''
      tell()
    },30000*(tries+1))
  }
  function connect(){
    if(stopped)return
    const scheme=location.protocol==='https:'?'wss:':'ws:'
    let address=scheme+'//'+location.host+'/crowd?city='+encodeURIComponent(city)
    // The room this page asks for: an invite's room (rooms.js seeker), or
    // none and the first with space. The fork once read ?room=N here, but
    // upstream's own pages now spend that name on the city's memory budget
    // (main.js ctx.room); an invite link from the Multiplayer panel, named
    // in the fragment (#room=manhattan-2), is the way friends share a room.
    address+=seek.query()
    if(bots!==null)address+='&bots='+bots
    try{socket=new WebSocket(address)}catch{return retry()}
    socket.binaryType='arraybuffer'
    socket.onopen=()=>{
      wait=1500;stats.connected=true
      mark(true)
      moment('joined',{low,tier})
      told=asked='';shown=false;credit=RENAMES;credited=performance.now()
      tell()
    }
    socket.onmessage=e=>{
      if(!(e.data instanceof ArrayBuffer))return
      const t0=performance.now()
      stats.down+=e.data.byteLength+2
      stats.messages++
      if(!readDown(e.data,handlers,scratch))socket.close()
      stats.decode+=performance.now()-t0
    }
    socket.onclose=e=>{
      vacate()
      // The room is asked for again later, unless the server has turned
      // the crowd off (OFF): then not again on this page. A room asked for
      // that is full sends the page back to the room it was in, if any,
      // at once, else to the first with space; one that is not a room, to
      // the first with space.
      if(e.code===OFF)stopped=true
      const {said,now}=seek.closed(e.reason)
      if(said)say(said)
      if(!now)return retry()
      clearTimeout(timer)
      if(!stopped)timer=setTimeout(connect,150)
    }
    socket.onerror=()=>{}
  }
  // Out of the room: everyone fades with it.
  function vacate(){
    stats.connected=false
    socket=null
    heard.clear()
    for(const s of live.slice())drop(s.id)
    for(const id of [...names.keys()])unname(id)
    clearTimeout(teller);clearTimeout(asker)
  }
  // To another room of the city, by number, now: the player plays on as
  // they were, and the others of the room they left fade.
  function join(to){
    if(stopped||!seek.join(to))return
    clearTimeout(timer)
    const old=socket
    if(old){old.onclose=old.onmessage=old.onopen=null;old.close();vacate()}
    wait=1500
    connect()
  }
  function retry(){
    if(stopped)return
    clearTimeout(timer)
    timer=setTimeout(connect,wait*(.75+.5*Math.random()))
    wait=Math.min(30000,wait*2)
  }
  connect()

  // This player's state, while playing. Paused, or away from the page for
  // as long as it still runs, where they stopped, as of the last frame
  // drawn: said again about once a second, for PAUSE at most (wire.js).
  const mine=blank()
  let drew=0,held=0,heldSent=0
  function send(now){
    if(!socket||socket.readyState!==1)return
    if(paused()||document.hidden)return pause(now)
    held=0
    if(now-sent<1000/RATE-4)return
    sent=now
    fill(now)
    mine.paused=false
    put()
  }
  function pause(now){
    if(!held){
      held=heldSent=now
      // Just after the last update, so it is taken as news.
      fill(Math.max(drew||now,sent+1))
      mine.paused=true;mine.pausedFor=0
      return put()
    }
    if(now-held>=PAUSE||now-heldSent<PAUSE_EVERY-50)return
    heldSent=now
    mine.pausedFor=Math.floor((now-held)/1000)
    put()
  }
  // No frames are drawn while paused, nor while the page is hidden.
  const beat=setInterval(()=>{if(paused()||document.hidden)send(performance.now())},250)
  const hiding=()=>{if(document.hidden)send(performance.now())}
  document.addEventListener('visibilitychange',hiding)
  function put(){
    const bytes=encodeUp(mine)
    stats.up+=bytes.byteLength+6
    socket.send(bytes)
  }
  function fill(now){
    const m=game.motor,a=m.action
    mine.time=Math.round(now)&65535
    mine.x=m.position.x;mine.y=m.position.y;mine.z=m.position.z
    mine.vx=m.velocity.x;mine.vy=m.velocity.y;mine.vz=m.velocity.z
    mine.yaw=m.yaw;mine.mode=modeOf(a)
    // How this player looks, as places in the game's own lists.
    const l=look()
    mine.dye=Math.max(0,looks.rope.indexOf(l.rope));mine.outfit=Math.max(0,looks.outfit.indexOf(l.outfit))
    mine.person=Math.max(0,looks.person.indexOf(l.person))
    mine.hand=a.anchor?(a.hand===-1?2:1):0
    if(mine.hand){mine.ax=a.anchor.x-mine.x;mine.ay=a.anchor.y-mine.y;mine.az=a.anchor.z-mine.z}
    // How far into it, and what comes of it: what the animation is timed by.
    mine.age=a.age;mine.touchdown=a.touchdown??Infinity;mine.impact=a.impact;mine.clearance=a.clearance
    mine.tension=a.tension;mine.quality=a.releaseQuality
    mine.dive=!!a.dive;mine.windup=!!a.windup;mine.wet=!!a.wetTouch
    mine.move=moveOf(a)
    mine.moveAge=mine.move===HOIST?a.hoist:a.moveAge
    mine.wall=mine.move===WALLRUN&&a.runWall?Math.atan2(a.runWall.x,a.runWall.z):0
    if(mine.move===WALLRUN&&!a.runWall)mine.move=0
  }

  // ---- The budget ---------------------------------------------------
  // Which step is drawn, by how the frames are going (budget.js).
  const quality=ctx.quality
  const LOWEST=tiers.length-2
  function fullest(t){
    if(pinnedFull!==null)return pinnedFull
    return Math.min(tiers[t].full,low?FULL_LOW:Infinity)
  }
  // The next step that would draw less than this frame did, if any.
  function lighter(from){
    for(let t=from+1;t<=LOWEST;t++){
      const s=tiers[t]
      if(s.figures<stats.figures||s.lines<stats.lines||s.swing<stats.farthest||fullest(t)<stats.full)return t
    }
    return -1
  }
  // A crowd that slows the game even at its lightest leaves for the rest
  // of the page (budget.js): `away` lets the page know, and lets it go.
  const pace=budget({lowest:LOWEST,floor,from:low?floor:Math.max(floor,START_STEP),lighter,pinned,start:performance.now(),tried:low,none:tiers.length-1,
    gone:()=>{moment('gone',{notes:pace.notes.slice(-4)});setTimeout(()=>away?away():stop(true))}})
  let tier=pace.tier,level=quality?.level??0,lastFrame=0
  stats.steps=pace.notes
  quality?.on?.(()=>{
    // Only a step of the game's own detail counts, not its resolution
    // finding its level.
    if(quality.level>level){pace.shed(performance.now());tier=pace.tier}
    level=quality.level
  })

  // ---- Drawing --------------------------------------------------------
  const frustum=new Frustum(),view=new Matrix4(),ball=new Sphere(new Vector3(),2)
  const order=new Int32Array(ROOM),dist=new Float64Array(ROOM)
  const clipIds=Object.keys(poses.clips),clipOf=Object.values(poses.clips)
  const C=name=>clipIds.indexOf(name)
  const IDLE=C('idle'),WALK=C('walk'),RUN=C('run'),SWG=C('swing'),AIRC=C('air'),DIVEC=C('dive'),WALLC=C('wall'),LANDC=C('land'),SWIMC=C('swim')
  // A frame within a clip, as (frame a, frame b, mix).
  const pick=new Float64Array(3)
  function keyed(clip,value){
    const keys=clip.keys
    if(value<=keys[0]||keys.length===1){pick[0]=pick[1]=clip.at;pick[2]=0;return}
    for(let i=1;i<keys.length;i++)if(value<=keys[i]){
      pick[0]=clip.at+i-1;pick[1]=clip.at+i;pick[2]=(value-keys[i-1])/(keys[i]-keys[i-1]);return
    }
    pick[0]=pick[1]=clip.at+keys.length-1;pick[2]=0
  }
  function cycled(clip,phase){
    const f=(phase-Math.floor(phase))*clip.n,i=Math.floor(f)
    pick[0]=clip.at+i;pick[1]=clip.at+(i+1)%clip.n;pick[2]=f-i
  }
  // What a figure shows, from its state: the clip, and the frames to mix.
  function pose(s,dt,t){
    const speed=Math.hypot(s.vx,s.vz)
    let clip=IDLE
    if(s.mode===SWING&&s.line){
      clip=SWG
      const c=Math.cos(s.yaw),sn=Math.sin(s.yaw)
      const rx=s.ax-s.x,ry=s.ay-s.y,rz=s.az-s.z
      const forward=sn*rx+c*rz
      keyed(clipOf[SWG],Math.atan2(forward,Math.max(.01,ry)))
      // The line in the right hand: the mirrored frames.
      if(s.hand===2){pick[0]+=stances.other;pick[1]+=stances.other}
    }else if(s.mode===AIR&&s.dive&&DIVEC>=0){clip=DIVEC;keyed(clipOf[DIVEC],-s.vy)}
    else if(s.mode===AIR||s.mode===JUMP||s.mode===SWING||s.mode===VAULT||(s.mode===SWIM&&SWIMC<0)){clip=AIRC;keyed(clipOf[AIRC],-s.vy)}
    else if(s.mode===SWIM){clip=SWIMC;s.phase+=dt*.5;cycled(clipOf[SWIMC],s.phase)}
    else if(s.mode===WALL&&WALLC>=0){clip=WALLC;s.phase+=dt*(.6+Math.hypot(speed,s.vy)*.12);cycled(clipOf[WALLC],s.phase)}
    else if(s.mode===LAND&&LANDC>=0){clip=LANDC;keyed(clipOf[LANDC],0)}
    else if(speed>.7&&(RUN>=0||WALK>=0)){
      clip=speed>3.2&&RUN>=0||WALK<0?RUN:WALK
      s.phase+=dt*speed/clipOf[clip].stride
      cycled(clipOf[clip],s.phase)
    }else{clip=IDLE;cycled(clipOf[IDLE],t*.25+s.id*.13)}
    // A new clip mixes in from the frame shown before, over a moment.
    if(clip!==s.clip){
      if(s.clip>=0){s.from=s.frame;s.blend=0}else s.blend=1
      s.clip=clip
    }
    s.frame=pick[2]<.5?pick[0]:pick[1]
    if(s.blend<1){
      s.blend=Math.min(1,s.blend+dt/.15)
      pick[1]=pick[2]<.5?pick[0]:pick[1];pick[0]=s.from;pick[2]=s.blend
    }
  }

  const player=game.motor.position
  // How far faded in, at distance d: near the camera — and, where the pref
  // says so, near the player — and at the edge of the reach.
  function fadeOf(s,d,far,farLine){
    const near=set.near?1:smooth(CLEAR_PLAYER[0],CLEAR_PLAYER[1],Math.hypot(s.x-player.x,s.y+.9-player.y,s.z-player.z))
    return smooth(CLEAR_CAMERA[0],CLEAR_CAMERA[1],d)*near*
      (1-smooth(far*.85,far,d)+s.hold*(smooth(far*.85,far,d)-smooth(farLine*.85,farLine,d)))
  }
  // The nearest, as choose() reads them; and those drawn full now.
  const near=Array.from({length:40},()=>({d:0,a:0,full:false,ready:false,s:null}))
  const chosen=[],holders=[],none=[]
  // What a slot is doing, as the game's animation reads it of the player.
  function act(s,now){
    const a=s.action,mode=s.mode
    a.mode=modes[mode];a.age=s.age
    a.velocity.set(s.vx,s.vy,s.vz)
    a.hand=s.hand===1?1:s.hand===2?-1:0
    a.anchor=a.hand?s.anchors[s.flip]:null
    a.tension=s.tension
    a.catchAge=(now-s.caught)/1000;a.catchSpeed=s.catchSpeed
    a.impact=s.impact;a.touchdown=s.touchdown;a.clearance=s.clearance
    a.dive=s.dive;a.windup=s.windup;a.wetTouch=s.wet
    const hoist=s.move===HOIST
    a.move=hoist?null:moves[s.move];a.moveAge=s.moveAge
    a.hoist=hoist?s.moveAge:null
    a.runWall=s.move===WALLRUN?s.runWall.set(Math.sin(s.wall),0,Math.cos(s.wall)):null
    // The wall held to is the one faced.
    a.wall=mode===WALL||mode===VAULT?s.facing.set(-Math.sin(s.yaw),0,-Math.cos(s.yaw)):null
    a.releaseQuality=s.quality;a.releaseRise=s.rise
    a.speed=aloft(mode)?a.velocity.length():s.pace
    return a
  }
  // The characters' own clock, in seconds: it runs with the frames drawn.
  let last=0,clock=0,shownOnce=false,nextSight=Infinity
  ctx.tick(each)
  function each(t,dt,cam){
    const t0=performance.now()
    drew=t0
    send(t0)
    const step=last?Math.min(.1,(t0-last)/1000):0
    last=t0
    clock+=step
    const {figures:most,lines:mostLines,reach,swing}=tiers[tier]
    view.multiplyMatrices(cam.projectionMatrix,cam.matrixWorldInverse)
    frustum.setFromProjectionMatrix(view,cam.coordinateSystem,cam.reversedDepth)
    const ex=cam.position.x,ey=cam.position.y,ez=cam.position.z
    const fade=Math.exp(-step*5)
    for(let i=live.length-1;i>=0;i--)if(going(live[i],t0)<=0)drop(live[i].id)
    let n=0
    for(let i=0;i<live.length;i++){
      const s=live[i]
      const before=s.mode,line=s.serial
      ease(s,step*1000)
      read(s.heard,t0-s.delay,s)
      // Held where they paused, and as they were: their clocks stop too.
      if(s.paused&&!s.frozen){s.frozen=true;s.heldT=t;s.heldClock=clock}
      else if(!s.paused)s.frozen=false
      s.cx*=fade;s.cy*=fade;s.cz*=fade
      s.x+=s.cx;s.y+=s.cy;s.z+=s.cz
      const hand=s.hand,flat=Math.hypot(s.vx,s.vz)
      // A new line: its anchor is fixed from the first news of the catch,
      // and a hard catch out of a long fall is felt for a moment.
      if(s.serial!==line&&hand){
        s.flip^=1
        s.anchors[s.flip].set(s.ax,s.ay,s.az)
        const speed=Math.hypot(flat,s.vy)
        if(s.vy<-49&&speed>51&&t0-s.caught>680){s.caught=t0;s.catchSpeed=speed}
      }
      // How fast they rose as they let go; how fast they run.
      if(before===SWING&&s.mode!==SWING)s.rise=Math.max(0,s.vy)
      if(!aloft(s.mode)){s.pace=flat;s.rise=0}
      s.line=!!hand
      // Eases in and out with the line, for those seen only by it.
      s.hold+=((hand?1:0)-s.hold)*Math.min(1,step*4)
      s.d2=(s.x-ex)**2+(s.y-ey)**2+(s.z-ez)**2
      ball.center.set(s.x,s.y+.9,s.z)
      s.seen=frustum.intersectsSphere(ball)
      if(s.seen){dist[i]=s.d2;order[n++]=i}
    }
    // The fork's own (prefs.js `solid`): the others are solid to the
    // player, as the fork's city played before the upstream room arrived —
    // walk into someone and you are pushed out, a little at most each
    // frame, and never while the player holds a line, so the rope is not
    // fought. Those leaving, and those on another floor, are not.
    if(set.solid&&!game.motor.action?.anchor){
      for(const s of live){
        if(s.fading)continue
        const dy=player.y-s.y
        if(dy>1.9||dy<-1.9)continue
        const dx=player.x-s.x,dz=player.z-s.z,d=Math.hypot(dx,dz)
        if(d>=.62)continue
        const side=d<.05||!isFinite(dx/d),nx=side?1:dx/d,nz=side?0:dz/d
        const push=Math.min(.62-d,.45)
        player.x+=nx*push;player.z+=nz*push
      }
    }
    stats.others=live.length
    // Nearest first.
    const nearest=order.subarray(0,n)
    nearest.sort((a,b)=>dist[a]-dist[b])
    let figs=0,ropeCount=0,farthest=0,fulls=0,strands=0
    // How many of the nearest light figures may hold a real line this
    // frame: the fork's own budget, shed as the room's lines are.
    const lightCap=Math.max(0,Math.min(LIGHT_LINES,mostLines))
    const far=Math.min(reach,FAR),farLine=Math.min(swing,FAR_LINE)
    // Screen pixels a metre makes one metre away. A figure is never drawn
    // under SHAPE pixels tall.
    const focal=innerHeight*.5/Math.tan((cam.fov??60)*Math.PI/360)*(cam.zoom??1)
    // Which of the nearest are drawn as the game's own character.
    const fullMost=characters&&pool>0?fullest(tier):0
    const fullReach=Math.min(FULL_REACH,1.8*focal/FULL_TALL,far)
    for(const s of holders)s.full=false
    if(fullMost>0){
      let m=0
      for(let k=0;k<n&&m<near.length;k++){
        const s=live[nearest[k]],d=Math.sqrt(s.d2)
        if(d>=fullReach*1.2)break
        // Someone fading out does so as a light figure.
        if(s.fading)continue
        const o=near[m++]
        o.s=s;o.d=d;o.a=d>INSIDE?1:0;o.full=!!s.actor;o.ready=characters.ready(s.person)
      }
      choose(near,fullMost,fullReach,{count:m,enter:FULL_ENTER,into:chosen})
      for(let i=0;i<chosen.length;i++)near[chosen[i]].s.full=true
    }
    for(let i=holders.length-1;i>=0;i--)if(!holders[i].full){characters.free(holders[i]);holders.splice(i,1)}
    webs?.begin(cam)
    lightWeb?.begin(cam)
    const lights=characters?.lights??none
    for(const f of lights){f.count=0;f.uniforms.time.value=clock}
    sight?.sweep(t0)
    labels.begin()
    const ld=ropesDrawn.data,ls=ropesDrawn.stride
    const shown=low?top.figures:SHOWN
    for(let k=0;k<n&&figs+fulls<shown;k++){
      const s=live[nearest[k]]
      const d=Math.sqrt(s.d2)
      if(d>=farLine)break
      if(figs>=most&&!s.full){if(d>=fullReach*1.2)break;continue}
      // Past the figures' reach, only someone swinging, and only while a
      // line is left to draw them with.
      const beyond=d>=far
      if(beyond&&!(s.hold>.02&&ropeCount<mostLines))continue
      const tall=1.8*focal/Math.max(d,.1)
      const size=Math.min(4,Math.max(1,SHAPE/tall))
      if(s.full){
        act(s,t0)
        const actor=characters.place(s,s.paused?s.heldClock:clock,s.paused?0:step,tall,ropes[s.dye%6])
        if(actor){
          if(holders.indexOf(s)<0)holders.push(s)
          // Their own line now: the light figure's is let go.
          if(s.lweb){s.lweb.reset();lightFree.push(s.lweb);s.lweb=null}
          fulls++
          if(sight&&legible(tall)>0)sight.shown(s.id,t0)
          labels.put(s.id,s.x,s.y+HEAD,s.z,tall,1,s.paused)
          // What a light figure shows next begins from nothing.
          s.clip=-1
          continue
        }
        s.full=false
      }
      const a=fadeOf(s,d,far,farLine)*going(s,t0)
      if(a<=.02||figs>=most)continue
      // Their person's figures, once those are made.
      const light=characters?.figure(s.person)
      if(!light||light.count>=light.limit)continue
      if(s.paused)pose(s,0,s.heldT)
      else pose(s,step,t)
      const fd=light.data,o=light.count++*light.stride
      fd[o]=s.x;fd[o+1]=s.y;fd[o+2]=s.z;fd[o+3]=s.yaw
      fd[o+4]=pick[0];fd[o+5]=pick[1];fd[o+6]=pick[2];fd[o+7]=size
      fd[o+8]=Math.min(s.outfit,(light.outfits??looks.outfit.length)-1);fd[o+9]=a
      figs++;farthest=d
      // Their name, over the figure as drawn, faded by how far they are.
      if(sight&&legible(tall)>0)sight.shown(s.id,t0)
      labels.put(s.id,s.x,s.y+HEAD*size,s.z,tall,a,s.paused)
      if(s.line){
        // Their line, from the hand that holds it, as posed. The fork's
        // own (prefs.js `webs`): the nearest, on a surface of their own,
        // drawn as a full character's is — the player's own rendering.
        // The rest: the room's straight stroke (lines.js).
        const web=set.webs&&lightWeb&&strands<lightCap?(s.lweb??heldWeb(s)):null
        if(web){
          act(s,t0)
          const frame=pick[2]<.5?pick[0]:pick[1]
          const cy=Math.cos(s.yaw),sy=Math.sin(s.yaw)
          for(let i=0;i<2;i++){
            const j=(frame*J+hands[i])*3
            s.lbody.wrists[i].set(s.x+cy*joints[j]*size,s.y+joints[j+1]*size,s.z-sy*joints[j]*size+cy*joints[j+2]*size)
            s.lbody.feet[i].set(s.x,s.y,s.z)
          }
          web.step(s.paused?s.heldClock:clock,s.paused?0:step,s.lbody,
            s.lbody.at.set(s.x,s.y,s.z),s.action,s.yaw,ropes[s.dye%6],0,
            d<25?lightWeb.fine[1]:d<far*.5?lightWeb.fine[2]:lightWeb.fine[3])
          strands++
        }else if(ropeCount<mostLines){
          // From the hand that holds it, as posed.
          const frame=pick[2]<.5?pick[0]:pick[1]
          const j=(frame*J+hands[frame<stances.recorded?0:1])*3
          const hx=joints[j]*size,hy=joints[j+1]*size,hz=joints[j+2]*size
          const cy=Math.cos(s.yaw),sy=Math.sin(s.yaw)
          const q=ropeCount*ls,rope=ropes[s.dye%6]
          ld[q]=s.x+cy*hx+sy*hz;ld[q+1]=s.y+hy;ld[q+2]=s.z-sy*hx+cy*hz
          ld[q+3]=s.ax;ld[q+4]=s.ay;ld[q+5]=s.az
          ld[q+6]=rope[0];ld[q+7]=rope[1];ld[q+8]=rope[2];ld[q+9]=a
          ropeCount++
        }
      }
    }
    webs?.flush()
    lightWeb?.flush()
    for(const f of lights)f.commit()
    labels.flush()
    stats.tags=labels.count
    ropesDrawn.commit(ropeCount)
    stats.full=fulls
    stats.figures=figs;stats.lit=figs;stats.shapes=0;stats.lines=ropeCount
    stats.webs=strands
    stats.farthest=farthest
    // The fork's overlays read the same room the game just drew.
    try{ui.frame(t0,live,cam,socket!==null&&socket.readyState===1)}
    catch(err){console.error('mp overlays',err)}
    const work=performance.now()-t0
    stats.work+=work;stats.frames++
    if(perf)perf.frame.crowd=work
    if(lastFrame&&t0-lastFrame>50&&t0-lastFrame<250)stats.long++
    lastFrame=t0
    if(!shownOnce&&figs+fulls>0||t0>nextSight){
      moment(shownOnce?'sight':'drawn',{others:live.length,figures:figs,full:fulls,lines:ropeCount,tier,
        work:Math.round(stats.work/Math.max(1,stats.frames)*100)/100})
      shownOnce=true;nextSight=t0+10000
    }
    stats.tier=tier=pace.frame(t0,work)
  }

  if(report)import('./measure.js').then(m=>m.measure(ctx,game,stats,webs?[ropesDrawn.mesh,labels.mesh,webs.mesh]:[ropesDrawn.mesh,labels.mesh],
    characters&&(()=>characters.meshes)))
  const hide=()=>{stopped=true;socket?.close();mark(false)}
  addEventListener('pagehide',hide)
  removeEventListener('pagehide',left)
  // Leaves the room at once. Alone, as the graphics are lost: the tab is
  // still marked in, so the page that reloads does not join again. With
  // `all`, as the player turns multiplayer off, everything made is let go
  // too: off the scene, out of the GPU, and nothing more of it each frame.
  function stop(all=false){
    stopped=true;clearTimeout(timer);clearTimeout(teller);clearTimeout(asker);socket?.close()
    clearInterval(beat);document.removeEventListener('visibilitychange',hiding)
    removeEventListener('pagehide',hide)
    ui.stop()
    moment('left',{all})
    if(!all||ended)return
    ended=true
    mark(false)
    ctx.untick?.(each)
    for(const s of live.slice())drop(s.id)
    for(const id of [...names.keys()])unname(id)
    scene.remove(ropesDrawn.mesh,labels.mesh)
    ropesDrawn.dispose();labels.dispose();webs?.dispose();lightWeb?.dispose();characters?.dispose()
    if(globalThis.crowdStats===stats)delete globalThis.crowdStats
  }
  let ended=false
  return {stats,stop,join,
    // The room this page is in, for the Multiplayer panel: its city and
    // number, how many are in it, the names it has approved, and this
    // player's own if the room shows it. Null while it is in none.
    room(){
      if(seek.index===null||!socket)return null
      const racer=shown?who():null
      return {city,index:seek.index,people:heard.size+1,names:[...names.values()],me:racer?.name??null}
    },
    // The player's name on the leaderboard has changed: the room is told.
    rename:tell,
    // Where everyone in the room is, for the map: x and z of each into
    // `into`, as many as it holds. Returns how many.
    spots(into){
      const n=Math.min(live.length,into.length>>1)
      for(let i=0;i<n;i++){into[i*2]=live[i].x;into[i*2+1]=live[i].z}
      return n
    }}
}
