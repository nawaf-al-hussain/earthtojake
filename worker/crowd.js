// Everyone else in the city, live: the rooms of src/crowd/room.js, each a
// Durable Object, joined by WebSocket at /crowd?city=manhattan. The room's
// own code is the same pure code the local server (tools/crowd/server.mjs)
// runs; this file only carries bytes in and out of it.
//
// Off unless the Worker config binds CROWD_ROOM (see wrangler.jsonc). With
// the variable CROWD set to "off", every open room closes its sockets at its
// next tick and a page asking to join is shut at once, both with the code
// OFF, after which the page asks no more until it is opened again: the whole
// thing stops at once, and the game plays on as it does alone. A page asks
// the route plainly whether there is a crowd before it joins (`crowd`), and
// where there is none it opens no socket at all.
//
// A city's players fill its rooms in turn, "manhattan-0", "manhattan-1"...:
// a full room answers 503 and the next is asked. A page may ask for one
// room (/crowd?city=manhattan&room=2, src/crowd/rooms.js): it joins it if
// there is space, is shut with "full" if there is none, and is placed as
// anyone else if no one is in it. Only this game's own pages may join
// (their Origin), and the room's own rate and size limits apply to every
// message (room.receive).
//
// /crowd/rooms says how many are in each room (`rooms`, below).
//
// A name a player asks to show is checked here as the leaderboard checks one
// (race.js `shown`), against the leaderboard's database, once for each name
// sent and never on the tick. Without the database, or when it fails or is
// slow, no name is shown: the room never passes on a name unchecked.
import {createRoom,cities,CAP} from '../src/crowd/room.js'
import {ROOMS,requested,tally} from '../src/crowd/rooms.js'
import {RATE,OFF} from '../src/crowd/wire.js'
import {shown} from './race.js'

const off=env=>!env.CROWD_ROOM||env.CROWD==='off'
const room=(env,city,i)=>env.CROWD_ROOM.get(env.CROWD_ROOM.idFromName(city+'-'+i))
// The room's check of a name: the name to show, or null.
export const verifier=env=>async (name,key)=>env.PLAY?shown(env.PLAY,name,key):null

export async function crowd(request,env,url){
  if(url.pathname==='/crowd/rooms')return rooms(request,env,url)
  // Asked plainly, the route says whether there is a crowd here: "on" or
  // "off", an answer either way. A page asks this before it opens a socket,
  // so a site without the crowd is never asked for one.
  if(request.headers.get('Upgrade')!=='websocket'){
    return new Response(off(env)?'off':'on',{headers:{'Content-Type':'text/plain','Cache-Control':'no-store'}})
  }
  if(request.headers.get('Origin')!==url.origin)return new Response(null,{status:403})
  if(off(env))return shut(OFF,'off')
  // A room asked for by its number: one that is not a room is refused, a
  // full one says so, and an empty one sends the page on as anyone.
  const pick=requested(url.searchParams,Object.keys(cities))
  if(!pick)return shut(1008,'room')
  const city=Object.hasOwn(cities,pick.city)?pick.city:'manhattan'
  if(pick.room!==null){
    const response=await room(env,city,pick.room).fetch(new Request('https://room/'+city+'/'+pick.room+'?asked',{headers:{Upgrade:'websocket'}}))
    if(response.status===503)return shut(1013,'full')
    if(response.status!==409)return response
  }
  for(let i=0;i<ROOMS;i++){
    const response=await room(env,city,i).fetch(new Request('https://room/'+city+'/'+i,{headers:{Upgrade:'websocket'}}))
    if(response.status!==503)return response
  }
  return shut(1013,'full')
}

