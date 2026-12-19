// The rooms of each city, as the page, the Worker and the local server see
// them from outside: which room a page may ask for, how full each one is,
// and the link that brings a friend into the same one. Pure: no DOM, no
// Node, no globals.
//
// A city's players fill its rooms in turn, "manhattan-0", "manhattan-1"...
// (worker/crowd.js). A page may also ask for one room by its number
// (/crowd?city=manhattan&room=2): it joins that room if it has space, and
// a room with no one in it sends it the usual way, so the rooms in use stay
// the first ones and a count can stop at the first empty room.

// Most rooms in a city.
export const ROOMS=8

// The room a page asks for, from its query: {city, room}, with room null
// when none was asked; or null when the room asked for is not one: a city
// that is not known, or anything but a whole number from 0 to ROOMS-1.
// `cities` is the list of the cities' names.
export function requested(params,cities){
  const city=params.get('city'),room=params.get('room')
  if(room===null)return {city,room:null}
  if(!cities.includes(city)||!/^\d$/.test(room)||Number(room)>=ROOMS)return null
  return {city,room:Number(room)}
}

// How many are in each room of every city: {city: [count of room 0,
// count of room 1, ...]}, up to the first room with no one in it, which is
// not asked past. `count(city, index)` answers a promise of a room's count.
// The cities are asked at once, each one's rooms in turn.
export async function tally(cities,count){
  const counts=await Promise.all(cities.map(async city=>{
    const list=[]
    for(let i=0;i<ROOMS;i++){
      const n=await count(city,i)
      if(!(n>0))break
      list.push(n)
    }
    return list
  }))
  return Object.fromEntries(cities.map((city,i)=>[city,counts[i]]))
}

// The link to a room: this page's address, its fragment naming the city
// and the room as a player reads it, from 1: #room=manhattan-3 is the room
// numbered 2 here.
export function inviteLink(href,city,index){
  const url=new URL(href)
  url.search=''
  url.hash='room='+city+'-'+(index+1)
  return url.href
}

// The room a link asks for, {city, index}, or null. `cities`: the names a
// city may have.
export function invited(hash,cities){
  const found=/^#room=([a-z]+)-(\d)$/.exec(hash||'')
  if(!found||!cities.includes(found[1]))return null
  const index=Number(found[2])-1
  return index>=0&&index<ROOMS?{city:found[1],index}:null
}

// What the Multiplayer panel shows of the counts (worker/crowd.js `rooms`):
// `answer` {cap, cities: {city: [counts]}}, or null while there is none.
// `here` {city, index, people}: the room this page is in, or null. The
// page's own count of its room stands in for the answer's, which may be
// some seconds old, and its room is listed even where the count stopped
// short of it. Each room: {index, people, full, here}.
export function roomsOf(answer,city,here,cap=answer?.cap??200){
  const list=(answer?.cities?.[city]??[]).map((people,index)=>({index,people}))
  if(here&&here.city===city){
    const mine=list.find(r=>r.index===here.index)
    if(mine)mine.people=here.people
    else list.push({index:here.index,people:here.people})
  }
  list.sort((a,b)=>a.index-b.index)
  return list.map(r=>({...r,full:r.people>=cap,here:!!here&&here.city===city&&r.index===here.index}))
}

// Everyone in multiplayer in each city, and in all of them, from the same
// answer: {total, cities: {city: n}}.
export function totals(answer){
  const cities={}
  let total=0
  for(const [city,list] of Object.entries(answer?.cities??{})){
    cities[city]=list.reduce((sum,n)=>sum+n,0)
    total+=cities[city]
  }
  return {total,cities}
}

// What a page is told when it lands somewhere other than the room it
// asked for, or nothing. `asked` and `got` are room numbers; `why` is
// 'full' when the room it asked for was full, else it had emptied.
export function note(asked,got,why){
  if(asked===null||asked===got)return ''
  const n=asked+1
  if(why==='full')return got===null?'Room '+n+' is full':'Room '+n+' is full · You’re in room '+(got+1)
  return 'Room '+n+' has emptied · You’re in room '+(got+1)
}

// Which room a page asks for as it joins its city, and what the player is
// told of it. `asked`: a room from an invite, or null for the first with
// space. Once a room has been chosen, the page asks for it again as it
// joins again, and goes on as anyone if it has emptied; a choice that is
// full sends it back to the room it was in, if any, else on as anyone.
export function seeker(asked=null){
  let want=asked,chose=asked!==null,before=null,index=null
  return {
    // The room this page is in, or null.
    get index(){return index},
    // What the address asks for: '&room=N', or nothing.
    query:()=>want===null?'':'&room='+want,
    // Welcomed into `room`: the line for the player, if any.
    welcomed(room){
      index=room
      const said=chose?note(want,room,'empty'):''
      chose=false
      if(want!==null)want=room
      return said
    },
    // Out of the room, closed for `reason`: {said, now}, the line for the
    // player and whether to ask again at once rather than after a wait.
    closed(reason){
      index=null
      if(want===null||(reason!=='full'&&reason!=='room'))return {said:'',now:false}
      const said=chose&&reason==='full'?note(want,null,'full'):''
      want=reason==='full'&&want!==before?before:null
      chose=false;before=null
      return {said,now:true}
    },
    // The player chose room `to`: whether that is a move.
    join(to){
      if(!Number.isInteger(to)||to<0||to>=ROOMS||to===index)return false
      before=index;want=to;chose=true;index=null
      return true
    }
  }
}
