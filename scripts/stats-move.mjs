// Moves the play records (sessions, race attempts, load tallies) and the
// totals kept from them out of the race's D1 database (PLAY) into their own
// (STATS), over Cloudflare's D1 HTTP API, a small page at a time. See
// docs/stats.md for the order of the whole move; this script does the
// copying and the checks. Every step can be run again: a step that stopped
// partway goes on from where it stopped (the state file), and what was
// copied before is merged, never counted twice.
import {readFileSync,writeFileSync,existsSync,mkdirSync} from 'node:fs'
import {dirname} from 'node:path'
import {parseArgs} from 'node:util'
import {pathToFileURL} from 'node:url'
import {playInsert,attemptInsert} from '../worker/buffer.js'
import {statements} from '../worker/tally.js'

const usage=`Usage: node scripts/stats-move.mjs STEP [options]

Steps:
  schema    print the STATS schema, for wrangler d1 execute --file
  quiet     check that PLAY takes no more play records (after the Worker
            that writes them to STATS is live)
  copy      copy the play records, the load tallies and the totals from
            PLAY to STATS, and last the marks that start STATS's totals
  verify    compare the two databases after the copy
  reverse   copy back to PLAY what STATS took since the move (--since),
            to go back to one database

Options:
  --from ID       PLAY's database ID
  --to ID         STATS's database ID
  --since S       reverse: the move's time, Unix seconds
  --state FILE    where the steps note how far they got
                  (default out/stats-move.json)
  --rows N        rows per page (default 500)
  --pace MS       wait between requests (default 500)
  --quiet S       seconds PLAY must have taken no play record (default 120)
  --dry-run       read only: say what would be done
  --help

Needs CLOUDFLARE_API_TOKEN (D1 edit) and CLOUDFLARE_ACCOUNT_ID in the
environment. Reads PLAY through its indexes only, a page at a time.`

// What is copied, in order, each by its key. The raw records are read
// through their day index, the totals through their own keys.
export const raw={
  play_sessions:{key:['day','session_id'],index:'play_days',insert:playInsert,
    recent:{key:['updated_at','session_id'],index:'play_recent'},
    // The row STATS holds is a later report of the same session than PLAY's.
    later:`play_sessions.player_id=excluded.player_id AND play_sessions.revision>excluded.revision
      AND play_sessions.active_ms>=excluded.active_ms`},
  race_attempts:{key:['day','attempt_id'],index:'race_attempt_days',insert:attemptInsert,
    recent:{key:['received_at','attempt_id'],index:'race_attempt_recent'},
    later:`excluded.end_reason IN ('idle','hidden') AND race_attempts.player_id=excluded.player_id
      AND race_attempts.session_id=excluded.session_id AND race_attempts.revision>excluded.revision
      AND race_attempts.rings>=excluded.rings AND race_attempts.elapsed_cs>=excluded.elapsed_cs`}
}
export const rollups={
  play_day_totals:['day','input_type'],
  player_days:['day','player_id','input_type'],
  play_players:['player_id'],
  attempt_days:['day','course','input_type','person'],
  attempt_folds:['attempt_id'],
  history_archive:['tbl','day','part']
}
const tallyKey=['day','device','gpu','kind','detail']
const marks=['through','attempts_through']

// The schema of a new STATS database that takes moved records: the totals'
// tables without their fill, so they stay unread until play_totals comes.
export function schema(read=file=>readFileSync(new URL('../worker/'+file,import.meta.url),'utf8')){
  const history=read('history.sql')
  const fill=history.indexOf('-- The fill')
  if(fill<0)throw Error('history.sql has no fill marker')
  return [read('play.sql'),read('vitals.sql'),read('attempts.sql'),history.slice(0,fill),read('stats.sql')].join('\n')
}
// Kept in STATS while moving: PLAY's load tallies before they are added,
// and the steps that must happen once.
const moving=[
  `CREATE TABLE IF NOT EXISTS load_counts_moved (day TEXT NOT NULL, device TEXT NOT NULL, gpu TEXT NOT NULL,
    kind TEXT NOT NULL, detail TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (day, device, gpu, kind, detail)) WITHOUT ROWID`,
  'CREATE TABLE IF NOT EXISTS moves (step TEXT PRIMARY KEY, at INTEGER NOT NULL) WITHOUT ROWID'
]

