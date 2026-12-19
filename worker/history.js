// Play records are kept for good. So that nothing on a schedule or a
// request reads all of them, the totals are kept up as they come
// (history.sql says what each table holds), and raw records past a few weeks
// move from the database to an archive, a day at a time.
//
// fold: each scheduled pass reads only the sessions and attempts changed
// since the last one, through indexes, and moves the totals by the
// difference: a browser's day (player_days) is made again from its sessions
// of that day, and what it held before is taken off every total it was in;
// an attempt is counted again from what it was counted as before
// (attempt_folds). Each is one transaction, so a pass that fails changes
// nothing, and a record read twice is counted once.
//
// What a pass has read is not stored: each statement reads it again (the
// stage, a WITH ahead of the statement, through the same indexes), as
// reading is far cheaper than writing. A row that would be written as it
// already is (a browser's day or an attempt with nothing new since the last
// pass, a last day no later) is left alone, so a pass writes only what has
// changed. The tables player_stage and attempt_stage stay in the schema,
// empty.
//
// archive: with an archive bound (an R2 bucket), each pass moves the oldest
// day of raw sessions and of attempts past `archiveAfter` days into one gzip
// file of JSON lines, reads it back, checks its row count and checksum, and
// only then, with the manifest row, deletes those rows. A pass that stops
// partway loses nothing and leaves nothing twice: the day is written again
// from the rows still in the database. Without an archive nothing is moved.

// Seconds read again before the last pass's newest record, for reports
// stamped a little before they were stored.
export const overlap=300
// Days back that records are read for changes. A session or attempt is
// reported on its own day or the one after, so a week is ample.
export const horizon=7
// Days of player_days kept: the longest range the totals are asked for.
export const keepDays=90
// Days of raw records kept in the database when there is an archive.
export const archiveAfter=60

const day=86400000
const date=ms=>new Date(ms).toISOString().slice(0,10)
export const counters=['active_ms','frames','swings','dives','jumps','climbs','resets','challenges','finishes','metres',
  'swing_ms','run_ms','air_ms','climb_ms','swim_ms']
export const inputs=['keyboard','touch','gamepad']
// A browser's day counts in each of these when the test holds.
const flags={players:'1',repeaters:'sessions>=2',engaged:'active_ms>=60000',swingers:'swings>0',racers:'challenges>0',
  finishers:'finishes>0'}
const sums=['sessions',...counters]

// play_day_totals moved by `sign` for browser-days (rows with the sums of
// player_days) from `rows`, grouped by day under `input`.
function totals(rows,input,sign){
  const add=sign>0
  const columns=[...Object.keys(flags),...sums,...add?['peak_cms']:[]]
  const values=[...Object.values(flags).map(f=>`${add?'':'-'}SUM(${f})`),...sums.map(k=>`${add?'':'-'}SUM(${k})`),
    ...add?['MAX(peak_cms)']:[]]
  return `INSERT INTO play_day_totals (day,input_type,${columns.join(',')})
    SELECT day,${input},${values.join(',')} FROM (${rows}) WHERE true GROUP BY day${input==='input_type'?',input_type':''}
    ON CONFLICT(day,input_type) DO UPDATE SET ${columns.map(c=>c==='peak_cms'?'peak_cms=MAX(peak_cms,excluded.peak_cms)':
      `${c}=${c}+excluded.${c}`).join(',')}`
}
const columns=['sessions','peak_cms',...counters]
// Each browser's whole day, every input type, for the days in the stage.
const wholeDays=`SELECT o.day,o.player_id,${columns.map(k=>(k==='peak_cms'?'MAX':'SUM')+`(o.${k}) AS ${k}`).join(',')}
  FROM (SELECT DISTINCT day,player_id FROM player_stage) t CROSS JOIN player_days o ON o.day=t.day AND o.player_id=t.player_id
  GROUP BY o.day,o.player_id`
// A browser's lifetime sums, in all and per input type.
const lifetime=['sessions','active_ms','challenges','finishes']
const perInput=inputs.flatMap(i=>['sessions','challenges','finishes'].map(k=>[i+'_'+k,i,k]))

