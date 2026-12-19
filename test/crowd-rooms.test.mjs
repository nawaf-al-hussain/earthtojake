// The rooms of each city from outside (src/crowd/rooms.js): which room a
// page may ask for, the Worker joining it (worker/crowd.js), and the count
// of every room the Multiplayer panel reads, with what it keeps.
import test from 'node:test'
import assert from 'node:assert/strict'
import {ROOMS,requested,tally,inviteLink,invited,roomsOf,totals,note,seeker} from '../src/crowd/rooms.js'
import {crowd,rooms,forget,FRESH,CrowdRoom} from '../worker/crowd.js'
import {CAP} from '../src/crowd/room.js'

const cities=['manhattan','sunset']
const query=s=>new URLSearchParams(s)

// A socket shut with a reason, as the Worker's runtime makes one: here the
// code and reason are kept, and the answer's status is the one it was
// given, which Node's own Response would not allow.
const shut=[]
globalThis.WebSocketPair=class{constructor(){
  const side={accept(){},close(code,reason){shut.push([code,reason])}}
  return {0:{},1:side}
}}
const Plain=globalThis.Response
globalThis.Response=class extends Plain{
  constructor(body,init){
    super(body,init?.status===101?{...init,status:200}:init)
    if(init?.status===101)Object.defineProperty(this,'status',{value:101})
  }
}
globalThis.Response.json=(data,init)=>new globalThis.Response(JSON.stringify(data),
  {...init,headers:{'Content-Type':'application/json',...init?.headers}})

test('a room is asked for only by a whole number below ROOMS, in a known city',()=>{
  assert.deepEqual(requested(query('city=manhattan'),cities),{city:'manhattan',room:null})
  assert.deepEqual(requested(query('city=elsewhere'),cities),{city:'elsewhere',room:null})
  assert.deepEqual(requested(query('city=manhattan&room=0'),cities),{city:'manhattan',room:0})
  assert.deepEqual(requested(query('city=sunset&room='+(ROOMS-1)),cities),{city:'sunset',room:ROOMS-1})
  for(const bad of ['city=manhattan&room='+ROOMS,'city=manhattan&room=9','city=manhattan&room=-1',
    'city=manhattan&room=1.5','city=manhattan&room=01','city=manhattan&room=','city=manhattan&room=%201',
    'city=manhattan&room=1e0','city=manhattan&room=0x1','city=elsewhere&room=1','room=1',
    'city=constructor&room=1','city=__proto__&room=1'])
    assert.equal(requested(query(bad),cities),null,bad)
})

test('the count stops at each city’s first empty room',async()=>{
  const asked=[]
  const counts={manhattan:[200,40,3,0,9],sunset:[0]}
  const got=await tally(cities,async(city,i)=>{asked.push(city+'-'+i);return counts[city][i]??0})
  assert.deepEqual(got,{manhattan:[200,40,3],sunset:[]})
  assert.deepEqual(asked.sort(),['manhattan-0','manhattan-1','manhattan-2','manhattan-3','sunset-0'])
  const full=await tally(['manhattan'],async()=>5)
  assert.equal(full.manhattan.length,ROOMS)
})

test('an invite names the city and the room as players number it, and only a real one is read back',()=>{
  const link=inviteLink('https://swing.example/?map=1&x=2#c=1m.abc','manhattan',2)
  assert.equal(link,'https://swing.example/#room=manhattan-3')
  assert.deepEqual(invited(new URL(link).hash,cities),{city:'manhattan',index:2})
  assert.deepEqual(invited('#room=sunset-1',cities),{city:'sunset',index:0})
  for(const bad of ['','#','#room=manhattan-0','#room=manhattan-9','#room=elsewhere-1','#room=manhattan-12',
    '#c=1m.abc','#room=manhattan-1&x','#room=Manhattan-1'])
    assert.equal(invited(bad,cities),null,bad)
})

test('the panel lists a city’s rooms, its own room counted by the page, and marks the full ones',()=>{
  const answer={cap:60,cities:{manhattan:[60,35,12],sunset:[4]}}
  assert.deepEqual(roomsOf(answer,'manhattan',{city:'manhattan',index:1,people:36}),[
    {index:0,people:60,full:true,here:false},
    {index:1,people:36,full:false,here:true},
    {index:2,people:12,full:false,here:false}])
  // A room the count stopped short of, because it filled after the count.
  assert.deepEqual(roomsOf(answer,'sunset',{city:'sunset',index:1,people:1}).map(r=>[r.index,r.people,r.here]),
    [[0,4,false],[1,1,true]])
  // Before any answer, the page's own room alone.
  assert.deepEqual(roomsOf(null,'sunset',{city:'sunset',index:0,people:1}),[{index:0,people:1,full:false,here:true}])
  assert.deepEqual(roomsOf(null,'sunset',null),[])
  assert.deepEqual(totals(answer),{total:111,cities:{manhattan:107,sunset:4}})
  assert.deepEqual(totals(null),{total:0,cities:{}})
})

