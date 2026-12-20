// Stand-in players for trying the crowd: each replays a flight recorded from
// the game's own movement (record.mjs, poses.mjs) and sends its state
// through the room like anyone else.
//
// Two ways to place them:
//
//   spread  Bots are dealt out over the flights in turn and spread along
//           each one, so two rarely fly the same stretch at once; the first
//           seconds of every flight, all from one roof, are skipped. At a
//           flight's end a bot leaves and comes back as a new player.
//
//   profile As players really are, from a profile of how long visits and
//           race attempts last and how much of play is racing (the server's
//           --profile). Everyone arrives on the summit, as players do. A
//           racer flies a recorded race from the start, and at the end of
//           each attempt starts again from the summit as the same player; a
//           free roamer flies a recorded wander. At the end of a visit the
//           player leaves and a new one arrives. A bot already there when
//           the room opens is placed as far into its visit and attempt as a
//           player seen at a random moment would be.
//
// A recorded flight holds, ten times a second, what the first crowd sent:
// place, velocity, heading, a mode, and the line. What the game's own
// character needs besides (how long into each thing the player is, when
// they will land, how hard they did) is worked out from the flight when it
// is first used; what cannot be (the moves, a well-timed release) is left
// out, so a bot never zips, skids or runs along a wall.
//
// A share of them carry a name, as players who have been on the leaderboard
// do: one of the game's own suggestions, sent to the room once for each new
// player and checked there like anyone's.
//
// With `pausing`, that share of them pause now and then, as a page does
// (wire.js): held where they are for PAUSES seconds, saying so about once a
// second for as long as a page would, then silent until they carry on.
import {writeState,blank,modes,GROUND,AIR,SWING,WALL,SWIM,JUMP,LAND,PAUSE,PAUSE_EVERY} from '../../src/crowd/wire.js'
import {suggest} from '../../src/game/routes/names.js'

// The share of stand-ins with a name.
export const NAMED=.6
// How long a pausing stand-in plays between pauses, and how long it stays
// paused, in seconds.
export const PLAYS=[15,90], PAUSES=[10,70]

// The modes as recorded: the fifth was a dive, which is now air with a flag.
const recorded=[GROUND,AIR,SWING,WALL,SWIM,AIR,JUMP,LAND]
const planted=m=>m===GROUND||m===LAND||m===SWIM||m===WALL
// Fields worked out for each row of a flight.
export const E=7
const MODE=0,DIVE=1,AGE=2,FALL=3,IMPACT=4,TENSION=5,ROOM=6

// What each row of a flight was in the middle of. The instant a mode began
// lies between two rows: where the body left or met something, it is where
// a steady fall from the row in the air meets the straight run of the row
// on the ground; anywhere else, half way.
export function enrich(track){
  const {dt,data}=track,n=data.length/12
  const out=new Float32Array(n*E)
  const mode=i=>recorded[data[i*12+7]]??GROUND
  const y=i=>data[i*12+1],vy=i=>data[i*12+4]
  let floor=Infinity
  for(let i=0;i<n;i++)floor=Math.min(floor,y(i))
  // When each row's mode began, in seconds from the flight's start, and how
  // fast the ground was met there.
  const began=new Float64Array(n),met=new Float64Array(n)
  let start=-10,hit=0
  for(let i=0;i<n;i++){
    const m=mode(i),was=i?mode(i-1):m
    const caught=i>0&&m===SWING&&was===SWING&&(data[i*12+8]!==data[i*12-4]||
      Math.hypot(data[i*12+9]-data[i*12-3],data[i*12+10]-data[i*12-2],data[i*12+11]-data[i*12-1])>8)
    if(i>0&&(m!==was||caught)){
      start=(i-.5)*dt
      hit=0
      if(planted(m)!==planted(was)){
        const air=planted(m)?i-1:i,land=planted(m)?i:i-1
        // The pull on the row in the air, from the row beyond it.
        const beyond=air<land?air-1:air+1
        const pull=beyond>=0&&beyond<n&&!planted(mode(beyond))?(vy(Math.max(air,beyond))-vy(Math.min(air,beyond)))/dt:-30
        // s seconds from the row in the air towards the other.
        const way=land>air?1:-1
        let best=dt/2,gap=Infinity
        for(let k=0;k<=20;k++){
          const s=k/20*dt
          const d=Math.abs(y(air)+way*vy(air)*s+.5*pull*s*s-(y(land)-way*vy(land)*(dt-s)))
          if(d<gap){gap=d;best=s}
        }
        if(gap<.4){
          start=air<land?air*dt+best:air*dt-best
          if(planted(m))hit=Math.max(0,-(vy(air)+pull*best))
        }else if(planted(m))hit=Math.max(0,-vy(air))
      }
    }
    began[i]=start
    met[i]=m===LAND||m===SWIM?hit:0
  }
  // Looking ahead: when the fall ends, and what on.
  let lands=Infinity,level=floor
  for(let i=n-1;i>=0;i--){
    const m=mode(i),o=i*E,t=i*dt
    if(m===GROUND||m===LAND||m===SWIM){lands=began[i];level=y(i)}
    else if(m!==AIR&&m!==JUMP)lands=Infinity
    out[o+MODE]=m
    out[o+DIVE]=data[i*12+7]===5?1:0
    out[o+AGE]=t-began[i]
    out[o+FALL]=(m===AIR||m===JUMP)&&lands-t<5?Math.max(0,lands-t):Infinity
    out[o+IMPACT]=met[i]
    out[o+ROOM]=planted(m)?0:Math.max(0,Math.min(150,y(i)-level))
    if(m===SWING&&data[i*12+8]){
      // How hard the line pulls: what holds the body on its arc, and its
      // weight along the line.
      const rx=data[i*12+9]-data[i*12],ry=data[i*12+10]-y(i),rz=data[i*12+11]-data[i*12+2]
      const L=Math.max(1,Math.hypot(rx,ry,rz))
      const vx=data[i*12+3],vz=data[i*12+5]
      const along=(vx*rx+vy(i)*ry+vz*rz)/L
      const across=vx*vx+vy(i)*vy(i)+vz*vz-along*along
      out[o+TENSION]=along>2?0:Math.max(0,Math.min(1,(across/L+30*ry/L)*.022))
    }
  }
  return out
}