// Many rows in one statement: the rows go as one JSON parameter.
const values=columns=>`SELECT ${columns.map((c,i)=>`json_extract(value,'$[${i}]')`).join(',')} FROM json_each(?1) WHERE true`
const packed=(rows,columns)=>JSON.stringify(rows.map(r=>columns.map(c=>r[c]??null)))
const after=key=>`(${key.join(',')})>(${key.map((k,i)=>'?'+(i+1)).join(',')})`
// A page of rows in key order, after the last key read (none at first).
const page=(table,key,index,conditions,limit)=>`SELECT * FROM ${table}${index?' INDEXED BY '+index:''}
  WHERE ${conditions.join(' AND ')||'true'} ORDER BY ${key.join(',')} LIMIT ${limit}`

// Into STATS: a record STATS has not seen goes in as PLAY has it. One it
// has seen since the move keeps STATS's later report; the fields fixed when
// the record was made (its day, its start) come from PLAY, which saw it first.
// Back into PLAY (reverse) the same: the later report wins, and the fixed
// fields come from STATS, which has them from PLAY or saw the record first.
export function mergeInto(table,columns){
  const {insert,later}=raw[table],id=insert[0]
  const fixed=insert.filter(c=>c!==id&&columns.includes(c))
  const kept=columns.filter(c=>!insert.includes(c))
  const sets=[...fixed.map(c=>`${c}=excluded.${c}`),...kept.map(c=>`${c}=CASE WHEN ${later} THEN ${table}.${c} ELSE excluded.${c} END`)]
  return `INSERT INTO ${table} (${columns.join(',')}) ${values(columns)}
    ON CONFLICT(${id}) DO UPDATE SET ${sets.join(',')}`
}

// The D1 HTTP API, paced, with a few waits and tries when it is busy.
export function remote({account,token,database,pace=500,fetch=globalThis.fetch,sleep=ms=>new Promise(r=>setTimeout(r,ms))}){
  const url=`https://api.cloudflare.com/client/v4/accounts/${account}/d1/database/${database}/query`
  const busy=/overloaded|queued|too many|timeout|reset|internal/i
  async function send(body){
    for(let tries=0;;tries++){
      await sleep(pace)
      let error
      try{
        const response=await fetch(url,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
          body:JSON.stringify(body)})
        const reply=await response.json().catch(()=>null)
        if(response.ok&&reply?.success)return reply.result
        error=Error(`D1 ${response.status}: ${JSON.stringify(reply?.errors??reply)}`)
        error.busy=response.status===429||response.status>=500||busy.test(error.message)
      }catch(e){
        // No answer at all: the network.
        error=e
        error.busy=true
      }
      if(!error.busy||tries>=5)throw error
      // Busy: wait longer each time, a little either side.
      await sleep(Math.min(60000,Math.max(pace,250)*4*2**tries)*(0.75+Math.random()/2))
    }
  }
  const strings=params=>params.map(p=>p==null?p:String(p))
  return {
    name:database,
    async query(sql,params=[]){return (await send({sql,params:strings(params)}))[0]?.results??[]},
    async batch(list){return send({batch:list.map(([sql,params=[]])=>({sql,params:strings(params)}))})}
  }
}
// The same over a Worker's D1 binding (the tests, a local copy).
export function bound(db,name='local'){
  return {
    name,
    async query(sql,params=[]){return (await db.prepare(sql).bind(...params).all()).results},
    async batch(list){return db.batch(list.map(([sql,params=[]])=>db.prepare(sql).bind(...params)))}
  }
}

// What each step has done, kept between runs.
export function notes(file){
  const state=file&&existsSync(file)?JSON.parse(readFileSync(file,'utf8')):{}
  state.save=()=>{
    if(!file)return
    mkdirSync(dirname(file),{recursive:true})
    const {save,...rest}=state
    writeFileSync(file,JSON.stringify(rest,null,2))
  }
  return state
}

