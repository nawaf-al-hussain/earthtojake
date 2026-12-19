// The telemetry write-behind: a Durable Object that takes what /play,
// /play/attempt and /vitals were sent, holds it for a few seconds
// (buffer.js) and writes it to the telemetry database in one batch per
// table. A busy minute is a few batches, not a statement per request, and
// the error cap reads the table once a day instead of on every error.
//
// Load tallies are held for up to a minute (`gather`), play records and
// attempts for a few seconds: a tally's row is written once for all the
// pages that added to it in that minute, not once every few seconds.
//
// The game's requests are answered as soon as they are checked: what goes
// here is telemetry, and what is held (up to a minute of load tallies, a few
// seconds of the rest) may be lost when the object restarts (a release, a
// move). Race times never come here.
//
// Records are spread over a few objects by session (`shards`): every
// record of one session goes to the same object, so it is merged there.
// Load tallies go by device and GPU family, so that each tally's row is
// held in one object only; those with an error message go to the first,
// which alone keeps the day's messages.
import {Buffer,tables,playInsert,playUpdate,attemptInsert,attemptUpdate,countFields} from './buffer.js'
import {trouble} from './trouble.js'

// How long records wait before they are written (load tallies: `gather`),
// how many make the object write sooner, the wait before writing more when
// much is held, and the longest wait after failures, in milliseconds.
export const every=5000, gather=60000, soon=1000, pause=1000, longest=60000
const holds={play:every,attempt:every,count:gather}
// Rows in one statement, sent as one JSON parameter, and the most rows one
// write takes: after an outage, what is held drains a little at a time,
// never as one large transaction.
export const chunk=200, most=2000
export const shards=4

// One upsert of many rows: each row is a JSON array in `columns` order.
function many(table,columns,conflict,set,where){
  const values=columns.map((c,i)=>`json_extract(value,'$[${i}]')`).join(',')
  return `INSERT INTO ${table} (${columns.join(',')}) SELECT ${values} FROM json_each(?1) WHERE true
    ON CONFLICT(${conflict}) DO UPDATE SET ${set}${where?' WHERE '+where:''}`
}
const playStatement=skip=>{
  const update=playUpdate.filter(k=>k!==skip)
  return many('play_sessions',[...playInsert,...update],'session_id',update.map(k=>k+'=excluded.'+k).join(','),
    `excluded.player_id=play_sessions.player_id AND excluded.revision>play_sessions.revision
    AND excluded.active_ms>=play_sessions.active_ms`)
}
export const statements={
  play:{columns:[...playInsert,...playUpdate],sql:playStatement()},
  // A database made before shares were counted (activity.js).
  legacy:{columns:[...playInsert,...playUpdate.filter(k=>k!=='shares')],sql:playStatement('shares')},
  attempt:{columns:[...attemptInsert,...attemptUpdate],sql:many('race_attempts',[...attemptInsert,...attemptUpdate],'attempt_id',
    attemptUpdate.map(k=>k+'=excluded.'+k).join(','),
    `excluded.player_id=race_attempts.player_id AND excluded.session_id=race_attempts.session_id
    AND race_attempts.end_reason IN ('idle','hidden') AND excluded.revision>race_attempts.revision
    AND excluded.rings>=race_attempts.rings AND excluded.elapsed_cs>=race_attempts.elapsed_cs`)},
  count:{columns:countFields,sql:many('load_counts',countFields,'day,device,gpu,kind,detail','n=n+excluded.n')}
}

function write(db,{columns,sql},rows){
  const list=[...rows.values()].map(r=>columns.map(c=>r[c]??null))
  const prepared=[]
  for(let i=0;i<list.length;i+=chunk)prepared.push(db.prepare(sql).bind(JSON.stringify(list.slice(i,i+chunk))))
  return db.batch(prepared)
}

// Writes what `buffer` holds of the tables `which` to `db`, at most `limit`
// rows, each table in one transaction. What could not be written goes back
// into the buffer for the next time. Returns whether all that was taken was
// written.
export async function flush(db,buffer,limit=most,which=tables){
  const held=buffer.take(limit,which)
  try{
    for(const day of buffer.unsettled(held)){
      const {results}=await db.prepare("SELECT device,gpu,detail FROM load_counts WHERE day=? AND kind='error'").bind(day).all()
      buffer.settle(day,results,held)
    }
  }catch(error){
    trouble('tally',error)
    buffer.restore(held)
    return false
  }
  const failed={play:new Map,attempt:new Map,count:new Map}
  let ok=true
  for(const table of tables){
    if(!held[table].size)continue
    try{
      try{
        await write(db,statements[table],held[table])
      }catch(error){
        if(table!=='play'||!/shares/.test(String(error?.message)))throw error
        await write(db,statements.legacy,held[table])
      }
    }catch(error){
      // A database without the attempts table yet drops them, as /play/attempt did.
      if(table==='attempt'&&/no such table/i.test(String(error?.message)))continue
      trouble('tally',error)
      failed[table]=held[table]
      ok=false
    }
  }
  if(!ok)buffer.restore(failed)
  return ok
}

