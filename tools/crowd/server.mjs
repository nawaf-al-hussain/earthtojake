// Try the crowd locally: serve a build through the Worker, as
// scripts/serve.mjs does, and run the crowd's rooms on the same port at
// /crowd, with stand-in players replaying recorded flights. Not for release:
// the rooms' logic (src/crowd/room.js) is what a hosted version would run.
//
//   node tools/crowd/server.mjs [--build build] [--port 4173] [--host 127.0.0.1]
//     [--bots 50] [--rooms 60,35,12] [--cap N] [--live] [--tracks out/crowd/tracks.json]
//     [--log 10] [--pauses 0] [--board]
//
// A page asks for a city's room at /crowd?city=manhattan, or for one room
// by number with &room=N, as the Worker answers them (worker/crowd.js). A
// page may also ask for its room to hold `&bots=N` stand-ins (0 to 300),
// for trying. /crowd/rooms counts the rooms through the Worker's own code.
// No request reaches anything outside this server, and nothing is stored.
//
// --rooms opens that many rooms in each city at the start, each holding as
// many stand-ins as given, in place of --bots in the first. Stand-ins then
// count towards a room's --cap as people do, so a room can be seen full.
// --live answers the count of players in the corner (/play/live) with
// everyone in the rooms, stand-ins too, where the board would count only
// the pages playing.
//
// --board adds a leaderboard kept in memory until the server stops, as
// scripts/serve.mjs does. Names are then checked as the hosted rooms check
// them (worker/crowd.js), against that board. Without it, names are checked
// by the rules a name must meet by itself (src/game/routes/names.js) and
// nothing more: with no one to ask, a reserved name is refused.
import {readFileSync,existsSync} from 'node:fs'
import {parseArgs} from 'node:util'
import {serve} from '../../scripts/serve.mjs'
import {createLobby,createRoom,cities,CAP} from '../../src/crowd/room.js'
import {requested} from '../../src/crowd/rooms.js'
import {RATE} from '../../src/crowd/wire.js'
import {check} from '../../src/game/routes/names.js'
import worker from '../../worker/index.js'
import {verifier} from '../../worker/crowd.js'
import {upgrade} from './socket.mjs'
import {createBots} from './bots.mjs'

const {values:opt}=parseArgs({options:{build:{type:'string',default:'build'},port:{type:'string',default:'4173'},
  host:{type:'string',default:process.env.HOST||'127.0.0.1'},bots:{type:'string',default:'50'},
  tracks:{type:'string',default:'out/crowd/tracks.json'},log:{type:'string',default:'10'},cap:{type:'string'},
  gather:{type:'string'},profile:{type:'string'},pauses:{type:'string',default:'0'},board:{type:'boolean'},
  rooms:{type:'string'},live:{type:'boolean'},help:{type:'boolean'}}})
if(opt.help){
  console.log('node tools/crowd/server.mjs [--build build] [--port 4173] [--host 127.0.0.1] [--bots 50] [--rooms N,N,...] [--live] [--tracks FILE] [--log S] [--cap N] [--gather X,Z,R[,Y]] [--profile FILE] [--pauses SHARE] [--board]')
  console.log('  --pauses has that share of stand-ins (0 to 1) pause now and then, as a page does.')
  console.log('  --rooms opens a room a number, each with that many stand-ins, who count towards --cap.')
  console.log('  --live answers the count of players with everyone in the rooms.')
  console.log('  --profile places stand-ins as players really are (bots.mjs), where a city has race flights.')
  console.log('  --gather moves every stand-in\'s flight to pass within R m of X,Z: the worst case, for measuring.')
  process.exit(0)
}
const tracks=existsSync(opt.tracks)?JSON.parse(readFileSync(opt.tracks,'utf8')):{}
const cap=Number(opt.cap||CAP)
const gather=opt.gather?opt.gather.split(',').map(Number):null
const profile=opt.profile&&existsSync(opt.profile)?JSON.parse(readFileSync(opt.profile,'utf8')):null
const pausing=Math.max(0,Math.min(1,Number(opt.pauses)||0))
const fill=Math.max(0,Math.min(300,Number(opt.bots)|0))
const fills=opt.rooms?opt.rooms.split(',').map(n=>Math.max(0,Math.min(300,Number(n)|0))):null
// How full a room is: its people, and with --rooms its stand-ins too.
const load=room=>room.size+(fills?room.bots?.count??0:0)
// The rooms are this server's: the Worker's code reaches them as it would
// its Durable Objects, here only to ask how many are in one. The board,
// when asked for, is the one the Worker's own routes read and write.
const bindings={CROWD_ROOM:{idFromName:name=>name,get:name=>({async fetch(){
  const [,city,index]=/^(\w+)-(\d+)$/.exec(name)??[]
  const room=lobby.at(city,Number(index))
  return Response.json({n:room?load(room):0,cap})
}})}}
if(opt.board)bindings.PLAY=(await import('../../test/d1.mjs')).database().db
const alone=async name=>{
  const named=check(name)
  return named.error||named.reserved?null:named.name
}
// A stand-in has no key to ask the board with: its name is checked alone.
const asked=opt.board?verifier(bindings):null
const verify=(name,key)=>asked&&key?asked(name,key):alone(name)
// The first room of each city carries the stand-ins, or with --rooms the
// rooms opened at the start; rooms opened for overflow hold only people.
function make(city,index){
  const room=createRoom({city,index,cap,verify})
  const n=fills?fills[index]??0:index===0?fill:0
  if(n||!fills&&index===0){
    room.bots=createBots(tracks[city]||[],room,{gather,profile,pausing})
    room.bots.set(n)
  }
  return room
}
const lobby=createLobby({cap,load,make})
for(const city of Object.keys(cities)){
  if(fills)lobby.rooms.set(city,fills.map((n,i)=>make(city,i)))
  else lobby.place(city)
}