// GET /crowd/rooms: how many are in each room of each city, for the
// Multiplayer panel. {cap, at (ms), cities: {manhattan: [n, n, ...], ...}},
// each city's list ending before its first empty room; "off" where there
// is no crowd, without a room being woken.
//
// A room that cannot answer (one starting again on new code, for a few
// minutes after a release) counts as empty, so the others are still shown;
// such an answer is not kept, and a later ask counts again.
//
// A count costs a call to each room in use and to the first empty one in
// each city. The answer is the same for everyone, so it is counted at most
// once every FRESH ms in each location: kept in the location's cache for
// that long, and in this instance's memory beside it, and a count already
// under way here is waited for rather than begun again. Browsers are told
// not to keep it: they ask the Worker, which answers from what it keeps.
export const FRESH=10000
let kept=null,counting=null
export function forget(){kept=counting=null}
const answer=body=>new Response(JSON.stringify(body),{headers:{'Content-Type':'application/json',
  'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}})
const usable=(body,now)=>Number.isSafeInteger(body?.at)&&body.at<=now&&now-body.at<FRESH
export async function rooms(request,env,url,now=Date.now(),cache=globalThis.caches?.default){
  if(request.method!=='GET')return new Response(null,{status:405})
  if(off(env))return new Response('off',{headers:{'Content-Type':'text/plain','Cache-Control':'no-store'}})
  if(usable(kept,now))return answer(kept)
  counting??=(async()=>{
    const key=new Request(url.origin+'/crowd/rooms')
    let body=await cache?.match(key).then(hit=>hit?.json()).catch(()=>null)
    if(usable(body,now))return {body,whole:true}
    // Each room says how many it holds at most, as it says how many are in it.
    let cap=CAP,whole=true
    const counts=await tally(Object.keys(cities),async(city,i)=>{
      try{
        const response=await room(env,city,i).fetch(new Request('https://room/count'))
        if(!response.ok)return 0
        const answer=await response.json()
        if(Number.isSafeInteger(answer.cap)&&answer.cap>0)cap=answer.cap
        return answer.n
      }catch{
        whole=false
        return 0
      }
    })
    body={cap,at:now,cities:counts}
    if(whole)await cache?.put(key,new Response(JSON.stringify(body),{headers:{'Content-Type':'application/json',
      'Cache-Control':'public, max-age='+FRESH/1000}})).catch(()=>{})
    return {body,whole}
  })()
  let counted
  try{
    counted=await counting
  }catch{
    return new Response(null,{status:503,headers:{'Cache-Control':'no-store'}})
  }finally{
    counting=null
  }
  if(counted.whole)kept=counted.body
  return answer(counted.body)
}

// A socket opened only to be closed with a reason the page can read, which
// a refused upgrade does not give.
function shut(code,reason){
  const [client,server]=Object.values(new WebSocketPair())
  server.accept()
  server.close(code,reason)
  return new Response(null,{status:101,webSocket:client})
}

export class CrowdRoom{
  constructor(state,env){
    this.env=env
    this.room=null
    this.sockets=new Set()
    this.timer=null
  }
  async fetch(request){
    const url=new URL(request.url)
    // How many are here, for /crowd/rooms: read, nothing made or begun.
    if(url.pathname==='/count')return Response.json({n:off(this.env)?0:this.room?.size??0,cap:CAP})
    if(off(this.env))return shut(OFF,'off')
    // Asked for by number but empty: the page goes where anyone would.
    if(url.searchParams.has('asked')&&!this.room?.size)return new Response(null,{status:409})
    const [,city,index]=url.pathname.split('/')
    this.room??=createRoom({city,index:Number(index)||0,verify:verifier(this.env)})
    if(this.room.size>=CAP)return new Response(null,{status:503})
    const [client,server]=Object.values(new WebSocketPair())
    server.accept()
    // Newer runtimes hand binary messages over as Blobs unless asked.
    server.binaryType='arraybuffer'
    const member=this.room.join({send:bytes=>{try{server.send(bytes)}catch{}}},Date.now())
    if(!member){server.close(1013,'full');return new Response(null,{status:101,webSocket:client})}
    this.sockets.add(server)
    let bad=0
    server.addEventListener('message',event=>{
      const ok=event.data instanceof ArrayBuffer&&this.room.receive(member,new Uint8Array(event.data),Date.now())
      if(!ok&&++bad>40)server.close(1008,'refused')
    })
    const gone=()=>{
      if(!this.sockets.delete(server))return
      this.room.leave(member)
      if(!this.sockets.size)this.stop()
    }
    server.addEventListener('close',gone)
    server.addEventListener('error',gone)
    this.timer??=setInterval(()=>this.tick(),1000/RATE)
    return new Response(null,{status:101,webSocket:client})
  }
  tick(){
    if(off(this.env)){
      for(const socket of this.sockets){try{socket.close(OFF,'off')}catch{}}
      this.sockets.clear()
      this.stop()
      return
    }
    this.room.step(Date.now())
  }
  stop(){
    clearInterval(this.timer)
    this.timer=null
  }
}
