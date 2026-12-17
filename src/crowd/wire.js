// The crowd's wire format, shared by the page and the room server. Pure
// functions on bytes: no DOM, no Node, no globals, so the same file runs in
// a browser, in Node and in a Worker.
//
// A player's state is what another page needs to draw them for a moment,
// moving as the game's own character does: where they are and how fast they
// move, which way they face, what they are doing, how far into it they are
// and what comes next, and, while they hold a line, where it is fixed.
// No account and no address: a connection is known to the others only by a
// random number the room gives it, which lasts as long as the connection
// does.
//
// A player with a leaderboard name may show it over their head. The page
// sends the name once, and again when it changes, with the key this browser
// keeps for the leaderboard (game/routes/board.js): the room checks the name
// as the board does before storing one, and a reserved name is its owner's
// alone and a banned player has none, which only the key can tell. The key
// goes to the room and no further: it is used for that one check and not
// kept, and no message from the room carries it. The others are sent the
// name the room approved, once, against the connection's number. A name
// that fails the check, or that cannot be checked, is never sent on.
//
// State, 21 bytes, and up to 8 more while there is more to say (little
// endian):
//   u16 time     the sender's clock in ms, modulo 65536
//   i24 x,y,z    position, 1/64 m
//   i8  vx,vy,vz velocity, on a square-root scale up to SPEED m/s
//   u8  yaw      heading, 1/256 of a turn
//   u8  pose     bits 0-2 mode, 3-4 hand (0 none, 1 left, 2 right), 5-7 rope color
//   u8  look     bits 0-2 outfit, 3-4 person (the game's own lists), 5 diving,
//                6 winding up, 7 about to meet water
//   u8  act      bits 0-3 move (0 none, then `moves`; 15 paused, PAUSED),
//                4-7 in fifteenths: the line's tension on a swing, else how
//                well the last was let go
//   u8  age      seconds in this mode, 1/60 s; 255 for longer
//   u8  fall     off the ground: seconds to touchdown, 1/50 s, 255 for none in
//                sight; on it or in water: the speed it was met at, 1/4 m/s
//   u8  room     metres of air below, 5/3 to the metre, up to 150 m
//   i16 ax,ay,az (only with a hand) the line's anchor less the position, 1/16 m
//   u8  moveAge  (only with a move) seconds in the move, 1/60 s; paused, the
//                whole seconds paused so far, 255 for longer
//   u8  wall     (only running along a wall) the way the wall faces, 1/256
//                of a turn
//
// A paused player sends where they stopped, as they were, with PAUSED for
// a move: a page that knows no such move reads one past its list as none,
// and the room before this one wrote it on as none. They send it again
// about once a second (PAUSE_EVERY) with the same time and the seconds
// paused so far, and stop after PAUSE: whoever reads the time as the
// newest takes the repeats for news already heard.
//
// Messages, one per WebSocket binary frame:
//   up    STATE   u8 type, state
//   up    NAME    u8 type, 16 bytes of key, name (1 to NAME bytes of ASCII)
//   down  WELCOME u8 type, u16 id, u8 room, u16 people, u8 rate
//   down  FRAME   u8 type, u16 server time, u8 states, u8 gone,
//                 states x (u16 id, state), gone x u16 id
//   down  NAMES   u8 type, u8 names, names x (u16 id, u8 length, name);
//                 a length of 0: that player shows no name now
//   up    CHAT    u8 type, one to CHAT bytes of printable ASCII
//   down  CHATS   u8 type, u8 lines, lines x (u16 id, u8 length, text)

export const UP_STATE=2, UP_NAME=3, UP_CHAT=4, WELCOME=16, FRAME=18, NAMES=20, CHATS=21
export const RATE=20           // updates a second, both ways — the fork's
                               // latency push: five was a quarter of a second
                               // of news behind at best; twenty lets the render
                               // sit under 150 ms without guessing