test('a page landing elsewhere than it asked is told why',()=>{
  assert.equal(note(null,0),'')
  assert.equal(note(2,2),'')
  assert.equal(note(2,null,'full'),'Room 3 is full')
  assert.equal(note(2,0,'full'),'Room 3 is full · You’re in room 1')
  assert.equal(note(4,1),'Room 5 has emptied · You’re in room 2')
})

// A city's rooms as Durable Objects, recording every call.
function house(counts,{full=[]}={}){
  const calls=[]
  return {calls,CROWD_ROOM:{idFromName:name=>name,get:name=>({async fetch(request){
    const url=new URL(request.url)
    calls.push(name+(url.pathname==='/count'?' count':url.search))
    const [city,i]=name.split('-')
    const n=counts[city]?.[Number(i)]??0
    if(url.pathname==='/count')return Response.json({n})
    if(full.includes(name))return new Response(null,{status:503})
    if(url.searchParams.has('asked')&&!n)return new Response(null,{status:409})
    return new Response('joined '+name)
  }})}}
}
const join=(env,query)=>{
  const url=new URL('https://game.example/crowd?'+query)
  return crowd(new Request(url,{headers:{Upgrade:'websocket',Origin:'https://game.example'}}),env,url)
}

test('a page asking for a room joins it if there is space, and is told when it is full',async()=>{
  const env=house({manhattan:[60,35,12]},{full:['manhattan-0']})
  assert.equal(await (await join(env,'city=manhattan&room=2')).text(),'joined manhattan-2')
  assert.deepEqual(env.calls,['manhattan-2?asked'])
  shut.length=0
  env.calls.length=0
  const full=await join(env,'city=manhattan&room=0')
  assert.equal(full.status,101)
  assert.deepEqual(shut,[[1013,'full']])
  assert.deepEqual(env.calls,['manhattan-0?asked'])
})

test('a page asking for an empty room is placed as anyone, so rooms in use stay the first ones',async()=>{
  const env=house({manhattan:[60,35]},{full:['manhattan-0']})
  assert.equal(await (await join(env,'city=manhattan&room=5')).text(),'joined manhattan-1')
  assert.deepEqual(env.calls,['manhattan-5?asked','manhattan-0','manhattan-1'])
})

test('a room that is not one is refused before any room is asked',async()=>{
  const env=house({manhattan:[1]})
  shut.length=0
  for(const q of ['city=manhattan&room=8','city=manhattan&room=x','city=nowhere&room=1']){
    const response=await join(env,q)
    assert.equal(response.status,101)
  }
  assert.deepEqual(shut,[[1008,'room'],[1008,'room'],[1008,'room']])
  assert.deepEqual(env.calls,[])
})

// A location's cache, as the Cache API keeps answers.
function store(){
  const kept=new Map()
  return {kept,async match(key){return kept.get(key.url)?.clone()},async put(key,response){kept.set(key.url,response.clone())}}
}
const count=(env,now,cache)=>{
  const url=new URL('https://game.example/crowd/rooms')
  return rooms(new Request(url),env,url,now,cache)
}

test('the count answers every room in use, and is not kept by browsers',async()=>{
  forget()
  const env=house({manhattan:[60,35,12],sunset:[4]})
  const response=await count(env,1000,store())
  assert.equal(response.status,200)
  assert.equal(response.headers.get('Cache-Control'),'no-store')
  assert.deepEqual(await response.json(),{cap:CAP,at:1000,cities:{manhattan:[60,35,12],sunset:[4]}})
  assert.deepEqual(env.calls.sort(),['manhattan-0 count','manhattan-1 count','manhattan-2 count','manhattan-3 count',
    'sunset-0 count','sunset-1 count'])
})

test('the count is kept for FRESH ms, and many asking at once cost one count',async()=>{
  forget()
  const env=house({manhattan:[3]})
  const cache=store()
  const answers=await Promise.all(Array.from({length:20},()=>count(env,1000,cache)))
  assert.ok(answers.every(r=>r.status===200))
  assert.equal(env.calls.length,3)   // manhattan-0, manhattan-1, sunset-0
  await count(env,1000+FRESH-1,cache)
  assert.equal(env.calls.length,3)
  // Another instance in the same location finds it in the cache.
  forget()
  assert.equal((await (await count(env,1000+FRESH-1,cache)).json()).at,1000)
  assert.equal(env.calls.length,3)
  const [[,stored]]=cache.kept
  assert.equal(stored.headers.get('Cache-Control'),'public, max-age='+FRESH/1000)
  // Past FRESH it is counted again.
  forget()
  assert.equal((await (await count(env,1000+FRESH,cache)).json()).at,1000+FRESH)
  assert.equal(env.calls.length,6)
})

test('with the crowd off the count says so and wakes no room',async()=>{
  forget()
  let asked=0
  const ROOM={idFromName(){asked++},get(){asked++}}
  for(const env of [{CROWD_ROOM:ROOM,CROWD:'off'},{}]){
    const response=await count(env,1000,store())
    assert.equal(response.status,200)
    assert.equal(await response.text(),'off')
    assert.equal(response.headers.get('Cache-Control'),'no-store')
  }
  assert.equal(asked,0)
  // Reached through the Worker's crowd route as well.
  const url=new URL('https://game.example/crowd/rooms')
  assert.equal(await (await crowd(new Request(url),{CROWD_ROOM:ROOM,CROWD:'off'},url)).text(),'off')
  assert.equal(asked,0)
})

