// What the telemetry routes (/play, /play/attempt, /vitals) hand over, held
// in memory for a few seconds and then written in one go (tally.js). Records
// for the same row are merged as the database would merge them:
//
//   play      one row per play session: a later report replaces the update
//             fields when the database's own rule would let it (the same
//             browser, a higher revision, no less active time); the fields
//             set when the row is made come from the first report.
//   attempt   one row per race attempt, by the same rule as attempts.js: a
//             record that waited (idle, hidden) is replaced by a later one
//             from the same browser and session that has gone no less far.
//   count     the load tallies (vitals.js): one per day, device, GPU family,
//             kind and detail, the requests added up.
//
// At most `limit` rows are held. Past it a record for a row not yet held is
// dropped and counted; one for a row already held still merges, as it adds
// nothing. The error messages of a day are capped as the database caps them
// (vitals.js): at most `messages` different ones, those counted already
// still counting. The messages already stored that day are learned at the
// first write (`settle`), so the cap reads the table once a day, not on
// every error.

export const playInsert=['session_id','player_id','day','started_at','input_type']
export const playUpdate=['updated_at','revision','live','active_ms','frames','swings','dives','jumps','climbs','resets',
  'challenges','finishes','shares','metres','peak_cms','swing_ms','run_ms','air_ms','climb_ms','swim_ms','person','outfit','rope']
export const attemptInsert=['attempt_id','session_id','player_id','day','course','physics','input_type','assist','tier',
  'number','veteran']
export const attemptUpdate=['received_at','end_reason','rings','splits','time_cs','elapsed_cs','since_ring_cs','breaks',
  'missed','revision','person','outfit','rope']
export const countFields=['day','device','gpu','kind','detail','n']

// Whether `next` may replace `old`, as the upserts' WHERE clauses say.
export const replaces={
  play:(old,next)=>next.player_id===old.player_id&&next.revision>old.revision&&next.active_ms>=old.active_ms,
  attempt:(old,next)=>next.player_id===old.player_id&&next.session_id===old.session_id&&
    (old.end_reason==='idle'||old.end_reason==='hidden')&&next.revision>old.revision&&
    next.rings>=old.rings&&next.elapsed_cs>=old.elapsed_cs
}
const updates={play:playUpdate,attempt:attemptUpdate}
const keyOf={
  play:r=>r.session_id,
  attempt:r=>r.attempt_id,
  count:r=>JSON.stringify([r.day,r.device,r.gpu,r.kind,r.detail])
}
const errorKey=r=>JSON.stringify([r.device,r.gpu,r.detail])
export const tables=Object.keys(keyOf)

// A row held, merged with a later one for the same key.
function merge(table,old,next){
  if(table==='count')return {...old,n:old.n+next.n}
  if(!replaces[table](old,next))return old
  const row={...old}
  for(const k of updates[table])row[k]=next[k]
  return row
}

export class Buffer{
  constructor({limit=20000,messages=400}={}){
    this.limit=limit
    this.messages=messages
    this.rows={play:new Map,attempt:new Map,count:new Map}
    this.dropped=0
    // Per day: the error messages let in ({keys}, device+gpu+detail), and
    // whether they include those already stored (`known`).
    this.errors=new Map
  }
  get size(){
    return this.rows.play.size+this.rows.attempt.size+this.rows.count.size
  }
  // Holds one record ({table, row}). Returns whether it was kept.
  add({table,row}){
    const rows=this.rows[table]
    if(!rows)return false
    const key=keyOf[table](row)
    const old=rows.get(key)
    if(table==='count'&&row.kind==='error'&&!old&&!this.admit(row)){
      this.dropped++
      return false
    }
    if(old){
      rows.set(key,merge(table,old,row))
      return true
    }
    if(this.size>=this.limit){
      this.dropped++
      return false
    }
    rows.set(key,{...row})
    return true
  }
  // The error cap: a message already let in today, or a new one while there
  // is room.
  admit(row){
    let day=this.errors.get(row.day)
    if(!day){
      day={keys:new Set,known:false}
      this.errors.set(row.day,day)
      // Only the last few days are kept in mind.
      for(const d of [...this.errors.keys()].sort().slice(0,-3))this.errors.delete(d)
    }
    const key=errorKey(row)
    if(day.keys.has(key))return true
    if(day.keys.size>=this.messages)return false
    day.keys.add(key)
    return true
  }
  // The days whose stored messages are not yet known, among `held` rows.
  unsettled(held=this.rows){
    const days=new Set
    for(const row of held.count.values())if(row.kind==='error'&&!this.errors.get(row.day)?.known)days.add(row.day)
    return [...days]
  }
  // The messages stored for `day` (rows of {device,gpu,detail}) are now
  // known: they count against the cap first, and of the new ones held in
  // `held` only those that still fit are kept.
  settle(day,stored,held=this.rows){
    const before=this.errors.get(day)?.keys??new Set
    const keys=new Set(stored.map(errorKey))
    for(const key of before){
      if(keys.size>=this.messages)break
      keys.add(key)
    }
    // Those taken to be written, and those come in since.
    for(const rows of new Set([held.count,this.rows.count])){
      for(const [key,row] of rows){
        if(row.day===day&&row.kind==='error'&&!keys.has(errorKey(row))){
          rows.delete(key)
          this.dropped++
        }
      }
    }
    this.errors.set(day,{keys,known:true})
  }
  // Everything held of the tables `which`, to be written; those start
  // again empty. At most `most` rows, the oldest of each table first,
  // shared between the tables so that none waits behind another; the rest
  // stay held.
  take(most=Infinity,which=tables){
    const rows=this.rows
    const taken={play:new Map,attempt:new Map,count:new Map}
    if(which.reduce((n,t)=>n+rows[t].size,0)<=most){
      for(const table of which){
        taken[table]=rows[table]
        rows[table]=new Map
      }
      return taken
    }
    let left=most
    for(let full=which.filter(t=>rows[t].size);full.length&&left>0;full=which.filter(t=>rows[t].size)){
      const share=Math.max(1,Math.floor(left/full.length))
      for(const table of full){
        let n=Math.min(share,left)
        for(const [key,row] of rows[table]){
          if(n--<=0)break
          taken[table].set(key,row)
          rows[table].delete(key)
          left--
        }
        if(left<=0)break
      }
    }
    return taken
  }
  // Rows taken that could not be written go back, under anything that has
  // come in since: as if they had never left. Past the limit, rows of keys
  // that came in since are dropped, so a long outage holds no more than it.
  restore(taken){
    let room=this.limit
    for(const table of tables)room-=taken[table].size
    for(const table of tables){
      const back=new Map(taken[table])
      for(const [key,row] of this.rows[table]){
        if(back.has(key))back.set(key,merge(table,back.get(key),row))
        else if(room>0){
          back.set(key,row)
          room--
        }else this.dropped++
      }
      this.rows[table]=back
    }
  }
}
