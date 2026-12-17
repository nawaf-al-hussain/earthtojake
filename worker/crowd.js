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
// a full room answers 503 and the next is asked. Only this game's own pages
// may join (their Origin), and the room's own rate and size limits apply to
// every message (room.receive).
//
// A name a player asks to show is checked here as the leaderboard checks one
// (race.js `shown`), against the leaderboard's database, once for each name
// sent and never on the tick. Without the database, or when it fails or is
// slow, no name is shown: the room never passes on a name unchecked.
import {createRoom,cities,CAP} from '../src/crowd/room.js'
import {RATE,OFF} from '../src/crowd/wire.js'
import {shown} from './race.js'

const ROOMS=8   // most rooms per city
const off=env=>!env.CROWD_ROOM||env.CROWD==='off'
// The room's check of a name: the name to show, or null.
export const verifier=env=>async (name,key)=>env.PLAY?shown(env.PLAY,name,key):null

export async function crowd(request,env,url){
  // Asked plainly, the route says whether there is a crowd here: "on" or
  // "off", an answer either way. A page asks this before it opens a socket,
  // so a site without the crowd is never asked for one.
  if(request.headers.get('Upgrade')!=='websocket'){
    return new Response(off(env)?'off':'on',{headers:{'Content-Type':'text/plain','Cache-Control':'no-store'}})
  }
  if(request.headers.get('Origin')!==url.origin)return new Response(null,{status:403})
  if(off(env))return shut(OFF,'off')
  const asked=url.searchParams.get('city')
  const city=Object.hasOwn(cities,asked)?asked:'manhattan'
  // A page may pin its room (?room=N, as a link shared between friends does):
  // that room first, and the usual fill-in-turn if it is full or out of range.
  const pin=/^\d{1,2}$/.test(url.searchParams.get('room')??'')?Number(url.searchParams.get('room')):null
  const order=pin!==null&&pin<ROOMS?[pin,...Array.from({length:ROOMS},(_,i)=>i).filter(i=>i!==pin)]
    :Array.from({length:ROOMS},(_,i)=>i)
  for(const i of order){
    const room=env.CROWD_ROOM.get(env.CROWD_ROOM.idFromName(city+'-'+i))
    const response=await room.fetch(new Request('https://room/'+city+'/'+i,{headers:{Upgrade:'websocket'}}))
    if(response.status!==503)return response
  }
  return shut(1013,'full')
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
    if(off(this.env))return shut(OFF,'off')
    const [,city,index]=new URL(request.url).pathname.split('/')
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