test('a room that cannot answer counts as empty, the others are still shown, and a later ask counts again',async()=>{
  forget()
  const counts={'manhattan-0':60,'manhattan-1':35,'sunset-0':4},failing=new Set(['manhattan-1'])
  const calls=[]
  const env={CROWD_ROOM:{idFromName:n=>n,get:name=>({async fetch(){
    calls.push(name)
    if(failing.has(name))throw new Error('Durable Object reset because its code was updated.')
    return Response.json({n:counts[name]??0,cap:200})
  }})}}
  const cache=store()
  const first=await count(env,1000,cache)
  assert.equal(first.status,200)
  assert.deepEqual(await first.json(),{cap:200,at:1000,cities:{manhattan:[60],sunset:[4]}})
  // Not kept, here or in the location's cache: a later ask counts again.
  assert.equal(cache.kept.size,0)
  const before=calls.length
  failing.clear()
  const second=await count(env,1001,cache)
  assert.ok(calls.length>before)
  assert.deepEqual(await second.json(),{cap:200,at:1001,cities:{manhattan:[60,35],sunset:[4]}})
  assert.equal(cache.kept.size,1)
})

test('when every room fails the count still answers, with no one in',async()=>{
  forget()
  const env={CROWD_ROOM:{idFromName:n=>n,get:()=>({async fetch(){throw new Error('gone')}})}}
  const response=await count(env,1000,store())
  assert.equal(response.status,200)
  assert.deepEqual(await response.json(),{cap:CAP,at:1000,cities:{manhattan:[],sunset:[]}})
})

test('a room asked how many are in it makes nothing and starts nothing',async()=>{
  const room=new CrowdRoom({},{CROWD_ROOM:{}})
  const response=await room.fetch(new Request('https://room/count'))
  assert.deepEqual(await response.json(),{n:0,cap:CAP})
  assert.equal(room.room,null)
  const asked=await room.fetch(new Request('https://room/manhattan/3?asked',{headers:{Upgrade:'websocket'}}))
  assert.equal(asked.status,409)
  assert.equal(room.room,null)
  assert.equal(room.timer,null)
})

test('a chosen room is asked for, kept on joining again, and left for the one before when full',()=>{
  const seek=seeker()
  assert.equal(seek.query(),'')
  assert.equal(seek.welcomed(0),'')
  assert.equal(seek.index,0)
  // Dropped and back, as anyone: no room asked for.
  assert.deepEqual(seek.closed(''),{said:'',now:false})
  assert.equal(seek.query(),'')
  seek.welcomed(1)
  // The player's own room is no move; a room that is not one neither.
  assert.equal(seek.join(1),false)
  assert.equal(seek.join(ROOMS),false)
  assert.equal(seek.join(2),true)
  assert.equal(seek.index,null)
  assert.equal(seek.query(),'&room=2')
  assert.equal(seek.welcomed(2),'')
  // Dropped later, it asks for the same room again, quietly.
  assert.deepEqual(seek.closed(''),{said:'',now:false})
  assert.equal(seek.query(),'&room=2')
  assert.equal(seek.welcomed(0),'')
  // A full choice: told, and back to the room it was in, at once.
  seek.welcomed(1)
  seek.join(0)
  assert.deepEqual(seek.closed('full'),{said:'Room 1 is full',now:true})
  assert.equal(seek.query(),'&room=1')
  // That one full meanwhile too: on as anyone, quietly.
  assert.deepEqual(seek.closed('full'),{said:'',now:true})
  assert.equal(seek.query(),'')
  assert.deepEqual(seek.closed('full'),{said:'',now:false})
})

test('an invite asks for its room once, and goes on as anyone if it is full or has emptied',()=>{
  const full=seeker(2)
  assert.equal(full.query(),'&room=2')
  assert.deepEqual(full.closed('full'),{said:'Room 3 is full',now:true})
  assert.equal(full.query(),'')
  assert.equal(full.welcomed(0),'')
  const emptied=seeker(4)
  assert.equal(emptied.welcomed(1),'Room 5 has emptied · You’re in room 2')
  assert.equal(emptied.welcomed(1),'')
  const there=seeker(1)
  assert.equal(there.welcomed(1),'')
  // A room the server does not know of: on as anyone, with nothing said.
  assert.deepEqual(seeker(3).closed('room'),{said:'',now:true})
})

test('the count gives the most a room holds as the rooms say it',async()=>{
  forget()
  const env={CROWD_ROOM:{idFromName:n=>n,get:name=>({async fetch(){return Response.json({n:name==='manhattan-0'?5:0,cap:60})}})}}
  assert.deepEqual(await (await count(env,1000,store())).json(),{cap:60,at:1000,cities:{manhattan:[5],sunset:[]}})
})
