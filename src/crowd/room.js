// A room of players in one city, and the lobby that fills rooms in turn.
// Pure logic: it is told the time, handed bytes and given something to send
// with, so the same code can run in a Node server or a Durable Object, one
// room per object.
//
// Each tick (RATE a second) every member is sent one frame: the states of
// the NEAR others closest to it, every tick, and of everyone else about once
// a second, in turn; and the ids of those who left. A member's own state is
// never sent back to it. A member who has paused (wire.js) is passed on to
// everyone as each of their few updates comes, and not at all once they
// stop sending.
//
// A member may show a name (wire.js), and the room shows only what its
// `verify` approved: it is asked once for each name a member sends, away
// from the tick, and a name it refuses, fails on or does not answer for in
// time is no name at all. Names go out once: to everyone when one is
// approved or withdrawn, and to a newcomer those already in the room.
import {RATE,REACH,LINE,MOST,UP_NAME,UP_CHAT,RENAMES,RENAME,readUp,readName,nameBytes,readState,writeState,blank,encodeFrame,encodeNames,
  encodeWelcome,encodeChats,chatBytes,CHAT as CHAT_MAX} from './wire.js'

// Real players in one room. Each sends RATE updates a second, and a
// Durable Object is good for about a thousand a second. The fork runs the
// room at twenty updates a second (wire.js), so the same budget holds
// sixty: 60 x 20 = 1200, the size a room fills to before the next opens.
export const CAP=60
export const NEAR=50          // others sent every tick
export const FAR=RATE         // everyone else: once in this many ticks
export const STALE=4000       // ms without an update: sent only once a second
export const BURST=12         // updates a member may send at once...
export const REFILL=RATE*1.2  // ...and this many a second, sustained: above
                              // the wire's RATE (the fork runs twenty), so a
                              // member sending steadily never runs dry
export const PATIENCE=5000    // ms a name's check may take before it is given up
export const CHAT_EVERY=1500  // ms between one member's chat lines
export const CHAT_HOLD=40     // lines waiting to be told, at most

// The city each room is for, with the box a player can be in. Anything
// outside it is pulled back in.
export const cities={
  manhattan:{x:[-12000,12000],y:[-60,1400],z:[-12000,12000]},
  sunset:{x:[-6000,6000],y:[-60,1400],z:[-6000,6000]}
}

const clamp=(v,a,b)=>v<a?a:v>b?b:v

// Pull a received state into the city and the format, in place.
export function tidy(s,box){
  s.x=clamp(s.x,box.x[0],box.x[1]);s.y=clamp(s.y,box.y[0],box.y[1]);s.z=clamp(s.z,box.z[0],box.z[1])
  // Six outfits and six rope colors in the game; anything else is the first.
  if(s.outfit>5)s.outfit=0
  if(s.dye>5)s.dye=0
  if(s.hand){
    const d=Math.hypot(s.ax,s.ay,s.az)
    if(!(d<=LINE*.5))s.hand=s.ax=s.ay=s.az=0
  }
  return s
}

// A random id from 1 to 65535 that no one in `taken` has.
export function freshId(taken,random=Math.random){
  for(;;){
    const id=1+Math.floor(random()*65535)
    if(!taken.has(id))return id
  }
}

// `room.bots`, if set, is {members:[{id,state:Uint8Array,x,y,z}], step(now)}:
// figures the room moves itself, sent like anyone else but never sent to.
//
// `verify(name, key)` checks a name a member asks to show: the name and the
// leaderboard key as sent, in; a promise of the name to show, or null, out.
// Without one the room shows no names.
function nameAt2(bytes,at,n){
  let text=''
  for(let i=0;i<n;i++){
    const c=bytes[at+i]
    if(c<32||c>126)return null
    text+=String.fromCharCode(c)
  }
  return text
}

