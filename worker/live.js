// How many are playing right now, for the count in the corner of the game:
// the browsers whose play counts said, in the last 75 seconds, that they
// were in play in a tab on show. A game in play reports every 30 seconds
// and says so when it stops, so 75 seconds covers two reports and a late
// one. Only the number leaves: no row, ID or time of anyone's play.
//
// The count reads only the rows written in that window, through the
// play_recent index on updated_at (worker/play.sql). A database made
// before the index still answers, by reading every row. The answer is the
// same for everyone: it is counted at most once every ten seconds for the
// whole game and stored (race_stats, key 'live'), each location shares the
// stored answer for what is left of its ten seconds, and the database sees
// one row read per location in that time, however many are looking. A
// database without race_stats counts for each location, as before.
//
// Where the play records have a database of their own (the Worker's STATS),
// the answer is stored there, in live_stats (worker/stats.sql), so the
// count never touches the race's database. Each instance of the Worker also
// keeps the answer in memory for what is left of its ten seconds.
import {trouble} from './trouble.js'

export const span=75, fresh=10
const query='SELECT COUNT(DISTINCT player_id) AS n FROM play_sessions WHERE live=1 AND updated_at>?'
export const stores=['race_stats','live_stats']
const stored=table=>`SELECT value,at FROM ${table} WHERE key='live'`
// Counts and stores, unless another request has stored a fresh answer
// meanwhile (then nothing is returned). One stored in the future, as after
// a clock step, is not trusted.
const recount=table=>`INSERT INTO ${table} (key,value,at) SELECT 'live',(${query}),?2 WHERE true
  ON CONFLICT(key) DO UPDATE SET value=excluded.value,at=excluded.at WHERE ${table}.at<=?3 OR ${table}.at>?2
  RETURNING value,at`
const usable=(row,seconds)=>Number.isSafeInteger(row?.value)&&Number.isSafeInteger(row?.at)&&
  seconds-row.at<fresh&&row.at<=seconds

async function counted(db,seconds,table){
  let row=await db.prepare(stored(table)).first().catch(()=>undefined)
  if(row===undefined){
    // No race_stats: count here.
    const n=await db.prepare(query).bind(seconds-span).first()
    return {live:Number(n?.n)||0,at:seconds}
  }
  if(!usable(row,seconds)){
    row=await db.prepare(recount(table)).bind(seconds-span,seconds,seconds-fresh).first()??await db.prepare(stored(table)).first()
  }
  return {live:Number(row?.value)||0,at:Math.min(row?.at??seconds,seconds)}
}

function json(status,body,age=0){
  return new Response(body===undefined?null:JSON.stringify(body),{status,headers:{
    ...(body===undefined?{}:{'Content-Type':'application/json'}),
    // A browser may keep an answer only as long as it has left of its ten
    // seconds, so a count is never more than ten seconds old.
    'Cache-Control':age>0?'public, max-age='+age:'no-store','X-Content-Type-Options':'nosniff'}})
}

// GET /play/live  {live: browsers in play now, at: when counted, in seconds}
// Without a database it answers 204, and the game shows no count.
// `store`: the table the answer is stored in, race_stats or live_stats.
const memory=new WeakMap
const good=(answer,seconds)=>Number.isSafeInteger(answer?.live)&&Number.isSafeInteger(answer?.at)&&
  seconds-answer.at<fresh&&answer.at<=seconds
export async function live(request,db,now=Date.now(),cache=globalThis.caches?.default,{store='race_stats'}={}){
  if(request.method!=='GET')return json(404)
  if(!db)return json(204)
  const table=stores.includes(store)?store:'race_stats'
  const seconds=Math.floor(now/1000)
  // This instance's own copy, beside the location's cache.
  const kept=cache?memory.get(cache):null
  let answer=kept?.db===db?kept.answer:null
  if(!good(answer,seconds)){
    const key=new Request(new URL('/play/live',request.url))
    answer=await cache?.match(key).then(hit=>hit?.json()).catch(()=>null)
    if(!good(answer,seconds)){
      try{
        answer=await counted(db,seconds,table)
      }catch(error){
        trouble('live',error)
        return json(503,{error:'busy'})
      }
      await cache?.put(key,json(200,answer,fresh)).catch(()=>{})
    }
    if(cache)memory.set(cache,{db,answer})
  }
  return json(200,answer,fresh-(seconds-answer.at))
}