export const SPEED=128         // m/s at the end of the velocity scale
export const REACH=131000      // |x|, |y|, |z| the format can hold, in m
export const LINE=2000         // longest line the format can hold, in m
export const BASE=21, LONGEST=29  // bytes of a state: the least and the most
export const MOST=255          // states, ids or names in one message
export const NAME=12           // bytes of the longest name, as names.js allows
export const CHAT=64           // bytes of the longest chat line or emote
export const KEY=16            // bytes of the key sent with a name
export const RENAMES=3        // names one connection may send at once...
export const RENAME=20000     // ...and one more every this many ms
export const OFF=4000          // close code: the crowd is off, ask no more
export const AGES=60, FALLS=50 // steps a second of the ages, and of the fall
export const LONG=255/AGES     // an age, in seconds, that reads "this or longer"

// The game's own modes (motor.js), and its moves (player/phases.js) after
// none. The last is not one of the game's moves but is sent as one: riding
// up a wall on the line, with the time on it as the move's age.
export const modes=['ground','air','swing','wall','vault','swim','jump','land']
export const GROUND=0, AIR=1, SWING=2, WALL=3, VAULT=4, SWIM=5, JUMP=6, LAND=7
export const moves=[null,'zip','point','corner','launch','wallrun','perch','skid','roll','hoist']
export const WALLRUN=5, HOIST=9
// Not a move: the player has paused (above). They are shown paused for no
// longer than PAUSE ms, and say so again every PAUSE_EVERY ms until then.
export const PAUSED=15, PAUSE=60000, PAUSE_EVERY=1000
// Off the ground the fall byte is the time to touchdown; otherwise it is
// the speed the ground or the water was met at.
export const aloft=mode=>mode!==GROUND&&mode!==LAND&&mode!==SWIM

const clamp=(v,a,b)=>v<a?a:v>b?b:v
const finite=v=>typeof v==='number'&&Number.isFinite(v)
const byte=(v,scale)=>finite(v)?clamp(Math.round(v*scale),0,255):255

// A state as plain numbers. `out` is reused by decoders to avoid garbage.
// `touchdown` is Infinity with none in sight; `tension` and `quality` share
// their place, as do `touchdown` and `impact`: see above.
export function blank(){
  return {time:0,x:0,y:0,z:0,vx:0,vy:0,vz:0,yaw:0,mode:0,hand:0,dye:0,outfit:0,person:0,ax:0,ay:0,az:0,
    dive:false,windup:false,wet:false,move:0,tension:0,quality:0,age:0,touchdown:Infinity,impact:0,clearance:0,
    moveAge:0,wall:0,paused:false,pausedFor:0}
}

function speed(v){
  if(!finite(v))return 0
  const q=Math.round(127*Math.sign(v)*Math.sqrt(Math.min(1,Math.abs(v)/SPEED)))
  return clamp(q,-127,127)
}
const unspeed=q=>Math.sign(q)*(q/127)**2*SPEED
const turn=a=>{const t=finite(a)?a/(2*Math.PI):0;return Math.round((t-Math.floor(t))*256)&255}

function i24(view,at,v){
  v=clamp(Math.round(v*64),-8388607,8388607)
  view.setUint16(at,v&65535,true)
  view.setInt8(at+2,v>>16)
}
const get24=(view,at)=>(view.getInt8(at+2)*65536+view.getUint16(at,true))/64

// Write a state at `at`; returns the bytes written. Every field is clamped
// to what the format holds, so nothing out of range is ever sent.
export function writeState(view,at,s){
  view.setUint16(at,(s.time|0)&65535,true)
  i24(view,at+2,clamp(finite(s.x)?s.x:0,-REACH,REACH))
  i24(view,at+5,clamp(finite(s.y)?s.y:0,-REACH,REACH))
  i24(view,at+8,clamp(finite(s.z)?s.z:0,-REACH,REACH))
  view.setInt8(at+11,speed(s.vx))
  view.setInt8(at+12,speed(s.vy))
  view.setInt8(at+13,speed(s.vz))
  view.setUint8(at+14,turn(s.yaw))
  const hand=s.hand===1||s.hand===2?s.hand:0
  const mode=clamp(s.mode|0,0,7),move=clamp(s.move|0,0,moves.length-1)
  view.setUint8(at+15,mode|(hand<<3)|(clamp(s.dye|0,0,7)<<5))
  view.setUint8(at+16,clamp(s.outfit|0,0,7)|(clamp(s.person|0,0,3)<<3)|(s.dive?32:0)|(s.windup?64:0)|(s.wet?128:0))
  const share=mode===SWING?s.tension:s.quality
  view.setUint8(at+17,(s.paused?PAUSED:move)|(clamp(Math.round((finite(share)?share:0)*15),0,15)<<4))
  view.setUint8(at+18,byte(s.age,AGES))
  view.setUint8(at+19,aloft(mode)?byte(s.touchdown,FALLS):clamp(Math.round((finite(s.impact)?s.impact:0)*4),0,255))
  view.setUint8(at+20,clamp(Math.round((finite(s.clearance)?s.clearance:0)*5/3),0,255))
  let n=BASE
  if(hand){
    for(const k of ['ax','ay','az']){
      view.setInt16(at+n,clamp(Math.round((finite(s[k])?s[k]:0)*16),-32767,32767),true)
      n+=2
    }
  }
  if(s.paused)view.setUint8(at+n++,byte(s.pausedFor,1))
  else{
    if(move)view.setUint8(at+n++,byte(s.moveAge,AGES))
    if(move===WALLRUN)view.setUint8(at+n++,turn(s.wall))
  }
  return n
}