// The stage: every browser-day-input with a session changed since the last
// pass, made again from all its sessions, through play_browser_days. Read
// by each statement that needs it, in player_days' column order.
const playStage=`WITH player_stage (day,player_id,input_type,${columns.join(',')}) AS MATERIALIZED (
    SELECT s.day,s.player_id,s.input_type,COUNT(*),MAX(s.peak_cms),${counters.map(k=>`SUM(s.${k})`).join(',')}
    FROM (SELECT DISTINCT player_id,day,input_type FROM play_sessions INDEXED BY play_recent WHERE updated_at>=?1 AND day>=?2) k
    CROSS JOIN play_sessions s ON s.player_id=k.player_id AND s.day=k.day AND s.input_type=k.input_type
    GROUP BY s.day,s.player_id,s.input_type)
  `
// A browser-day-input whose sums are not what player_days holds.
const playChanged=columns.map(k=>'player_days.'+k).join(',')
const staged=q=>q.includes('player_stage')?playStage+q:q

export const playFold=[
  // Browsers seen for the first time: on their first day, and in all.
  `INSERT INTO play_day_totals (day,input_type,new_players)
    SELECT first,'all',COUNT(*) FROM (SELECT player_id,MIN(day) AS first FROM player_stage n
      WHERE NOT EXISTS (SELECT 1 FROM play_players p WHERE p.player_id=n.player_id) GROUP BY player_id) WHERE true GROUP BY first
    ON CONFLICT(day,input_type) DO UPDATE SET new_players=new_players+excluded.new_players`,
  `INSERT INTO play_totals (key,value)
    SELECT 'players',COUNT(DISTINCT player_id) FROM player_stage n
    WHERE NOT EXISTS (SELECT 1 FROM play_players p WHERE p.player_id=n.player_id)
    ON CONFLICT(key) DO UPDATE SET value=value+excluded.value`,
  `INSERT INTO play_players (player_id,first_day,last_day)
    SELECT player_id,MIN(day),MAX(day) FROM player_stage WHERE true GROUP BY player_id
    ON CONFLICT(player_id) DO UPDATE SET last_day=excluded.last_day WHERE excluded.last_day>play_players.last_day`,
  // Racers: those among the browsers read that had raced come off, and
  // those that have raced after this pass go back on.
  `INSERT INTO play_totals (key,value)
    SELECT 'racers',-COUNT(*) FROM play_players WHERE challenges>0 AND player_id IN (SELECT player_id FROM player_stage)
    ON CONFLICT(key) DO UPDATE SET value=value+excluded.value`,
  // What the days read held before comes off the day totals...
  totals(`SELECT o.* FROM player_stage n CROSS JOIN player_days o
    ON o.day=n.day AND o.player_id=n.player_id AND o.input_type=n.input_type`,'input_type',-1),
  totals(wholeDays,"'all'",-1),
  // ...and the difference goes onto each browser's lifetime sums...
  `UPDATE play_players SET ${[...lifetime,...perInput.map(([c])=>c)].map(c=>`${c}=play_players.${c}+d.${c}`).join(',')}
    FROM (SELECT n.player_id,${[
      ...lifetime.map(k=>`SUM(n.${k}-COALESCE(o.${k},0)) AS ${k}`),
      ...perInput.map(([c,i,k])=>`SUM(CASE WHEN n.input_type='${i}' THEN n.${k}-COALESCE(o.${k},0) ELSE 0 END) AS ${c}`)].join(',')}
      FROM player_stage n LEFT JOIN player_days o
        ON o.day=n.day AND o.player_id=n.player_id AND o.input_type=n.input_type GROUP BY n.player_id) d
    WHERE play_players.player_id=d.player_id
      AND (${[...lifetime,...perInput.map(([c])=>c)].map(c=>'d.'+c).join(',')}) IS NOT (${[...lifetime,...perInput].map(()=>'0').join(',')})`,
  // ...the days take their new sums...
  `INSERT INTO player_days SELECT * FROM player_stage WHERE true
    ON CONFLICT(day,player_id,input_type) DO UPDATE SET ${columns.map(k=>`${k}=excluded.${k}`).join(',')}
    WHERE (${playChanged}) IS NOT (${columns.map(k=>'excluded.'+k).join(',')})`,
  // ...and what they hold now goes onto the day totals.
  totals('SELECT * FROM player_stage','input_type',1),
  totals(wholeDays,"'all'",1),
  `INSERT INTO play_totals (key,value)
    SELECT 'racers',COUNT(*) FROM play_players WHERE challenges>0 AND player_id IN (SELECT player_id FROM player_stage)
    ON CONFLICT(key) DO UPDATE SET value=value+excluded.value`,
  `INSERT INTO play_totals (key,value) SELECT 'through',COALESCE(MAX(updated_at),0) FROM play_sessions WHERE true
    ON CONFLICT(key) DO UPDATE SET value=MAX(value,excluded.value)`
].map(staged)