// tracks: [{dt, race, data:[x,y,z,vx,vy,vz,yaw,mode,hand,ax,ay,az, ...]}]
// With gather [x,z,r] or [x,z,r,y], each bot's flight is moved so that its
// middle lies within r m of x,z (and at height y): everyone close at once,
// for measuring.
export function createBots(tracks,room,{random=Math.random,gather=null,profile=null,pausing=0}={}){
  const members=[],state=blank(),view=new DataView(new ArrayBuffer(32))
  const usable=tracks.filter(t=>t.data.length>=12*20)
  const more=new Map()
  const moreOf=track=>more.get(track)||(more.set(track,enrich(track)),more.get(track))
  const races=usable.filter(t=>t.race),roams=usable.filter(t=>!t.race)
  const live=!!(profile&&races.length&&roams.length)
  let last=null,dealt=0
  const SKIP=4
  const flying=new Map(usable.map(t=>[t,0]))
  const lengthOf=t=>(t.data.length/12-1)*t.dt
  const pick=list=>list[Math.floor(random()*list.length)]

  // A length from a profile's [length, count] list: as often as it happens,
  // or, with `seen`, as often as one is seen under way at a random moment
  // (a long one is under way for longer).
  function draw(list,seen){
    let total=0
    for(const [l,n] of list)total+=seen?l*n:n
    let r=random()*total
    for(const [l,n] of list){r-=seen?l*n:n;if(r<=0)return l*(.8+.4*random())}
    return list.at(-1)[0]
  }
  function look(bot){
    bot.dye=Math.floor(random()*6)
    bot.outfit=Math.floor(random()*6)
    bot.person=Math.floor(random()*4)
    // A new player: their name, if any, is still to be told to the room.
    bot.name=random()<NAMED?suggest(random):null
    bot.said=false
  }
  const between=([a,b])=>a+(b-a)*random()
  // A pausing stand-in, once it has played a while: held, or carrying on.
  // Returns whether it is held.
  function paused(bot,dt){
    if(!bot.pauser)return false
    if(!bot.pause){
      bot.plays-=dt
      if(bot.plays>0)return false
      bot.pause={time:Date.now(),left:between(PAUSES),held:0,said:-Infinity}
    }
    const p=bot.pause
    p.left-=dt
    if(p.left<=0){bot.pause=null;bot.plays=between(PLAYS);bot.fresh=false;return false}
    // Said again about once a second, and not after PAUSE.
    bot.fresh=p.held<PAUSE&&p.held-p.said>=PAUSE_EVERY
    if(bot.fresh){p.said=p.held;write(bot)}
    p.held+=dt*1000
    return true
  }
  function use(bot,track,clock){
    if(bot.track)flying.set(bot.track,flying.get(bot.track)-1)
    flying.set(track,flying.get(track)+1)
    bot.track=track;bot.length=lengthOf(track);bot.clock=Math.min(clock,bot.length-.2)
  }

  // ---- spread ----
  function spread(bot){
    // The flight with fewest on it, from a point well apart from theirs.
    let track=usable[dealt++%usable.length]
    for(const t of usable)if(flying.get(t)<flying.get(track))track=t
    use(bot,track,0)
    const k=flying.get(track)
    const from=Math.min(SKIP,bot.length*.3)
    bot.clock=from+((k*.618034+random()*.1)%1)*(bot.length-from)
    look(bot)
    bot.dx=bot.dy=bot.dz=0
    if(gather){
      const d=track.data,m=Math.floor(d.length/24)*12
      const a=random()*2*Math.PI,r=Math.sqrt(random())*gather[2]
      bot.dx=gather[0]+Math.cos(a)*r-d[m];bot.dz=gather[1]+Math.sin(a)*r-d[m+2]
      if(gather.length>3)bot.dy=gather[3]+(random()-.5)*40-d[m+1]
      bot.clock=bot.length*(.3+.4*random())
    }
  }

  // ---- profile ----
  // A new visit, or one already under way (`seen`).
  function arrive(bot,seen){
    look(bot)
    bot.dx=bot.dy=bot.dz=0
    bot.racer=random()<profile.racing
    bot.visit=draw(profile.visits,seen)
    bot.age=seen?random()*bot.visit:0
    if(bot.racer){
      // Into an attempt as far as a racer seen now would be, but never
      // further than the visit itself.
      bot.attempt=draw(profile.attempts,seen)
      const into=seen?Math.min(bot.age,random()*bot.attempt):0
      attempt(bot,into)
    }else roam(bot,bot.age)
  }
  function attempt(bot,into){
    bot.attemptLeft=bot.attempt-into
    use(bot,pick(races),into)
  }
  function roam(bot,into){
    const track=pick(roams)
    // Past the end of a recorded wander: somewhere along another.
    use(bot,track,into<lengthOf(track)?into:SKIP+random()*(lengthOf(track)-SKIP))
  }
  function advance(bot,dt){
    bot.age+=dt
    if(bot.age>=bot.visit){
      room.release(bot.id)
      bot.id=room.claim()
      arrive(bot,false)
      return
    }
    if(bot.racer){
      bot.attemptLeft-=dt
      if(bot.attemptLeft<=0||bot.clock>=bot.length){
        // Restarted, strayed or finished: back to the start, same player.
        bot.attempt=draw(profile.attempts,false)
        attempt(bot,0)
      }
    }else if(bot.clock>=bot.length)roam(bot,bot.length+1e9)
  }

  function add(){
    const bot={id:room.claim(),state:null,x:0,y:0,z:0,dx:0,dy:0,dz:0,track:null,clock:0,length:0,
      pauser:false,plays:0,pause:null,fresh:false,paused:false,
      dye:0,outfit:0,person:0,name:null,said:false,racer:false,visit:0,age:0,attempt:0,attemptLeft:0}
    // Whether it pauses now and then is its own, whoever it plays.
    bot.pauser=random()<pausing
    bot.plays=between(PLAYS)
    if(live)arrive(bot,true);else spread(bot)
    write(bot)
    members.push(bot)
  }
  function write(bot){
    const {dt,data}=bot.track
    const at=bot.clock/dt,i=Math.min(Math.floor(at),data.length/12-2),f=Math.min(1,at-i)
    const a=i*12,b=a+12
    // The later row from the instant what it shows began.
    const extra=moreOf(bot.track)
    const near=extra[(i+1)*E+AGE]+(at-i-1)*dt>=0?b:a
    const mix=k=>data[a+k]+(data[b+k]-data[a+k])*f
    const p=bot.pause
    state.time=(p?p.time:Date.now())&65535
    state.paused=!!p;state.pausedFor=p?Math.floor(p.held/1000):0
    state.x=mix(0)+bot.dx;state.y=mix(1)+bot.dy;state.z=mix(2)+bot.dz
    state.vx=mix(3);state.vy=mix(4);state.vz=mix(5)
    let dy=data[b+6]-data[a+6]
    dy-=2*Math.PI*Math.round(dy/(2*Math.PI))
    state.yaw=data[a+6]+dy*f
    const e=near/12*E,past=(at-near/12)*dt
    state.mode=extra[e+MODE]
    state.dive=!!extra[e+DIVE]
    state.age=Math.max(0,extra[e+AGE]+past)
    state.touchdown=Math.max(0,extra[e+FALL]-past)
    state.impact=extra[e+IMPACT]
    state.tension=extra[e+TENSION]
    state.clearance=extra[e+ROOM]
    state.hand=data[near+8]
    state.ax=data[near+9]+bot.dx-state.x;state.ay=data[near+10]+bot.dy-state.y;state.az=data[near+11]+bot.dz-state.z
    state.dye=bot.dye;state.outfit=bot.outfit;state.person=bot.person
    const n=writeState(view,0,state)
    bot.state=new Uint8Array(view.buffer.slice(0,n))
    bot.x=state.x;bot.y=state.y;bot.z=state.z;bot.yaw=state.yaw;bot.mode=state.mode;bot.hand=state.hand
    bot.ax=state.ax;bot.ay=state.ay;bot.az=state.az
    bot.paused=!!p
  }
  function step(now){
    const dt=last===null?0:Math.min(1,(now-last)/1000)
    last=now
    for(const bot of members){
      if(paused(bot,dt))continue
      bot.clock+=dt
      if(live)advance(bot,dt)
      else if(bot.clock>=bot.length){
        room.release(bot.id)
        bot.id=room.claim()
        spread(bot)
      }
      if(bot.name&&!bot.said){
        bot.said=true
        room.name?.(bot.id,bot.name,now)
      }
      write(bot)
    }
  }
  function set(count){
    count=Math.max(0,Math.min(400,count|0))
    if(!usable.length)count=0
    while(members.length<count)add()
    while(members.length>count){
      const bot=members.pop()
      flying.set(bot.track,flying.get(bot.track)-1)
      room.release(bot.id)
    }
  }
  return {members,step,set,get count(){return members.length},get live(){return live}}
}

export const modeNames=modes