// The size of the state at `at`, from its pose and act bytes.
export function stateSize(view,at){
  const pose=view.getUint8(at+15),move=view.getUint8(at+17)&15
  return BASE+((pose>>3&3)?6:0)+(move?1:0)+(move===WALLRUN?1:0)
}

// Read a state at `at` into `out`; returns the bytes read.
export function readState(view,at,out){
  out.time=view.getUint16(at,true)
  out.x=get24(view,at+2);out.y=get24(view,at+5);out.z=get24(view,at+8)
  out.vx=unspeed(view.getInt8(at+11));out.vy=unspeed(view.getInt8(at+12));out.vz=unspeed(view.getInt8(at+13))
  out.yaw=view.getUint8(at+14)/256*2*Math.PI
  const pose=view.getUint8(at+15)
  out.mode=pose&7
  out.hand=pose>>3&3
  out.dye=pose>>5
  const look=view.getUint8(at+16)
  out.outfit=look&7;out.person=look>>3&3
  out.dive=!!(look&32);out.windup=!!(look&64);out.wet=!!(look&128)
  const act=view.getUint8(at+17)
  // A move past the list is no move, but its age is still there to be read.
  const move=act&15
  out.move=move<moves.length?move:0
  out.paused=move===PAUSED
  out.tension=out.mode===SWING?(act>>4)/15:0
  out.quality=out.mode===SWING?0:(act>>4)/15
  out.age=view.getUint8(at+18)/AGES
  const fall=view.getUint8(at+19)
  out.touchdown=aloft(out.mode)&&fall<255?fall/FALLS:Infinity
  out.impact=aloft(out.mode)?0:fall/4
  out.clearance=view.getUint8(at+20)*3/5
  let n=BASE
  if(out.hand){
    out.ax=view.getInt16(at+n,true)/16;out.ay=view.getInt16(at+n+2,true)/16;out.az=view.getInt16(at+n+4,true)/16
    n+=6
  }else out.ax=out.ay=out.az=0
  out.pausedFor=out.paused?view.getUint8(at+n):0
  out.moveAge=move&&!out.paused?view.getUint8(at+n)/AGES:0
  if(move)n++
  out.wall=move===WALLRUN?view.getUint8(at+n++)/256*2*Math.PI:0
  // Hand 3 is not a hand: read it as none.
  if(out.hand===3)out.hand=0
  return n
}

// The page's update: one state. Returns a fresh ArrayBuffer of its length.
export function encodeUp(s){
  const buffer=new ArrayBuffer(1+LONGEST),view=new DataView(buffer)
  view.setUint8(0,UP_STATE)
  const n=writeState(view,1,s)
  return n===LONGEST?buffer:buffer.slice(0,1+n)
}

// Check a page's update and copy its state bytes out, or null for anything
// that is not exactly one well-formed state.
export function readUp(bytes){
  if(!(bytes instanceof Uint8Array))return null
  if(bytes.length<1+BASE||bytes.length>1+LONGEST)return null
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
  if(view.getUint8(0)!==UP_STATE)return null
  if(1+stateSize(view,1)!==bytes.length)return null
  return bytes.slice(1)
}