// Every page of `table` from `from` after the noted key, each handed to
// `take`; the key reached is noted after each page.
async function pages(from,table,key,{index,where,whereParams=[],rows,note,take,log}){
  let last=note.after??null
  for(;;){
    const at=last??[]
    const shifted=where?where.replace(/\?(\d+)/g,(_,n)=>'?'+(Number(n)+at.length)):null
    const conditions=[...(last?[after(key)]:[]),...(shifted?[shifted]:[])]
    const found=await from.query(page(table,key,index,conditions,rows),[...at,...whereParams])
    if(!found.length)break
    await take(found)
    last=key.map(k=>found.at(-1)[k])
    note.after=last
    note.rows=(note.rows??0)+found.length
    note.save()
    log?.(`${table}: ${note.rows} rows`)
    if(found.length<rows)break
  }
  note.done=true
  note.save()
}
const noteOf=(state,name)=>{
  state[name]??={}
  const note=state[name]
  Object.defineProperty(note,'save',{value:state.save,enumerable:false,configurable:true})
  return note
}

// The newest play record PLAY took, in Unix seconds, through its indexes.
export async function newest(play){
  const [s]=await play.query('SELECT MAX(updated_at) AS at FROM play_sessions')
  const [a]=await play.query('SELECT MAX(received_at) AS at FROM race_attempts').catch(()=>[{at:0}])
  return Math.max(s?.at??0,a?.at??0)
}

export async function quiet(play,{seconds=120,now=Date.now()}={}){
  const at=await newest(play)
  return {at,quiet:Math.floor(now/1000)-at>=seconds}
}

// The copy. PLAY no longer takes play records; STATS takes them and keeps
// its totals unread until play_totals arrives, last.
export async function copy(play,stats,{rows=500,state=notes(),log=()=>{},dryRun=false,seconds=120,now=Date.now()}={}){
  const [started]=await stats.query("SELECT value FROM play_totals WHERE key='through'")
  if(started){log('STATS already keeps its totals: the copy is done.');return {done:true}}
  const still=await quiet(play,{seconds,now})
  if(!still.quiet)throw Error(`PLAY took a play record ${Math.floor(now/1000)-still.at} s ago: deploy the Worker that writes to STATS, then wait`)
  if(dryRun){
    log(`Would copy ${Object.keys(raw).join(', ')}, load_counts, ${Object.keys(rollups).join(', ')}, then play_totals.`)
    return {dryRun:true}
  }
  for(const q of moving)await stats.query(q)
  // The raw records, merged with what STATS took since the move.
  for(const [table,{key,index}] of Object.entries(raw)){
    const note=noteOf(state,table)
    if(note.done)continue
    await pages(play,table,key,{index,rows,note,log,take:async found=>{
      const columns=Object.keys(found[0])
      await stats.query(mergeInto(table,columns),[packed(found,columns)])
    }})
  }
  // The load tallies: PLAY's are set aside, then added to STATS's in one go.
  const tallies=noteOf(state,'load_counts')
  if(!tallies.done){
    await pages(play,'load_counts',tallyKey,{rows,note:tallies,log,take:async found=>{
      const columns=Object.keys(found[0])
      await stats.query(`INSERT OR REPLACE INTO load_counts_moved (${columns.join(',')}) ${values(columns)}`,[packed(found,columns)])
    }})
  }
  const added=noteOf(state,'load_counts_added')
  if(!added.done){
    await stats.batch([
      [`INSERT INTO load_counts (day,device,gpu,kind,detail,n) SELECT day,device,gpu,kind,detail,n FROM load_counts_moved
        WHERE NOT EXISTS (SELECT 1 FROM moves WHERE step='load_counts') ORDER BY day,device,gpu,kind,detail
        ON CONFLICT(day,device,gpu,kind,detail) DO UPDATE SET n=n+excluded.n`],
      ["INSERT OR IGNORE INTO moves (step,at) VALUES ('load_counts',unixepoch())"]
    ])
    added.done=true
    added.save()
  }
  // The totals, as PLAY last kept them.
  for(const [table,key] of Object.entries(rollups)){
    const note=noteOf(state,table)
    if(note.done)continue
    await pages(play,table,key,{rows,note,log,take:async found=>{
      const columns=Object.keys(found[0])
      await stats.query(`INSERT OR REPLACE INTO ${table} (${columns.join(',')}) ${values(columns)}`,[packed(found,columns)])
    }})
  }
  // Every total row is there before STATS starts to keep them.
  const counted={}
  for(const table of Object.keys(rollups)){
    const [[a],[b]]=await Promise.all([play.query(`SELECT COUNT(*) AS n FROM ${table}`),stats.query(`SELECT COUNT(*) AS n FROM ${table}`)])
    counted[table]=[a.n,b.n]
    if(a.n!==b.n)throw Error(`${table}: PLAY has ${a.n} rows, STATS ${b.n}. Run copy again.`)
  }
  // Last, the marks: STATS's next pass reads from where PLAY's last stopped.
  const totals=await play.query('SELECT key,value FROM play_totals')
  if(!totals.some(r=>r.key==='through'))throw Error('PLAY has no totals mark: apply history.sql there first')
  await stats.query(`INSERT OR REPLACE INTO play_totals (key,value) ${values(['key','value'])}`,[packed(totals,['key','value'])])
  state.copied=Math.floor(Date.now()/1000)
  state.save()
  log('Copied. STATS keeps its totals from its next scheduled pass.')
  return {counted,totals}
}

