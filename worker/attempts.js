// One record per race attempt, sent by the game when the attempt ends: the
// checkpoints reached, the time at each, how it ended and the look it was
// run in (person, outfit and rope color, as known short ids, or none from a
// page loaded before they were sent). IDs are hashed as /play hashes them,
// so attempts join to their play session. There are no positions, inputs or
// network addresses here, and no read endpoint.
import {digest} from './activity.js'
import {courses,courseOf} from './courses.js'
import {lookIn} from '../src/game/look.js'
import {trouble} from './trouble.js'

const uuid=/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/
const validID=id=>typeof id==='string'&&uuid.test(id)
const within=(n,max)=>Number.isSafeInteger(n)&&n>=0&&n<=max
const date=ms=>new Date(ms).toISOString().slice(0,10)
// A run's own clock stops while the page is hidden or paused, and the race
// calls a run off long before either bound.
const longest=360000, stuck=60000
// An attempt that waits (hidden, idle) may still go on; the others are final.
export const ends=['finish','restart','strayed','timeout','idle','hidden','lost']
const keys=['version','attempt','session','player','revision','course','physics','input','assist','tier',
  'number','veteran','end','splits','elapsed_cs','breaks','missed']

// `course`: the one the attempt names, a city's or a published one's
// (courses.js), looked up by the caller.
export function valid(p,course=courses.get(p?.course)){
  if(!p||typeof p!=='object'||Array.isArray(p))return false
  const look=lookIn(p)
  if(!look||Object.keys(p).length!==keys.length+(look.person?3:0)||!keys.every(k=>k in p))return false
  if(p.version!==1||![p.attempt,p.session,p.player].every(validID)||
     new Set([p.attempt,p.session,p.player]).size!==3||
     !within(p.revision,1000)||!p.revision||!course||course.version!==p.course||
     typeof p.physics!=='string'||!/^\d{1,3}(\.\d{1,3}){0,3}$/.test(p.physics)||
     !['keyboard','touch','gamepad'].includes(p.input)||!within(p.assist,1)||!['low','high'].includes(p.tier)||
     !within(p.number,10000)||!p.number||!within(p.veteran,1)||!ends.includes(p.end)||
     !within(p.breaks,1000)||!within(p.missed,10000)||!within(p.elapsed_cs,longest)||
     !Array.isArray(p.splits))return false
  // The splits of the course's own checkpoints.
  const {rings,fastest}=course
  if(p.splits.length>rings.length)return false
  // Each checkpoint in order, no faster than the course allows.
  let last=0
  for(let i=0;i<p.splits.length;i++){
    const s=p.splits[i]
    if(!within(s,longest)||s-last<Math.max(1,fastest[i]))return false
    last=s
  }
  const finished=p.splits.length===rings.length
  if(finished!==(p.end==='finish'))return false
  return p.elapsed_cs>=last&&p.elapsed_cs-last<=stuck&&(!finished||p.elapsed_cs===last)
}

const fields=['attempt_id','session_id','player_id','day','received_at','course','physics','input_type','assist','tier',
  'number','veteran','end_reason','rings','splits','time_cs','elapsed_cs','since_ring_cs','breaks','missed','revision',
  'person','outfit','rope']
const updates=['received_at','end_reason','rings','splits','time_cs','elapsed_cs','since_ring_cs','breaks','missed','revision',
  'person','outfit','rope']
// A later record replaces one that waited, from the same browser and
// session, and never goes back.
const upsert=`INSERT INTO race_attempts (${fields.join(',')}) VALUES (${fields.map(()=>'?').join(',')})
  ON CONFLICT(attempt_id) DO UPDATE SET ${updates.map(k=>k+'=excluded.'+k).join(',')}
  WHERE excluded.player_id=race_attempts.player_id AND excluded.session_id=race_attempts.session_id
    AND race_attempts.end_reason IN ('idle','hidden')
    AND excluded.revision>race_attempts.revision
    AND excluded.rings>=race_attempts.rings AND excluded.elapsed_cs>=race_attempts.elapsed_cs`

function reply(status){
  return new Response(null,{status,headers:{'Cache-Control':'no-store'}})
}

// `send` (tally.js), when given, takes the record to be written a few
// seconds later with others. `play`: the database published courses are
// read from, when it is not `db`; `remember`, to keep those found for a
// little while (courses.js).
export async function attempts(request,db,now=Date.now(),{send,play=db,remember=false}={}){
  const size=Number(request.headers.get('Content-Length'))
  if(!db||request.method!=='POST'||request.headers.get('Origin')!==new URL(request.url).origin||
    request.headers.get('Content-Type')?.split(';')[0]!=='application/json'||
    !within(size,1024)||!size)return reply(404)
  const p=await request.json().catch(()=>null)
  // A published course's attempts are kept as the cities' are, under its key.
  const course=await courseOf(play,p?.course,remember?now:undefined).catch(()=>null)
  if(!valid(p,course))return reply(400)
  try{
    const [attempt,session,player]=await Promise.all([digest(p.attempt),digest(p.session),digest(p.player)])
    const last=p.splits.at(-1)||0,finished=p.end==='finish',look=lookIn(p)
    const values=[attempt,session,player,date(now),Math.floor(now/1000),p.course,p.physics,p.input,
      p.assist,p.tier,p.number,p.veteran,p.end,p.splits.length,JSON.stringify(p.splits),finished?last:null,
      p.elapsed_cs,p.elapsed_cs-last,p.breaks,p.missed,p.revision,look.person,look.outfit,look.rope]
    if(send){
      send([{table:'attempt',row:Object.fromEntries(fields.map((k,i)=>[k,values[i]]))}])
      return reply(204)
    }
    await db.prepare(upsert).bind(...values).run()
    return reply(204)
  }catch(error){
    // A database without the table yet: drop the record, quietly.
    if(/no such table/i.test(String(error?.message)))return reply(204)
    trouble('attempt',error)
    return reply(503)
  }
}