// Asked plainly, /crowd is answered by the Worker's own code (worker/crowd.js),
// which says "on" where rooms are bound: here the rooms are this server's.
const server=await serve(opt.build,Number(opt.port),opt.host,bindings,opt.live?request=>{
  if(new URL(request.url).pathname!=='/play/live')return null
  const live=lobby.all().reduce((n,room)=>n+room.size+(room.bots?.count??0),0)
  return Response.json({live,at:Math.floor(Date.now()/1000)},{headers:{'Cache-Control':'no-store'}})
}:null)
// The board's scheduled recount, as the Worker config runs it when deployed.
if(opt.board){
  const recount=()=>worker.scheduled({},bindings,{waitUntil:work=>work.catch(()=>{})})
  recount()
  setInterval(recount,600000).unref()
}
let opened=0,closed=0,refused=0
server.on('upgrade',(req,socket)=>{
  socket.on('error',()=>{})
  const url=new URL(req.url,'http://x')
  // Only this page's own origin may join, and only at /crowd.
  const origin=req.headers.origin
  let host=null
  try{host=origin&&new URL(origin).host}catch{}
  if(url.pathname!=='/crowd'||(origin&&host!==req.headers.host)){
    socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n')
    return
  }
  const conn=upgrade(req,socket,{most:64})
  if(!conn)return
  // A room asked for by number, as the Worker takes one: not a room,
  // refused; full, said so; empty or not open, placed as anyone.
  const pick=requested(url.searchParams,Object.keys(cities))
  if(!pick)return conn.close(1008,'room')
  let room=pick.room===null?null:lobby.at(pick.city,pick.room)
  if(room&&load(room)>=cap)return conn.close(1013,'full')
  if(!room||!load(room))room=lobby.place(pick.city)
  const asked=url.searchParams.get('bots')
  if(asked!==null&&room.bots&&/^\d{1,3}$/.test(asked))room.bots.set(Math.min(300,Number(asked)))
  const member=load(room)<cap?room.join(conn,Date.now()):null
  if(!member){conn.close(1013,'full');return}
  opened++
  conn.onMessage=bytes=>{
    if(!room.receive(member,bytes,Date.now())&&++member.bad>40)conn.close(1008)
  }
  member.bad=0
  conn.onClose=()=>{closed++;room.leave(member)}
})

// Every room ticks together, RATE times a second.
setInterval(()=>{
  const now=Date.now()
  for(const room of lobby.all())room.step(now)
},1000/RATE)

let last=Date.now()
if(Number(opt.log)>0)setInterval(()=>{
  const now=Date.now(),span=(now-last)/1000
  last=now
  const lines=lobby.all().map(r=>{
    const people=[...r.members]
    const down=people.reduce((s,m)=>s+m.bytes,0)
    for(const m of people)m.bytes=0
    return r.city+'-'+r.index+': '+r.size+' people, '+(r.bots?.count??0)+' bots'+
      (people.length?', down '+Math.round(down/span/people.length)+' B/s each':'')
  })
  console.log(new Date().toISOString().slice(11,19)+' '+lines.join('; ')+' (joined '+opened+', left '+closed+')')
},Number(opt.log)*1000).unref()

console.log('Serving out/'+opt.build+' with the crowd on http://'+opt.host+':'+server.address().port+'/ ('+(fills?'rooms of '+fills.join(', ')+' bots':fill+' bots')+' a city, at most '+cap+' a room; tracks: '+
  Object.entries(tracks).map(([c,t])=>c+' '+t.length).join(', ')+(profile?'; placed as players are':'')+')')