// After the copy: every record, total and tally of PLAY is in STATS.
export async function verify(play,stats,{log=()=>{},state=notes()}={}){
  const problems=[]
  const byDay=async(db,table,index)=>Object.fromEntries((await db.query(
    `SELECT day,COUNT(*) AS n FROM ${table} INDEXED BY ${index} WHERE day>='' GROUP BY day`)).map(r=>[r.day,r.n]))
  for(const [table,{index}] of Object.entries(raw)){
    const [a,b]=await Promise.all([byDay(play,table,index),byDay(stats,table,index)])
    for(const [day,n] of Object.entries(a))if(!(b[day]>=n))problems.push(`${table} ${day}: PLAY ${n}, STATS ${b[day]??0}`)
    const total=Object.values(a).reduce((s,n)=>s+n,0)
    if(state[table]?.rows!=null&&state[table].rows!==total)problems.push(`${table}: ${total} in PLAY, ${state[table].rows} copied`)
    log(`${table}: PLAY ${total}, STATS ${Object.values(b).reduce((s,n)=>s+n,0)}`)
  }
  // Each day's tallies: at least PLAY's, and exactly them plus STATS's own.
  const sums=async(db,table)=>Object.fromEntries((await db.query(`SELECT day,SUM(n) AS n FROM ${table} GROUP BY day`)).map(r=>[r.day,r.n]))
  const [a,b,moved]=await Promise.all([sums(play,'load_counts'),sums(stats,'load_counts'),sums(stats,'load_counts_moved')])
  for(const [day,n] of Object.entries(a)){
    if(moved[day]!==n)problems.push(`load_counts ${day}: PLAY ${n}, set aside ${moved[day]??0}`)
    if(!(b[day]>=n))problems.push(`load_counts ${day}: PLAY ${n}, STATS ${b[day]??0}`)
  }
  const [mark]=await stats.query("SELECT at FROM moves WHERE step='load_counts'")
  if(!mark)problems.push('load_counts: not added yet')
  const totals=async db=>Object.fromEntries((await db.query('SELECT key,value FROM play_totals')).map(r=>[r.key,r.value]))
  const [p,s]=await Promise.all([totals(play),totals(stats)])
  for(const key of ['players','racers',...marks])if(!(s[key]>=p[key]))problems.push(`play_totals ${key}: PLAY ${p[key]}, STATS ${s[key]}`)
  log(`players ${p.players} -> ${s.players}, racers ${p.racers} -> ${s.racers}`)
  for(const table of ['play_players','play_day_totals','attempt_days','history_archive']){
    const [[x],[y]]=await Promise.all([play.query(`SELECT COUNT(*) AS n FROM ${table}`),stats.query(`SELECT COUNT(*) AS n FROM ${table}`)])
    if(!(y.n>=x.n))problems.push(`${table}: PLAY ${x.n}, STATS ${y.n}`)
  }
  const sessions=async db=>(await db.query("SELECT SUM(sessions) AS n FROM play_day_totals WHERE input_type='all'"))[0].n??0
  const [x,y]=await Promise.all([sessions(play),sessions(stats)])
  if(!(y>=x))problems.push(`play_day_totals sessions: PLAY ${x}, STATS ${y}`)
  for(const line of problems)log('PROBLEM '+line)
  return {ok:!problems.length,problems}
}