export function encodeWelcome(id,room,people){
  const view=new DataView(new ArrayBuffer(7))
  view.setUint8(0,WELCOME);view.setUint16(1,id,true);view.setUint8(3,room&255)
  view.setUint16(4,clamp(people|0,0,65535),true);view.setUint8(6,RATE)
  return view.buffer
}

// A frame from the room: `entries` is a list of [id, stateBytes] and `gone`
// a list of ids. Lists longer than MOST are cut at MOST.
export function encodeFrame(time,entries,gone,count=entries.length,goneCount=gone.length){
  count=Math.min(count,MOST);goneCount=Math.min(goneCount,MOST)
  let size=5+2*goneCount
  for(let i=0;i<count;i++)size+=2+entries[i][1].length
  const bytes=new Uint8Array(size),view=new DataView(bytes.buffer)
  view.setUint8(0,FRAME);view.setUint16(1,time&65535,true);view.setUint8(3,count);view.setUint8(4,goneCount)
  let at=5
  for(let i=0;i<count;i++){
    const [id,state]=entries[i]
    view.setUint16(at,id,true)
    bytes.set(state,at+2)
    at+=2+state.length
  }
  for(let i=0;i<goneCount;i++){view.setUint16(at,gone[i],true);at+=2}
  return bytes
}

// A name as the bytes sent, or null for anything the format does not hold:
// one to NAME characters of printable ASCII.
export function nameBytes(text){
  if(typeof text!=='string'||text.length<1||text.length>NAME)return null
  const bytes=new Uint8Array(text.length)
  for(let i=0;i<text.length;i++){
    const c=text.charCodeAt(i)
    if(c<32||c>126)return null
    bytes[i]=c
  }
  return bytes
}
function nameAt(view,at,n){
  let text=''
  for(let i=0;i<n;i++){
    const c=view.getUint8(at+i)
    if(c<32||c>126)return null
    text+=String.fromCharCode(c)
  }
  return text
}

// The page's name, with the leaderboard key as its UUID is written. Returns
// a fresh ArrayBuffer, or null when either cannot be sent.
export function encodeName(name,key){
  const text=nameBytes(name),hex=typeof key==='string'?key.replace(/-/g,''):''
  if(!text||!/^[\da-f]{32}$/i.test(hex))return null
  const bytes=new Uint8Array(1+KEY+text.length)
  bytes[0]=UP_NAME
  for(let i=0;i<KEY;i++)bytes[1+i]=parseInt(hex.slice(2*i,2*i+2),16)
  bytes.set(text,1+KEY)
  return bytes.buffer
}