const attemptGroup='day,course,input_type,person'
const folded=['day','course','input_type','person','finished','time_cs','open','received_at']
// The stage: every attempt changed since the last pass, through
// race_attempt_recent, in attempt_folds' column order.
const attemptStage=`WITH attempt_stage (attempt_id,${folded.join(',')}) AS MATERIALIZED (
    SELECT attempt_id,day,course,input_type,COALESCE(person,''),end_reason='finish',
    CASE WHEN end_reason='finish' THEN time_cs END,end_reason IN ('idle','hidden'),received_at
    FROM race_attempts WHERE received_at>=?1 AND day>=?2)
  `
export const attemptFold=[
  // What each was counted as before comes off, what it is now goes on.
  `INSERT INTO attempt_days (${attemptGroup},attempts,finishes)
    SELECT f.day,f.course,f.input_type,f.person,-COUNT(*),-SUM(f.finished)
    FROM attempt_stage n CROSS JOIN attempt_folds f ON f.attempt_id=n.attempt_id WHERE true GROUP BY f.day,f.course,f.input_type,f.person
    ON CONFLICT(${attemptGroup}) DO UPDATE SET attempts=attempts+excluded.attempts,finishes=finishes+excluded.finishes`,
  `INSERT INTO attempt_days (${attemptGroup},attempts,finishes,best_cs)
    SELECT ${attemptGroup},COUNT(*),SUM(finished),MIN(time_cs) FROM attempt_stage WHERE true GROUP BY ${attemptGroup}
    ON CONFLICT(${attemptGroup}) DO UPDATE SET attempts=attempts+excluded.attempts,finishes=finishes+excluded.finishes,
      best_cs=COALESCE(MIN(best_cs,excluded.best_cs),best_cs,excluded.best_cs)`,
  `INSERT INTO attempt_folds SELECT * FROM attempt_stage WHERE true
    ON CONFLICT(attempt_id) DO UPDATE SET day=excluded.day,course=excluded.course,input_type=excluded.input_type,
      person=excluded.person,finished=excluded.finished,time_cs=excluded.time_cs,open=excluded.open,received_at=excluded.received_at
    WHERE (${folded.map(k=>'attempt_folds.'+k).join(',')}) IS NOT (${folded.map(k=>'excluded.'+k).join(',')})`,
  // Forget attempts that can no longer change: ended for good and out of
  // the window, or too old to be read.
  'DELETE FROM attempt_folds WHERE open=0 AND received_at<?1',
  'DELETE FROM attempt_folds WHERE open=1 AND received_at<?3',
  `INSERT INTO play_totals (key,value) SELECT 'attempts_through',COALESCE(MAX(received_at),0) FROM race_attempts WHERE true
    ON CONFLICT(key) DO UPDATE SET value=MAX(value,excluded.value)`
].map(q=>q.includes('attempt_stage')?attemptStage+q:q)

// A statement with as many of `values` as it numbers (?1, ?2, ...).
const bound=(db,q,values)=>{
  const n=Math.max(0,...[...q.matchAll(/\?(\d)/g)].map(m=>Number(m[1])))
  return n?db.prepare(q).bind(...values.slice(0,n)):db.prepare(q)
}

// One pass. Returns false, changing nothing, until history.sql has filled
// the tables; throws, changing nothing, without them.
export async function fold(db,now=Date.now()){
  const marks=await db.prepare("SELECT key,value FROM play_totals WHERE key IN ('through','attempts_through')").all()
  const mark=Object.fromEntries(marks.results.map(r=>[r.key,r.value]))
  if(!Number.isSafeInteger(mark.through))return false
  const from=date(now-horizon*day)
  const since=Math.max(0,mark.through-overlap)
  await db.batch(playFold.map(q=>bound(db,q,[since,from])))
  const after=Math.max(0,(mark.attempts_through??0)-overlap)
  const oldest=Math.floor(Date.parse(from)/1000)
  await db.batch(attemptFold.map(q=>bound(db,q,[after,from,oldest])))
  // player_days past the range asked for, a day at a time.
  await db.prepare('DELETE FROM player_days WHERE day=(SELECT MIN(day) FROM player_days WHERE day<?)')
    .bind(date(now-keepDays*day)).run()
  return true
}