// Back to one database: what STATS took since `since` (Unix seconds) goes
// to PLAY by the Worker's own rules, oldest first, and the load tallies of
// the days since, less what was moved from PLAY. Run while PLAY's
// scheduled pass is off (docs/stats.md), so the pass reads it all once.
export async function reverse(play,stats,{since,rows=500,state=notes(),log=()=>{},dryRun=false}={}){
  if(!Number.isSafeInteger(since)||since<=0)throw Error('--since: the move\'s time, in Unix seconds')
  if(dryRun){log(`Would copy back the records STATS took since ${new Date(since*1000).toISOString()}.`);return {dryRun:true}}
  for(const [table,{recent}] of Object.entries(raw)){
    const note=noteOf(state,'back_'+table)
    if(note.done)continue
    const time=recent.key[0]
    await pages(stats,table,recent.key,{index:recent.index,where:`${time}>=?1`,whereParams:[since],rows,note,log,take:async found=>{
      const columns=Object.keys(found[0])
      await play.query(mergeInto(table,columns),[packed(found,columns)])
    }})
  }
  const note=noteOf(state,'back_load_counts')
  if(!note.done){
    const [done]=await stats.query("SELECT at FROM moves WHERE step='back_load_counts'")
    if(done)throw Error('The load tallies were copied back already')
    const day=new Date(since*1000).toISOString().slice(0,10)
    const [merged]=await stats.query("SELECT at FROM moves WHERE step='load_counts'")
    const found=await stats.query(`SELECT l.day,l.device,l.gpu,l.kind,l.detail,l.n-${merged?'COALESCE(m.n,0)':'0'} AS n
      FROM load_counts l ${merged?'LEFT JOIN load_counts_moved m USING (day,device,gpu,kind,detail)':''} WHERE l.day>=?1`,[day])
    const rowsBack=found.filter(r=>r.n>0)
    await stats.query("INSERT INTO moves (step,at) VALUES ('back_load_counts',unixepoch())")
    for(let i=0;i<rowsBack.length;i+=rows)
      await play.query(statements.count.sql,[packed(rowsBack.slice(i,i+rows),statements.count.columns)])
    note.done=true
    note.rows=rowsBack.length
    note.save()
  }
  log('Copied back. Turn PLAY\'s scheduled pass on again.')
  return {done:true}
}

async function main(){
  const {values:o,positionals}=parseArgs({allowPositionals:true,options:{
    from:{type:'string'},to:{type:'string'},since:{type:'string'},state:{type:'string',default:'out/stats-move.json'},
    rows:{type:'string',default:'500'},pace:{type:'string',default:'500'},quiet:{type:'string',default:'120'},
    'dry-run':{type:'boolean'},help:{type:'boolean'}}})
  const step=positionals[0]
  if(o.help||!['schema','quiet','copy','verify','reverse'].includes(step)){
    console.log(usage)
    process.exit(o.help?0:1)
  }
  if(step==='schema'){process.stdout.write(schema());return}
  const account=process.env.CLOUDFLARE_ACCOUNT_ID,token=process.env.CLOUDFLARE_API_TOKEN
  if(!account||!token)throw Error('Set CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID')
  const rows=Number(o.rows),pace=Number(o.pace)
  if(!(rows>0&&rows<=1000))throw Error('--rows: 1 to 1000')
  const id=/^[0-9a-f-]{36}$/
  if(!id.test(o.from??''))throw Error('--from: PLAY\'s database ID')
  const play=remote({account,token,database:o.from,pace})
  const log=line=>console.log(new Date().toISOString().slice(11,19),line)
  if(step==='quiet'){
    const r=await quiet(play,{seconds:Number(o.quiet)})
    log(`PLAY's newest play record: ${new Date(r.at*1000).toISOString()} (${r.quiet?'quiet':'still taking records'})`)
    process.exit(r.quiet?0:2)
  }
  if(!id.test(o.to??'')||o.to===o.from)throw Error('--to: STATS\'s database ID, not PLAY\'s')
  const stats=remote({account,token,database:o.to,pace})
  const state=notes(o.state)
  if(step==='copy')await copy(play,stats,{rows,state,log,dryRun:o['dry-run'],seconds:Number(o.quiet)})
  if(step==='verify'){
    const r=await verify(play,stats,{log,state})
    log(r.ok?'Verified.':'Not verified.')
    process.exit(r.ok?0:2)
  }
  if(step==='reverse')await reverse(play,stats,{since:Number(o.since),rows,state,log,dryRun:o['dry-run']})
}

if(import.meta.url===pathToFileURL(process.argv[1]??'').href)main().catch(error=>{console.error(error.message);process.exit(1)})