// Which object a set of records goes to.
export function shardOf(records,count=shards){
  const first=records[0]
  if(first?.table==='count'){
    if(records.some(r=>r.row.kind==='error'))return 0
    // A page's tallies share its device and GPU family.
    let hash=2166136261
    for(const c of `${first.row.device}/${first.row.gpu}`)hash=Math.imul(hash^c.charCodeAt(0),16777619)
    return (hash>>>0)%count
  }
  return Number.parseInt(String(first?.row?.session_id).slice(0,8),16)%count||0
}

// The routes' way to hand records over: null when there is no Durable
// Object bound, or the buffer is turned off (BUFFER=off), and then they
// write to the database themselves, as before.
export function sender(env,ctx){
  if(!env?.TALLY||env.BUFFER==='off')return null
  const count=Number.isSafeInteger(Number(env.TALLY_SHARDS))&&Number(env.TALLY_SHARDS)>0?Number(env.TALLY_SHARDS):shards
  return records=>{
    const shard=shardOf(records,count)
    const stub=env.TALLY.get(env.TALLY.idFromName('tally-'+shard))
    const sent=Promise.resolve().then(()=>stub.fetch('https://tally/add',{method:'POST',body:JSON.stringify(records)}))
      .then(r=>{if(!r.ok)trouble('tally','object answered '+r.status)},error=>trouble('tally',error))
    ctx?.waitUntil?.(sent)
    return sent
  }
}

export class Tally{
  constructor(ctx,env){
    this.ctx=ctx
    this.env=env
    this.buffer=new Buffer
    // When the alarm is set for (0: none known), since when each table's
    // rows have been held (0: none), the wait after failures, whether a
    // write is under way and whether the last one left rows held.
    this.due=0
    this.since={play:0,attempt:0,count:0}
    this.wait=0
    this.busy=false
    this.more=false
  }
  async fetch(request){
    const records=await request.json().catch(()=>null)
    if(!Array.isArray(records))return new Response(null,{status:400})
    const now=Date.now()
    for(const record of records){
      if(record&&tables.includes(record.table)&&record.row&&typeof record.row==='object'&&this.buffer.add(record))
        this.since[record.table]||=now
    }
    await this.plan(now)
    return new Response(null,{status:204})
  }
  // An alarm for the next write: when the rows held longest have waited
  // their time, or now when much is held, later after failures.
  async plan(now){
    if(!this.buffer.size||this.busy)return
    const at=this.wait?now+this.wait:this.more||this.buffer.size>=soon?now+pause:
      Math.min(...tables.filter(t=>this.buffer.rows[t].size).map(t=>(this.since[t]||now)+holds[t]))
    if(this.due&&this.due<=at)return
    this.due=at
    await this.ctx.storage.setAlarm(at)
  }
  async alarm(){
    this.due=0
    if(this.busy)return
    this.busy=true
    let ok=false
    const now=Date.now()
    // Everything when much is held or after a failure; else the tables
    // whose rows have waited their time.
    const which=this.wait||this.more||this.buffer.size>=soon?tables:
      tables.filter(t=>this.buffer.rows[t].size&&(this.since[t]||now)+holds[t]<=now)
    try{
      const db=this.env.STATS??this.env.PLAY
      // Nowhere to write: nothing is kept.
      if(!db)this.buffer.take()
      ok=db?await flush(db,this.buffer,most,which):true
    }finally{
      this.busy=false
      // What is left of a table written waits again from now.
      for(const t of tables)if(!this.buffer.rows[t].size)this.since[t]=0
      for(const t of which)if(this.buffer.rows[t].size)this.since[t]=now
    }
    this.wait=ok?0:Math.min(longest,Math.max(every,this.wait*2))
    this.more=ok&&which.some(t=>this.buffer.rows[t].size>0)
    await this.plan(Date.now())
  }
}