// The raw tables that are archived: each by day, its key, and the column
// every change stamps.
export const archived=[
  {table:'play_sessions',key:'session_id',stamp:'updated_at'},
  {table:'race_attempts',key:'attempt_id',stamp:'received_at'}
]
const page=2000
// Rows in one file at most, so a pass holds a bounded amount in memory: a
// busier day goes in more than one part.
export const most=50000

async function digest(text){
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))
  return Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('')
}
const through=(bytes,stream)=>new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer()
export const gzip=text=>through(new TextEncoder().encode(text),new CompressionStream('gzip'))
export const gunzip=async bytes=>new TextDecoder().decode(await through(bytes,new DecompressionStream('gzip')))
// The archive's name for a day's part: the first part has none.
export const archiveKey=(table,day,part)=>`history/${table}/${day}${part?'.'+part:''}.ndjson.gz`

// Moves the oldest day of each raw table past `archiveAfter` days into the
// archive. Returns what it moved: [{table, day, part, rows, deleted}].
export async function archive(db,bucket,now=Date.now()){
  if(!db||!bucket)return []
  const marks=await db.prepare("SELECT key,value FROM play_totals WHERE key IN ('through','attempts_through')").all()
  const mark=Object.fromEntries(marks.results.map(r=>[r.key,r.value]))
  // Only rows the totals have already read: none before history.sql has run.
  if(!Number.isSafeInteger(mark.through))return []
  const cutoff=date(now-archiveAfter*day)
  const moved=[]
  for(const t of archived){
    const oldest=(await db.prepare(`SELECT MIN(day) AS day FROM ${t.table}`).first())?.day
    if(typeof oldest!=='string'||oldest>=cutoff)continue
    const read=(t.table==='play_sessions'?mark.through:mark.attempts_through??0)-overlap
    const done=await archiveDay(db,bucket,t,oldest,read)
    if(done)moved.push(done)
  }
  return moved
}

async function archiveDay(db,bucket,{table,key,stamp},day,read){
  const lines=[]
  let last='',newest=0,first=null
  for(;;){
    // Only rows the totals have read, so none is left out of them.
    const {results}=await db.prepare(`SELECT * FROM ${table} WHERE day=? AND ${key}>? AND ${stamp}<=?
      ORDER BY ${key} LIMIT ${page}`).bind(day,last,read).all()
    for(const row of results){
      lines.push(JSON.stringify(row))
      newest=Math.max(newest,row[stamp])
      first??=row[key]
    }
    if(results.length<page||lines.length>=most)break
    last=results.at(-1)[key]
  }
  if(!lines.length)return null
  last=JSON.parse(lines.at(-1))[key]
  const text=lines.join('\n')+'\n'
  const sha256=await digest(text)
  const part=(await db.prepare('SELECT COALESCE(MAX(part)+1,0) AS part FROM history_archive WHERE tbl=? AND day=?')
    .bind(table,day).first())?.part??0
  const name=archiveKey(table,day,part)
  await bucket.put(name,await gzip(text),{httpMetadata:{contentType:'application/gzip'},
    customMetadata:{rows:String(lines.length),sha256}})
  // Read it back: the rows leave the database only if the archive holds
  // exactly what was read.
  const back=await bucket.get(name)
  if(!back)throw new Error('archive: '+name+' not found after writing')
  const copy=await gunzip(await back.arrayBuffer())
  if(copy.split('\n').length-1!==lines.length||await digest(copy)!==sha256)throw new Error('archive: '+name+' does not match')
  // A row changed since it was read stays for a later part.
  const upto=newest
  const [,gone]=await db.batch([
    db.prepare('INSERT INTO history_archive (tbl,day,part,key,rows,sha256,at) VALUES (?,?,?,?,?,?,?)')
      .bind(table,day,part,name,lines.length,sha256,Math.floor(Date.now()/1000)),
    db.prepare(`DELETE FROM ${table} WHERE day=? AND ${key} BETWEEN ? AND ? AND ${stamp}<=?`).bind(day,first,last,upto)
  ])
  return {table,day,part,rows:lines.length,deleted:gone.meta.changes}
}