// Check a page's name message: {name, key}, the key written as a UUID
// again, or null for anything that is not exactly one name and one key.
export function readName(bytes){
  if(!(bytes instanceof Uint8Array))return null
  const n=bytes.length-1-KEY
  if(n<1||n>NAME||bytes[0]!==UP_NAME)return null
  const name=nameAt(new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),1+KEY,n)
  if(name===null)return null
  let hex=''
  for(let i=0;i<KEY;i++)hex+=(bytes[1+i]+256).toString(16).slice(1)
  return {name,key:[hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-')}
}

// Names from the room: `entries` is a list of [id, nameBytes], with null
// for someone who shows no name now. `count` of them from `from`, cut at
// MOST: a longer list goes in several messages.
export function encodeNames(entries,from=0,count=entries.length-from){
  count=Math.max(0,Math.min(count,MOST,entries.length-from))
  let size=2
  for(let i=0;i<count;i++)size+=3+(entries[from+i][1]?.length||0)
  const bytes=new Uint8Array(size),view=new DataView(bytes.buffer)
  view.setUint8(0,NAMES);view.setUint8(1,count)
  let at=2
  for(let i=0;i<count;i++){
    const [id,name]=entries[from+i]
    view.setUint16(at,id,true)
    view.setUint8(at+2,name?.length||0)
    if(name)bytes.set(name,at+3)
    at+=3+(name?.length||0)
  }
  return bytes
}

// A chat line or emote as the bytes sent, or null for anything the format
// does not hold: one to CHAT bytes of printable ASCII.
export function chatBytes(text){
  if(typeof text!=='string'||text.length<1||text.length>CHAT)return null
  const bytes=new Uint8Array(text.length)
  for(let i=0;i<text.length;i++){
    const c=text.charCodeAt(i)
    if(c<32||c>126)return null
    bytes[i]=c
  }
  return bytes
}

// The page's chat line: a fresh ArrayBuffer, or null for anything malformed.
export function encodeChatUp(text){
  const bytes=chatBytes(text)
  if(!bytes)return null
  const out=new Uint8Array(1+bytes.length)
  out[0]=UP_CHAT
  out.set(bytes,1)
  return out.buffer
}

// Chats from the room: entries of [id, text|null] (null: never, the room
// sends only checked text). Cut at MOST, like the names.
export function encodeChats(entries,from=0,count=entries.length-from){
  count=Math.max(0,Math.min(count,MOST,entries.length-from))
  let size=2
  for(let i=0;i<count;i++)size+=3+(entries[from+i][1]?.length||0)
  const bytes=new Uint8Array(size),view=new DataView(bytes.buffer)
  view.setUint8(0,CHATS);view.setUint8(1,count)
  let at=2
  for(let i=0;i<count;i++){
    const [id,text]=entries[from+i]
    view.setUint16(at,id,true)
    const line=chatBytes(text)
    view.setUint8(at+2,line?.length||0)
    if(line)bytes.set(line,at+3)
    at+=3+(line?.length||0)
  }
  return bytes
}

// Read a message from the room. `onState(id,state)` gets each state, in a
// reused object; `onGone(id)` each id that left; `onName(id,name)` each
// name, null for none. Returns the message's type, or 0 for anything
// malformed, in which case nothing after the fault is read.
export function readDown(buffer,{onWelcome,onState,onGone,onTime,onName,onChat}={},out=blank()){
  const view=buffer instanceof DataView?buffer:new DataView(buffer)
  if(view.byteLength<1)return 0
  const type=view.getUint8(0)
  if(type===WELCOME){
    if(view.byteLength!==7)return 0
    onWelcome?.(view.getUint16(1,true),view.getUint8(3),view.getUint16(4,true),view.getUint8(6))
    return type
  }
  if(type===NAMES){
    if(view.byteLength<2)return 0
    const count=view.getUint8(1)
    let at=2
    for(let i=0;i<count;i++){
      if(at+3>view.byteLength)return 0
      const id=view.getUint16(at,true),n=view.getUint8(at+2)
      if(n>NAME||at+3+n>view.byteLength)return 0
      const name=n?nameAt(view,at+3,n):null
      if(n&&name===null)return 0
      if(id)onName?.(id,name)
      at+=3+n
    }
    return at===view.byteLength?type:0
  }
  if(type===CHATS){
    if(view.byteLength<2)return 0
    const count=view.getUint8(1)
    let at=2
    for(let i=0;i<count;i++){
      if(at+3>view.byteLength)return 0
      const id=view.getUint16(at,true),n=view.getUint8(at+2)
      if(n>CHAT||at+3+n>view.byteLength)return 0
      const line=n?nameAt(view,at+3,n):null
      if(n&&line===null)return 0
      if(id&&n)onChat?.(id,line)
      at+=3+n
    }
    return at===view.byteLength?type:0
  }
  if(type!==FRAME||view.byteLength<5)return 0
  const count=view.getUint8(3),goneCount=view.getUint8(4)
  onTime?.(view.getUint16(1,true))
  let at=5
  for(let i=0;i<count;i++){
    if(at+2+BASE>view.byteLength)return 0
    const id=view.getUint16(at,true)
    const n=stateSize(view,at+2)
    if(at+2+n>view.byteLength)return 0
    readState(view,at+2,out)
    if(id)onState?.(id,out)
    at+=2+n
  }
  if(at+2*goneCount!==view.byteLength)return 0
  for(let i=0;i<goneCount;i++){onGone?.(view.getUint16(at,true));at+=2}
  return type
}

// The game's movement state, as the wire's mode and move.
export function modeOf(action){
  const m=modes.indexOf(action?.mode)
  return m<0?GROUND:m
}
export function moveOf(action){
  if(action?.hoist!=null)return HOIST
  const m=moves.indexOf(action?.move||null)
  return m<0||m===HOIST?0:m
}

// Milliseconds from a to b on the 16-bit clock, in -32768..32767.
export const since=(a,b)=>((b-a+32768)&65535)-32768
