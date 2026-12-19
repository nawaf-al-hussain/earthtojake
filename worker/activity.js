// One cumulative record per game session. Only the dates, the totals and the
// look played in (person, outfit and rope color, as known short ids, or none
// from a page loaded before they were sent) go to storage, never a path
// through the city, a list of actions or a network ID.
import {lookIn} from '../src/game/look.js'
import {trouble} from './trouble.js'
const counts=['swings','dives','jumps','climbs','resets','challenges','finishes','shares']
const clocks=['swing_ms','run_ms','air_ms','climb_ms','swim_ms']
const metrics=['active_ms','frames',...counts,'metres','peak_cms',...clocks]
const updates=['updated_at','revision','live',...metrics,'person','outfit','rope']
const fields=['session_id','player_id','day','started_at','input_type',...updates]
const statement=skip=>{
  const keep=k=>k!==skip
  return `INSERT INTO play_sessions (${fields.filter(keep).join(',')})
  VALUES (${fields.filter(keep).map(()=>'?').join(',')})
  ON CONFLICT(session_id) DO UPDATE SET ${updates.filter(keep).map(k=>k+'=excluded.'+k).join(',')}
  WHERE excluded.player_id=play_sessions.player_id
    AND excluded.revision>play_sessions.revision
    AND excluded.active_ms>=play_sessions.active_ms`
}
const snapshot=statement()
// A database made before shares were counted keeps working until its
// column is added: see "Play counts" in README.md.
const legacy=statement('shares')
const uuid=/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/
const validID=id=>typeof id==='string'&&uuid.test(id)
const within=(n,max)=>Number.isSafeInteger(n)&&n>=0&&n<=max
const date=ms=>new Date(ms).toISOString().slice(0,10)
const day=86400000

export function valid(p){
  const look=p&&typeof p==='object'&&!Array.isArray(p)?lookIn(p):null
  if(!look||p.version!==1||!validID(p.session)||!validID(p.player)||p.player===p.session||
     !['keyboard','touch','gamepad'].includes(p.input)||
     !within(p.revision,100000)||!p.revision||!within(p.live,1)||
     !within(p.active_ms,day)||!p.active_ms||
     Object.keys(p).length!==6+metrics.length+(look.person?3:0))return false
  const seconds=Math.ceil(p.active_ms/1000)
  return counts.every(k=>within(p[k],60*seconds))&&p.finishes<=p.challenges&&
    within(p.frames,400*seconds)&&within(p.metres,160*seconds)&&within(p.peak_cms,16000)&&
    clocks.every(k=>within(p[k],p.active_ms))&&
    Math.abs(clocks.reduce((s,k)=>s+p[k],0)-p.active_ms)<=3
}

// The salt keeps the game's first name: stored IDs depend on it.
export async function digest(id){
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('2.5D/play/v1/'+id))
  return Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('')
}

function reply(status){
  return new Response(null,{status,headers:{'Cache-Control':'no-store'}})
}

// `send` (tally.js), when given, takes the record to be written a few
// seconds later with others, and the request is answered at once.
export async function activity(request,db,now=Date.now(),{send}={}){
  const size=Number(request.headers.get('Content-Length'))
  if(!db||request.method!=='POST'||request.headers.get('Origin')!==new URL(request.url).origin||
    request.headers.get('Content-Type')?.split(';')[0]!=='application/json'||
    !within(size,1024)||!size)return reply(404)
  const p=await request.json().catch(()=>null)
  // A page loaded before shares were counted sends none.
  if(p&&typeof p==='object'&&!('shares' in p))p.shares=0
  if(!valid(p))return reply(400)
  try{
    const [session,player]=await Promise.all([digest(p.session),digest(p.player)])
    const time=Math.floor(now/1000)
    const head=[session,player,date(now),time,p.input,time,p.revision,p.live]
    const {person,outfit,rope}=lookIn(p)
    if(send){
      send([{table:'play',row:Object.fromEntries([...fields.map((k,i)=>[k,i<head.length?head[i]:p[k]]),
        ['person',person],['outfit',outfit],['rope',rope]])}])
      return reply(204)
    }
    try{
      await db.prepare(snapshot).bind(...head,...metrics.map(k=>p[k]),person,outfit,rope).run()
    }catch(error){
      if(!/shares/.test(String(error?.message)))throw error
      await db.prepare(legacy).bind(...head,...metrics.filter(k=>k!=='shares').map(k=>p[k]),person,outfit,rope).run()
    }
    return reply(204)
  }catch(error){
    trouble('play',error)
    return reply(503)
  }
}