export function createRoom({city='manhattan',index=0,cap=CAP,random=Math.random,verify=null}={}){
  let bots=null
  const box=cities[city]||cities.manhattan
  const members=new Set(),taken=new Set(),gone=[]
  // An id whose holder has left rests until the room has been told so: a
  // newcomer given it sooner would be taken for the one who left.
  const resting=new Set(),held={has:id=>taken.has(id)||resting.has(id)}
  // The approved names, as sent, by id; the checks under way; and the
  // changes not yet told to the room.
  const names=new Map(),asking=new Map(),told=[]
  const chats=[]  // lines not yet told to the room, as [id, text]
  let turns=0
  const scratch=blank(),bytes=new Uint8Array(32),view=new DataView(bytes.buffer)
  let tick=0
  // Reused per frame: every candidate, its squared distance, and the order.
  let pool=[],dist=new Float64Array(64),order=new Int32Array(64),entries=[]

  function join(sink,now=0){
    if(members.size>=cap)return null
    const id=freshId(held,random)
    taken.add(id)
    const m={id,sink,state:null,x:0,y:0,z:0,heard:0,fresh:false,paused:false,tokens:BURST,filled:now,slot:id%FAR,
      names:RENAMES,named:now,sent:0,bytes:0}
    members.add(m)
    sink.send(encodeWelcome(id,index,members.size))
    // The names already in the room, once.
    if(names.size){
      const list=[...names]
      for(let i=0;i<list.length;i+=MOST){
        const message=encodeNames(list,i,MOST)
        m.bytes+=message.length
        sink.send(message)
      }
    }
    return m
  }

  // Whoever held an id is gone: so is their name, a check still under way
  // and anything about it not yet told. Says whether the room may have been
  // told a name for it: one shown now, or one being taken away.
  function forget(id){
    asking.delete(id)
    let shown=names.delete(id)
    for(let i=told.length-1;i>=0;i--)if(told[i][0]===id){told.splice(i,1);shown=true}
    return shown
  }

  function leave(m){
    if(!members.delete(m))return
    taken.delete(m.id)
    // Told to the room if anyone was ever told of this member.
    const shown=forget(m.id)
    if(m.state||shown){resting.add(m.id);gone.push(m.id)}
  }

  // The name `id` shows is now these bytes, or none.
  function settle(id,bytes){
    const had=names.get(id)
    if(bytes?had&&had.length===bytes.length&&had.every((c,i)=>c===bytes[i]):!had)return
    if(bytes)names.set(id,bytes)
    else names.delete(id)
    told.push([id,bytes])
  }

  // Ask whether `id` may show `name`. The answer comes later, off the tick,
  // and counts only if no newer name was asked for meanwhile and the one
  // who asked is still here. The name shown before stays until then.
  function ask(id,name,key,now){
    if(!taken.has(id))return
    if(!verify)return settle(id,null)
    const turn=++turns
    asking.set(id,{turn,at:now})
    new Promise(resolve=>resolve(verify(name,key))).then(v=>v,()=>null).then(approved=>{
      if(asking.get(id)?.turn!==turn)return
      asking.delete(id)
      // Only a name the format holds goes on, whatever the check answered.
      settle(id,nameBytes(approved))
    })
  }

  // A member's name, at a rate of its own.
  function rename(m,bytes,now){
    m.names=Math.min(RENAMES,m.names+(now-m.named)/RENAME)
    m.named=now
    if(m.names<1)return false
    m.names--
    const asked=readName(bytes)
    if(!asked)return false
    ask(m.id,asked.name,asked.key,now)
    return true
  }

  // A member's chat line, on its own budget: one every CHAT_EVERY, held to
  // CHAT bytes of printable ASCII (wire.js checks both), the room holding at
  // most CHAT_HOLD lines. Everyone hears it, however far they are.
  function chat(m,bytes,now){
    const since=now-(m.spoke||0)
    if(since<CHAT_EVERY)return false
    if(!(bytes.length>=2&&bytes.length<=1+CHAT_MAX))return false
    const line=nameAt2(bytes,1,bytes.length-1)
    if(line===null||!chatBytes(line))return false
    m.spoke=now
    if(chats.length<CHAT_HOLD)chats.push([m.id,line])
    return true
  }

  // A member's message: its state, or its name. Returns false for anything
  // that was refused: a malformed message, or one past the member's rate.
  function receive(m,message,now){
    if(!(message instanceof Uint8Array))message=new Uint8Array(message)
    if(message[0]===UP_NAME)return rename(m,message,now)
    if(message[0]===UP_CHAT)return chat(m,message,now)
    m.tokens=Math.min(BURST,m.tokens+(now-m.filled)*REFILL/1000)
    m.filled=now
    if(m.tokens<1)return false
    m.tokens--
    const state=readUp(message)
    if(!state)return false
    // Re-encode what was read, clamped: only values the room checked go on.
    const v=new DataView(state.buffer,state.byteOffset,state.byteLength)
    readState(v,0,scratch)
    tidy(scratch,box)
    const n=writeState(view,0,scratch)
    m.state=bytes.slice(0,n)
    m.x=scratch.x;m.y=scratch.y;m.z=scratch.z
    m.paused=scratch.paused
    m.heard=now
    m.fresh=true
    return true
  }

  function grow(n){
    if(dist.length>=n)return
    const size=Math.max(n,dist.length*2)
    dist=new Float64Array(size);order=new Int32Array(size)
  }

  // Partial sort of order[0..n) by dist, so the first k are the nearest.
  function nearest(n,k){
    for(let i=0;i<n;i++)order[i]=i
    if(n<=k)return
    let lo=0,hi=n-1
    while(lo<hi){
      const pivot=dist[order[(lo+hi)>>1]]
      let i=lo,j=hi
      while(i<=j){
        while(dist[order[i]]<pivot)i++
        while(dist[order[j]]>pivot)j--
        if(i<=j){const t=order[i];order[i]=order[j];order[j]=t;i++;j--}
      }
      if(k-1<=j)hi=j
      else if(k-1>=i)lo=i
      else break
    }
  }

  function step(now){
    tick++
    bots?.step(now)
    pool.length=0
    for(const m of members)if(m.state)pool.push(m)
    if(bots)for(const b of bots.members)pool.push(b)
    const n=pool.length
    grow(n)
    // No more ids than one frame holds; the rest go in the frames after.
    const goneNow=gone.splice(0,MOST)
    for(let i=0;i<goneNow.length;i++)resting.delete(goneNow[i])
    // A check that has taken too long is given up: no name.
    if(asking.size)for(const [id,a] of asking)if(now-a.at>PATIENCE){asking.delete(id);settle(id,null)}
    // The names that changed since the last tick, the same bytes for all.
    let news=null
    if(told.length){
      news=[]
      for(let i=0;i<told.length;i+=MOST)news.push(encodeNames(told,i,MOST))
      told.length=0
    }
    // The chat lines said since the last tick, the same bytes for all.
    let chatNews=null
    if(chats.length){
      chatNews=[]
      for(let i=0;i<chats.length;i+=MOST)chatNews.push(encodeChats(chats,i,MOST))
      chats.length=0
    }
    for(const m of members){
      // A member who has not said where it is yet still hears the room,
      // centred on the start.
      let k=0
      for(let i=0;i<n;i++){
        const o=pool[i]
        dist[i]=o===m?Infinity:(o.x-m.x)**2+(o.y-m.y)**2+(o.z-m.z)**2
      }
      nearest(n,NEAR)
      entries.length=0
      for(let r=0;r<n&&k<MOST;r++){
        const o=pool[order[r]]
        if(o===m)continue
        const near=r<NEAR
        const stale=o.sink&&now-o.heard>STALE
        const due=(tick+o.id)%FAR===0
        if(o.paused?o.fresh:near?(stale?due:true):due){entries.push([o.id,o.state]);k++}
      }
      if(entries.length||goneNow.length){
        const frame=encodeFrame(now,entries,goneNow)
        m.sent++
        m.bytes+=frame.length
        m.sink.send(frame)
      }
      // After the frame, which says who left: whoever held an id before
      // is forgotten before anyone is named under it.
      if(news)for(const message of news){
        m.bytes+=message.length
        m.sink.send(message)
      }
      // The room's chat lines, told once to everyone.
      if(chatNews)for(const message of chatNews){
        m.bytes+=message.length
        m.sink.send(message)
      }
    }
    for(const m of members)m.fresh=false
  }

  return {city,index,join,leave,receive,step,members,
    set bots(b){bots=b},get bots(){return bots},
    get size(){return members.size},get tick(){return tick},
    // Bots take ids from the same space as people, and a bot's name goes
    // through the same check as anyone's.
    claim(){const id=freshId(held,random);taken.add(id);return id},
    release(id){taken.delete(id);forget(id);resting.add(id);gone.push(id)},
    name(id,name,now){ask(id,name,null,now)},
    get names(){return names.size}}
}

// Rooms per city, filled in turn: a player joins the first room of their
// city with space, and a full city opens another. A room is the city alone,
// whatever course anyone in it is on; a player keeps their room for as long
// as they stay connected, so the people they see stay the same people. As a Durable Object design
// this is the routing Worker's choice of object name (city-index), made from
// counts the rooms report.
//
// `load(room)` is how full a room is, against `cap`: its people, unless a
// server counts something else too. at(city, index) is that room if it is
// open, else null.
export function createLobby({cap=CAP,make=(city,index)=>createRoom({city,index,cap}),load=r=>r.size}={}){
  const rooms=new Map()
  function place(city){
    if(!cities[city])city='manhattan'
    const list=rooms.get(city)||[]
    rooms.set(city,list)
    let room=list.find(r=>load(r)<cap)
    if(!room){room=make(city,list.length);list.push(room)}
    return room
  }
  return {place,rooms,at:(city,index)=>rooms.get(city)?.[index]??null,all(){return [...rooms.values()].flat()}}
}
