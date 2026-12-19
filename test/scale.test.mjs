// The play records' own database and their write-behind: records held a few
// seconds and merged as the database merges them (worker/buffer.js), written
// in batches (worker/tally.js), routed to STATS apart from the race's PLAY
// (worker/index.js), the schedule's totals copied across, the short caches,
// and the board's waits when it is out of reach.
import test from 'node:test'
import assert from 'node:assert/strict'
import {Buffer as Held} from '../worker/buffer.js'
import {flush,Tally,sender,shardOf,every,gather,soon,pause,longest,chunk,most} from '../worker/tally.js'
import {activity} from '../worker/activity.js'
import {attempts} from '../worker/attempts.js'
import {vitals} from '../worker/vitals.js'
import {live} from '../worker/live.js'
import {race,recount} from '../worker/race.js'
import {courseOf,remembered} from '../worker/courses.js'
import worker,{tend} from '../worker/index.js'
import {version,physics,fastest} from '../src/game/routes/course.js'
import {leaderboard,later} from '../src/game/routes/board.js'
import {encode} from '../src/game/courses/code.js'
import {database} from './d1.mjs'

const origin='https://example.com'
const noon=Date.UTC(2026,11,12,12)
const day=86400000
const uuid=()=>crypto.randomUUID()

const stats=()=>database(':memory:',['play','vitals','attempts','history','stats'])
const play=()=>database(':memory:',['race','community'])

function post(path,message){
  const body=JSON.stringify(message)
  return new Request(origin+path,{method:'POST',body,headers:{Origin:origin,'Content-Type':'application/json',
    'Content-Length':String(Buffer.byteLength(body))}})
}
// A play report as the game sends it (src/game/stats.js).
function report(session,player,revision,active,extra={}){
  return {version:1,session,player,input:'touch',revision,live:1,active_ms:active,frames:active/20,
    swings:revision,dives:0,jumps:1,climbs:0,resets:0,challenges:extra.challenges??0,finishes:0,shares:0,metres:10,peak_cms:100,
    swing_ms:0,run_ms:active,air_ms:0,climb_ms:0,swim_ms:0,...extra}
}
const even=(n,extra=150)=>{let sum=0;return fastest.slice(0,n).map(f=>sum+=f+extra)}
// A race attempt's record (src/game/attempts.js).
function attempt(extra={}){
  const splits=even(5)
  return {version:1,attempt:uuid(),session:uuid(),player:uuid(),revision:1,course:version,physics,
    input:'keyboard',assist:0,tier:'high',number:1,veteran:0,end:'restart',splits,
    elapsed_cs:splits.at(-1)+800,breaks:0,missed:0,...extra}
}
const vital=(events,device='phone',gpu='adreno')=>({version:1,device,gpu,events})
const rows=(sql,table,order)=>sql.prepare(`SELECT * FROM ${table} ORDER BY ${order}`).all().map(r=>({...r}))

// Every way a record can arrive, in order, as [path, message, ms later].
function traffic(){
  const s1=uuid(),s2=uuid(),p1=uuid(),p2=uuid()
  const waited=attempt({end:'hidden'}),on=[...waited.splits,waited.elapsed_cs+500]
  return [
    ['/play',report(s1,p1,1,10000)],
    ['/play',report(s1,p1,2,40000)],
    ['/play',report(s1,p1,1,10000)],                   // a late copy: changes nothing
    ['/play',report(s1,uuid(),3,50000)],               // another browser's: changes nothing
    ['/play',report(s1,p1,3,30000)],                   // less play than stored: changes nothing
    ['/play',report(s2,p2,1,5000,{input:'gamepad'})],
    ['/play',report(s2,p2,2,9000,{input:'keyboard',person:'tam',outfit:'tide',rope:'white'})],
    ['/play',report(s1,p1,4,70000,{challenges:1}),30000],
    ['/play/attempt',waited],
    ['/play/attempt',{...waited,revision:2,end:'restart',splits:on,elapsed_cs:on.at(-1)+300,breaks:1}],
    ['/play/attempt',waited],                          // a late copy of the first: changes nothing
    ['/play/attempt',attempt({end:'idle'})],
    ['/vitals',vital([['stage','page'],['stage','scene'],['error','0123abcd TypeError: x']])],
    ['/vitals',vital([['stage','page'],['error','0123abcd TypeError: x']])],
    ['/vitals',vital([['stage','page']],'desktop','intel')],
    ['/vitals',vital([['time','10']]),day]              // the next day
  ]
}
const handlers={'/play':activity,'/play/attempt':attempts,'/vitals':vitals}

test('buffered, the records come out as written one at a time',async()=>{
  const direct=stats(),held=stats(),buffer=new Held
  const send=records=>{for(const r of records)buffer.add(r)}
  let now=noon
  for(const [path,message,wait=1000] of traffic()){
    now+=wait
    assert.equal((await handlers[path](post(path,message),direct.db,now)).status,204)
    assert.equal((await handlers[path](post(path,message),held.db,now,{send})).status,204)
  }
  // Nothing was written to the buffered database yet.
  assert.equal(rows(held.sql,'play_sessions','session_id').length,0)
  assert.equal(buffer.size,2+2+5)
  assert.equal(await flush(held.db,buffer),true)
  assert.equal(buffer.size,0)
  for(const [table,order] of [['play_sessions','session_id'],['race_attempts','attempt_id'],['load_counts','day,device,gpu,kind,detail']])
    assert.deepEqual(rows(held.sql,table,order),rows(direct.sql,table,order),table)
  // Once written, later reports merge with the stored rows by the same rule.
  const more=traffic()
  for(const [path,message] of more){
    await handlers[path](post(path,message),direct.db,now)
    await handlers[path](post(path,message),held.db,now,{send})
  }
  await flush(held.db,buffer)
  for(const [table,order] of [['play_sessions','session_id'],['race_attempts','attempt_id'],['load_counts','day,device,gpu,kind,detail']])
    assert.deepEqual(rows(held.sql,table,order),rows(direct.sql,table,order),table)
})

test('buffer: the first report makes the row, later ones replace only what an update may',()=>{
  const buffer=new Held
  const row=(revision,active,extra={})=>({table:'play',row:{session_id:'s',player_id:'p',day:'2026-12-12',started_at:1,input_type:'touch',
    updated_at:revision,revision,live:1,active_ms:active,...extra}})
  buffer.add(row(1,100))
  buffer.add(row(2,200,{day:'2026-12-13',started_at:9,input_type:'gamepad'}))
  buffer.add(row(1,300))
  buffer.add(row(3,150))
  buffer.add(row(4,400,{player_id:'q'}))
  const [kept]=buffer.take().play.values()
  assert.deepEqual([kept.revision,kept.active_ms,kept.day,kept.started_at,kept.input_type,kept.player_id],
    [2,200,'2026-12-12',1,'touch','p'])
  // An attempt is replaced only while it waited.
  const a=(revision,end,rings=1)=>({table:'attempt',row:{attempt_id:'a',session_id:'s',player_id:'p',revision,end_reason:end,rings,elapsed_cs:rings*10}})
  buffer.add(a(1,'idle'))
  buffer.add(a(2,'restart',2))
  buffer.add(a(3,'finish',3))
  assert.deepEqual([...buffer.take().attempt.values()].map(r=>[r.revision,r.end_reason]),[[2,'restart']])
  // Tallies add up.
  const c={table:'count',row:{day:'d',device:'phone',gpu:'mali',kind:'stage',detail:'page',n:1}}
  for(let i=0;i<5;i++)buffer.add(c)
  assert.deepEqual([...buffer.take().count.values()].map(r=>r.n),[5])
  assert.equal(buffer.add({table:'nothing',row:{}}),false)
})

test('buffer: at its limit a new row is dropped and counted, a held one still merges',()=>{
  const buffer=new Held({limit:3})
  const c=detail=>({table:'count',row:{day:'d',device:'phone',gpu:'mali',kind:'stage',detail,n:1}})
  for(const d of ['a','b','c'])assert.equal(buffer.add(c(d)),true)
  assert.equal(buffer.add(c('d')),false)
  assert.equal(buffer.add(c('a')),true)
  assert.deepEqual([buffer.size,buffer.dropped],[3,1])
  // Taken and not written: back under what came since, still within the limit.
  const taken=buffer.take()
  buffer.add(c('a'))
  buffer.add(c('e'))
  buffer.restore(taken)
  assert.equal(buffer.size,3)
  assert.equal(buffer.dropped,2)
  assert.deepEqual([...buffer.rows.count.values()].map(r=>[r.detail,r.n]),[['a',3],['b',1],['c',1]])
})

test('buffer: at most 400 different error messages a day, those stored counting first',async()=>{
  const {db,sql}=stats()
  const buffer=new Held
  const error=(i,day='2026-12-12')=>({table:'count',row:{day,device:'phone',gpu:'mali',kind:'error',
    detail:i.toString(16).padStart(8,'0')+' invented',n:1}})
  // 395 messages already stored today.
  const store=sql.prepare("INSERT INTO load_counts VALUES ('2026-12-12','phone','mali','error',?,1)")
  for(let i=0;i<395;i++)store.run(i.toString(16).padStart(8,'0')+' invented')
  // Before the table is read, up to 400 new ones are held...
  for(let i=1000;i<1420;i++)buffer.add(error(i))
  assert.equal(buffer.size,400)
  buffer.add(error(0))
  assert.equal(buffer.size,400,'A stored message not yet known waits for room as a new one')
  // ...and at the write only those that fit beside the stored ones go in.
  assert.equal(await flush(db,buffer),true)
  const count=()=>sql.prepare("SELECT COUNT(*) AS n FROM load_counts WHERE kind='error' AND day='2026-12-12'").get().n
  assert.equal(count(),400)
  // From then on the cap is exact: a stored message still counts, a new one does not.
  buffer.add(error(1))
  buffer.add(error(5000))
  buffer.add(error(1,'2026-12-13'))
  await flush(db,buffer)
  assert.equal(count(),400)
  assert.equal(sql.prepare("SELECT n FROM load_counts WHERE detail='00000001 invented' AND day='2026-12-12'").get().n,2)
  assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM load_counts WHERE day='2026-12-13'").get().n,1)
})

test('flush: a failed write keeps the records for the next, and a missing table drops only attempts',async()=>{
  const {db,sql}=stats()
  const buffer=new Held
  const send=records=>{for(const r of records)buffer.add(r)}
  const r=report(uuid(),uuid(),1,10000)
  await activity(post('/play',r),db,noon,{send})
  await vitals(post('/vitals',vital([['stage','page']])),db,noon,{send})
  const broken={prepare:()=>({bind:()=>({})}),batch:async()=>{throw new Error('D1 DB is overloaded')}}
  assert.equal(await flush(broken,buffer),false)
  assert.equal(buffer.size,2)
  await vitals(post('/vitals',vital([['stage','page']])),db,noon,{send})
  assert.equal(await flush(db,buffer),true)
  assert.equal(sql.prepare('SELECT n FROM load_counts').get().n,2)
  assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM play_sessions').get().n,1)
  // A database without race_attempts: attempts are dropped, play still written.
  const bare=database(':memory:',['play','vitals'])
  await attempts(post('/play/attempt',attempt()),bare.db,noon,{send})
  await activity(post('/play',report(uuid(),uuid(),1,10000)),bare.db,noon,{send})
  assert.equal(await flush(bare.db,buffer),true)
  assert.equal(buffer.size,0)
  assert.equal(bare.sql.prepare('SELECT COUNT(*) AS n FROM play_sessions').get().n,1)
})

test('flush: a database made before shares were counted still takes the play reports',async()=>{
  const {db,sql}=database(':memory:',[])
  const schema=(await import('node:fs')).readFileSync(new URL('../worker/play.sql',import.meta.url),'utf8')
  sql.exec(schema.replace(/\n\s*shares INTEGER NOT NULL DEFAULT 0,/,''))
  const buffer=new Held
  await activity(post('/play',report(uuid(),uuid(),1,10000,{shares:2})),db,noon,{send:r=>buffer.add(r[0])})
  assert.equal(await flush(db,buffer),true)
  assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM play_sessions').get().n,1)
})

test('flush: many rows go in statements of a bounded size, all in one batch per table',async()=>{
  const {db,sql}=stats()
  const batches=[]
  const watched={prepare:q=>db.prepare(q),batch:list=>{batches.push(list.length);return db.batch(list)}}
  const buffer=new Held
  for(let i=0;i<1000;i++)buffer.add({table:'count',row:{day:'2026-12-12',device:'phone',gpu:'mali',kind:'stage',detail:'d'+i,n:i}})
  assert.equal(await flush(watched,buffer),true)
  assert.deepEqual(batches,[5])
  assert.equal(sql.prepare('SELECT SUM(n) AS n FROM load_counts').get().n,999*1000/2)
})

// A Durable Object's storage, as far as alarms go.
function object(env){
  const alarms=[]
  const ctx={storage:{async setAlarm(at){alarms.push(at)}}}
  return {tally:new Tally(ctx,env),alarms}
}
const add=(tally,records)=>tally.fetch(new Request('https://tally/add',{method:'POST',body:JSON.stringify(records)}))

test('the object writes a few seconds after the first record, within a second when much is held, later after failures',async()=>{
  const {db,sql}=stats()
  const env={STATS:db}
  const {tally,alarms}=object(env)
  const c=(detail,n=1)=>({table:'count',row:{day:'2026-12-12',device:'phone',gpu:'mali',kind:'stage',detail,n}})
  let before=Date.now()
  // A load tally waits up to a minute for others to the same row.
  assert.equal((await add(tally,[c('a')])).status,204)
  assert.equal(alarms.length,1)
  assert(alarms[0]>=before+gather&&alarms[0]<=Date.now()+gather)
  // An attempt brings the alarm forward to a few seconds, and is written
  // then on its own: the tally keeps waiting.
  before=Date.now()
  const {attempt:row}=await new Promise(r=>attempts(post('/play/attempt',attempt()),db,noon,{send:x=>r({attempt:x[0].row})}))
  await add(tally,[{table:'attempt',row}])
  assert.equal(alarms.length,2)
  assert(alarms[1]>=before+every&&alarms[1]<=Date.now()+every)
  const early=tally.since.count
  tally.since.attempt-=every
  await tally.alarm()
  assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM race_attempts').get().n,1)
  assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM load_counts').get().n,0)
  assert.equal(alarms.length,3)
  assert.equal(alarms[2],early+gather,'the tally waits from when it came')
  // More records wait for the same alarm.
  await add(tally,[c('a'),c('b')])
  assert.equal(alarms.length,3)
  // Enough held: the alarm comes forward to a second from now.
  await add(tally,Array.from({length:soon},(_,i)=>c('x'+i)))
  assert.equal(alarms.length,4)
  assert(alarms[3]<=Date.now()+pause&&alarms[3]<alarms[2])
  await tally.alarm()
  assert.equal(sql.prepare("SELECT n FROM load_counts WHERE detail='a'").get().n,2)
  assert.equal(tally.buffer.size,0)
  assert.equal(alarms.length,4,'Nothing held, no alarm')
  // The database refuses: the records wait, longer each time, up to a minute.
  env.STATS={prepare:()=>({bind:()=>({})}),batch:async()=>{throw new Error('D1 DB is overloaded')}}
  await add(tally,[c('a')])
  tally.since.count-=gather
  const waits=[]
  for(let i=0;i<6;i++){
    const at=Date.now()
    await tally.alarm()
    waits.push(Math.round((alarms.at(-1)-at)/1000))
  }
  assert.deepEqual(waits,[5,10,20,40,60,60].map(s=>Math.min(s,longest/1000)))
  env.STATS=db
  await tally.alarm()
  assert.equal(sql.prepare("SELECT n FROM load_counts WHERE detail='a'").get().n,3)
  // Anything but records is refused.
  assert.equal((await tally.fetch(new Request('https://tally/add',{method:'POST',body:'{}'}))).status,400)
})

test('after an outage a full object drains a little at a time, never in one large batch',async()=>{
  const {db,sql}=stats()
  const env={STATS:db}
  const {tally,alarms}=object(env)
  const batches=[]
  const watched={prepare:(...a)=>db.prepare(...a),batch:async list=>{
    batches.push(list.length)
    return db.batch(list)
  }}
  // The database refuses while records come in, until the object is full.
  env.STATS={prepare:()=>({bind:()=>({})}),batch:async()=>{throw new Error('D1 DB is overloaded')}}
  // One record of each as the routes hand them over, copied under new keys.
  const one={}
  await activity(post('/play',report(uuid(),uuid(),1,10000)),db,noon,{send:r=>{one.play=r[0].row}})
  await attempts(post('/play/attempt',attempt()),db,noon,{send:r=>{one.attempt=r[0].row}})
  const p=i=>({table:'play',row:{...one.play,session_id:'s'+i}})
  const a=i=>({table:'attempt',row:{...one.attempt,attempt_id:'a'+i}})
  const c=i=>({table:'count',row:{day:'2026-12-12',device:'phone',gpu:'mali',kind:'stage',detail:'d'+i,n:1}})
  for(let i=0;i<14000;i+=1000)await add(tally,Array.from({length:1000},(_,j)=>p(i+j)))
  for(let i=0;i<4000;i+=1000)await add(tally,Array.from({length:1000},(_,j)=>a(i+j)))
  for(let i=0;i<3000;i+=1000)await add(tally,Array.from({length:1000},(_,j)=>c(i+j)))
  await tally.alarm()
  assert.equal(tally.buffer.size,tally.buffer.limit)
  // Back: each alarm writes at most `most` rows, the next a second later.
  env.STATS=watched
  let alarmsRun=0
  while(tally.buffer.size){
    const at=Date.now(),size=tally.buffer.size
    await tally.alarm()
    alarmsRun++
    assert.equal(size-tally.buffer.size,Math.min(most,size))
    if(tally.buffer.size)assert(alarms.at(-1)<=Date.now()+pause&&alarms.at(-1)>=at+pause-50)
  }
  assert.equal(alarmsRun,Math.ceil(tally.buffer.limit/most))
  assert(Math.max(...batches)<=most/chunk,'no batch past the cap: '+Math.max(...batches))
  // Everything held arrived, each table in turn, none waiting behind another.
  const n=t=>sql.prepare(`SELECT COUNT(*) n FROM ${t}`).get().n
  assert.equal(n('play_sessions')+n('race_attempts')+n('load_counts'),tally.buffer.limit)
  assert(n('race_attempts')>0&&n('load_counts')>0)
})

// A Durable Object namespace: one Tally per name, reached through fetch.
function namespace(env){
  const objects=new Map,calls=[]
  return {objects,calls,
    idFromName:name=>name,
    get(name){
      if(!objects.has(name))objects.set(name,object(env).tally)
      return {fetch:async(url,init)=>{calls.push(name);return objects.get(name).fetch(new Request(url,init))}}
    }}
}

test('records of one session go to one object, error tallies to the first',async()=>{
  const s=uuid()
  const one=[{table:'play',row:{session_id:'ab12cd34ef'}}]
  assert.equal(shardOf(one,4),0xab12cd34%4)
  assert.equal(shardOf([{table:'attempt',row:{session_id:'ab12cd34ef'}}],4),shardOf(one,4))
  // Load tallies by device and GPU family, so each tally's row is held in
  // one object; those with an error message in the first.
  const counts=(kind,device='phone',gpu='mali')=>[{table:'count',row:{kind:'stage',device,gpu}},{table:'count',row:{kind,device,gpu}}]
  assert.equal(shardOf(counts('error'),4),0)
  assert.equal(shardOf(counts('stage'),4),shardOf(counts('time'),4))
  const spread=new Set(['phone','tablet','desktop'].flatMap(d=>['apple','adreno','mali','intel','nvidia'].map(g=>shardOf(counts('stage',d,g),4))))
  assert.equal(spread.size,4)
  // Through the Worker's front door.
  const {db:stats1}=stats(),{db:race1}=play()
  const env={PLAY:race1,STATS:stats1}
  env.TALLY=namespace(env)
  const work=[],ctx={waitUntil:p=>work.push(p)}
  for(let i=0;i<3;i++)assert.equal((await worker.fetch(post('/play',report(s,uuid(),i+1,(i+1)*1000)),env,ctx)).status,204)
  assert.equal((await worker.fetch(post('/vitals',vital([['error','0123abcd TypeError: x']])),env,ctx)).status,204)
  await Promise.all(work)
  assert.equal(new Set(env.TALLY.calls.slice(0,3)).size,1)
  assert.equal(env.TALLY.calls[3],'tally-0')
  // TALLY_SHARDS sets how many.
  assert.equal(sender({TALLY:env.TALLY,TALLY_SHARDS:'1'},ctx)!==null,true)
  assert.equal(sender({TALLY:env.TALLY,BUFFER:'off'},ctx),null)
  assert.equal(sender({},ctx),null)
})

test('the play records go to STATS, the race to PLAY, and a STATS in trouble leaves the race alone',async()=>{
  const s=stats(),p=play()
  const env={PLAY:p.db,STATS:s.db}
  const r=report(uuid(),uuid(),1,60000)
  assert.equal((await worker.fetch(post('/play',r),env)).status,204)
  assert.equal((await worker.fetch(post('/play/attempt',attempt()),env)).status,204)
  assert.equal((await worker.fetch(post('/vitals',vital([['stage','page']])),env)).status,204)
  assert.equal(s.sql.prepare('SELECT COUNT(*) AS n FROM play_sessions').get().n,1)
  assert.equal(s.sql.prepare('SELECT COUNT(*) AS n FROM race_attempts').get().n,1)
  assert.equal(s.sql.prepare('SELECT COUNT(*) AS n FROM load_counts').get().n,1)
  assert.throws(()=>p.sql.prepare('SELECT COUNT(*) FROM play_sessions').get(),/no such table/)
  // The count of who is playing is read and stored there too.
  const response=await worker.fetch(new Request(origin+'/play/live'),env)
  assert.equal((await response.json()).live,1)
  assert.equal(s.sql.prepare("SELECT value FROM live_stats WHERE key='live'").get().value,1)
  assert.equal(p.sql.prepare("SELECT COUNT(*) AS n FROM race_stats WHERE key='live'").get().n,0)
  // Overloaded STATS: play reports are refused, a race time still goes on.
  env.STATS={prepare(){throw new Error('D1 DB is overloaded')},batch(){throw new Error('D1 DB is overloaded')}}
  assert.equal((await worker.fetch(post('/play',report(uuid(),uuid(),1,1000)),env)).status,503)
  const start=await (await worker.fetch(post('/race/start',{v:1,route:version}),env)).json()
  const weight=fastest.map(f=>f+50),whole=weight.reduce((a,b)=>a+b)
  let sum=0
  const splits=weight.map(w=>Math.round(6000*(sum+=w)/whole))
  // The ticket must be older than the run it names.
  const realNow=Date.now
  Date.now=()=>realNow()+70000
  try{
    const sent=await worker.fetch(post('/race/submit',{v:1,route:version,id:uuid(),name:'Rook',token:start.token,splits,input:'keyboard'}),env)
    assert.equal(sent.status,200)
  }finally{Date.now=realNow}
  assert.equal(p.sql.prepare('SELECT COUNT(*) AS n FROM race_times').get().n,2)
  // Without STATS, everything goes to PLAY, as before.
  const one=stats()
  assert.equal((await worker.fetch(post('/play',r),{PLAY:one.db})).status,204)
  assert.equal(one.sql.prepare('SELECT COUNT(*) AS n FROM play_sessions').get().n,1)
})

test('the schedule keeps the totals on STATS and copies the two counts to PLAY, never lower',async()=>{
  const s=stats(),p=play()
  const env={PLAY:p.db,STATS:s.db}
  for(let i=0;i<5;i++)await activity(post('/play',report(uuid(),uuid(),1,60000,{challenges:i<2?1:0})),s.db,noon)
  const run=async()=>{const work=[];await worker.scheduled({},env,{waitUntil:w=>work.push(w)});return Promise.all(work)}
  const realNow=Date.now
  Date.now=()=>noon+600000
  try{
    assert.deepEqual(await run(),[{racers:2,players:5}])
  }finally{Date.now=realNow}
  const stored=()=>Object.fromEntries(p.sql.prepare("SELECT key,value FROM race_stats WHERE key IN ('players','racers')").all().map(r=>[r.key,r.value]))
  assert.deepEqual(stored(),{players:5,racers:2})
  assert.throws(()=>s.sql.prepare('SELECT * FROM race_stats').all(),/no such table/)
  // A higher number kept in PLAY stays.
  p.sql.exec("UPDATE race_stats SET value=50 WHERE key='players'")
  assert.deepEqual(await recount(p.db,noon+1200000,s.db),{racers:2,players:50})
  // A STATS whose totals are not yet filled (being moved) leaves PLAY's numbers as they are.
  const empty=database(':memory:',['play','vitals','attempts'])
  empty.sql.exec((await import('node:fs')).readFileSync(new URL('../worker/history.sql',import.meta.url),'utf8').split('-- The fill')[0])
  await activity(post('/play',report(uuid(),uuid(),1,60000)),empty.db,noon)
  assert.deepEqual(await tend({PLAY:p.db,STATS:empty.db},noon+1800000),{racers:2,players:50})
  assert.equal(empty.sql.prepare('SELECT COUNT(*) AS n FROM play_players').get().n,0)
  // The load tallies keep 90 days, swept on the schedule.
  s.sql.exec("INSERT INTO load_counts VALUES ('2026-01-01','phone','mali','stage','page',1),('2026-12-12','phone','mali','stage','page',1)")
  await tend(env,noon)
  assert.deepEqual(s.sql.prepare('SELECT day FROM load_counts').all().map(r=>r.day),['2026-12-12'])
})

test('the submitter sees their own time at once, whatever the shared cache holds',async()=>{
  const {db}=play()
  const store=new Map
  const cache={match:async r=>store.get(r.url)?.clone(),put:async(r,res)=>{store.set(r.url,res)}}
  const env={PLAY:db}
  let now=noon
  const call=async(path,message)=>{
    const response=await race(message?post(path,message):new Request(origin+path),env,now,cache)
    return {cache:response.headers.get('Cache-Control'),data:await response.json()}
  }
  // The board read and shared while empty.
  assert.deepEqual((await call('/race/board?route='+version)).data.boards.all.rows,[])
  const {data:{token}}=await call('/race/start',{v:1,route:version})
  now+=70000
  const weight=fastest.map(f=>f+50),whole=weight.reduce((a,b)=>a+b)
  let sum=0
  const splits=weight.map(w=>Math.round(6000*(sum+=w)/whole))
  const sent=await call('/race/submit',{v:1,route:version,id:uuid(),name:'Rook',token,splits,input:'keyboard'})
  assert.equal(sent.cache,'no-store')
  assert.deepEqual([sent.data.best.all,sent.data.rank.all],[6000,1])
  // The shared lists are still the empty ones for a few seconds; the
  // player's own read places them by their own time, and is not shared.
  const mine=await call('/race/board?route='+version+'&mine=6000,6000')
  assert.deepEqual(mine.data.boards.all.rows,[])
  assert.deepEqual([mine.data.boards.day.rank,mine.data.boards.all.rank],[1,1])
  assert.equal(mine.cache,'no-store')
  now+=10000
  store.clear()
  assert.deepEqual((await call('/race/board?route='+version)).data.boards.all.rows.map(r=>r.name),['Rook'])
})

test('a published course is read once in a while on the edge, and every time elsewhere',async()=>{
  const {db,sql}=play()
  let reads=0
  const watched={prepare:q=>{if(/community_courses/.test(q))reads++;return db.prepare(q)}}
  const code=encode({city:'sunset',start:{x:94,y:460,z:294},orbs:[{x:40,y:470,z:200},{x:-20,y:470,z:120}]})
  sql.prepare(`INSERT INTO community_courses (id,code,city,name,player_id,author_name,orbs,created_at)
    VALUES ('abcd1234',?,'sunset','Short Hop','a','Rook',2,1)`).run(code)
  const route='c-abcd1234'
  // Without a time (a submit, a test), each call reads it.
  assert.equal((await courseOf(watched,route)).title,'Short Hop')
  assert.equal((await courseOf(watched,route)).title,'Short Hop')
  assert.equal(reads,2)
  // With one, it is read once in its time, then again.
  await courseOf(watched,route,noon)
  await courseOf(watched,route,noon+remembered-1)
  assert.equal(reads,3)
  await courseOf(watched,route,noon+remembered)
  assert.equal(reads,4)
  // One taken down is still found for at most that long; one not found is asked again each time.
  sql.exec("UPDATE community_courses SET hidden=1")
  assert.equal((await courseOf(watched,route,noon+remembered+1)).title,'Short Hop')
  assert.equal(await courseOf(watched,route,noon+2*remembered),null)
  assert.equal(await courseOf(watched,route,noon+2*remembered),null)
  assert.equal(reads,6)
  // A city's course is never read.
  await courseOf(watched,version,noon)
  assert.equal(reads,6)
})

test('the count of who is playing is kept in memory beside the location cache',async()=>{
  const {db,sql}=stats()
  await activity(post('/play',report(uuid(),uuid(),1,60000)),db,noon)
  let asked=0
  const kept=new Map
  const cache={match:async r=>{asked++;return kept.get(r.url)?.clone()},put:async(r,res)=>{kept.set(r.url,res)}}
  const get=()=>new Request(origin+'/play/live')
  assert.deepEqual(await (await live(get(),db,noon,cache,{store:'live_stats'})).json(),{live:1,at:noon/1000})
  assert.equal(asked,1)
  for(const s of [1,5,9])assert.equal((await live(get(),db,noon+s*1000,cache,{store:'live_stats'})).headers.get('Cache-Control'),'public, max-age='+(10-s))
  assert.equal(asked,1,'Within its ten seconds the location cache is not asked again')
  await live(get(),db,noon+10000,cache,{store:'live_stats'})
  assert.equal(asked,2)
  assert.equal(sql.prepare("SELECT at FROM live_stats WHERE key='live'").get().at,noon/1000+10)
  // A table that is not one of the two is never named.
  assert.equal((await live(get(),db,noon,null,{store:'race_times; DROP TABLE x'})).status,200)
})

test('the board waits longer each time it finds no answer, a little either side',async()=>{
  assert.deepEqual([0,1,2,3,4].map(m=>later(m,true,.5)),[10000,20000,30000,30000,30000])
  assert.deepEqual([0,1,2,3,4,5].map(m=>later(m,false,.5)),[30000,60000,120000,240000,300000,300000])
  assert.deepEqual([later(0,true,0),later(0,true,1)],[7500,12500])
  // A run the board cannot take is sent again by itself, each wait longer.
  const {db}=play()
  const env={PLAY:db}
  let now=noon,down=true
  const realFetch=globalThis.fetch,realTimeout=globalThis.setTimeout,realClear=globalThis.clearTimeout,realRandom=Math.random
  const waits=[],fired=[]
  globalThis.fetch=async(path,init={})=>{
    if(down&&path==='/race/submit')throw new TypeError('Failed to fetch')
    now+=1000
    const headers={...init.headers}
    if(init.body)Object.assign(headers,{Origin:origin,'Content-Length':String(Buffer.byteLength(init.body))})
    return race(new Request(origin+path,{...init,headers}),env,now)
  }
  // The board's own timers are held here; a request's time limit is real.
  globalThis.setTimeout=(f,ms)=>{
    if(ms===15000)return {real:realTimeout(f,ms)}
    const t={f,ms};waits.push(t);return t
  }
  globalThis.clearTimeout=t=>{if(t?.real)realClear(t.real);else if(t)t.cleared=true}
  const standing=()=>waits.filter(w=>!w.cleared)
  Math.random=()=>.5
  try{
    const board=leaderboard()
    await board.probe()
    const weight=fastest.map(f=>f+50),whole=weight.reduce((a,b)=>a+b)
    let sum=0
    const run={time:6000,splits:weight.map(w=>Math.round(6000*(sum+=w)/whole))}
    now+=70000
    assert.equal((await board.submit('Rook',run,'keyboard')).error,'offline')
    // Each look finds the board but not the way to send: the next wait is longer.
    for(let i=0;i<3;i++){
      const next=standing().at(-1)
      fired.push(next.ms)
      next.cleared=true
      await next.f()
      for(let j=0;j<20;j++)await new Promise(r=>realTimeout(r,0))
    }
    assert.deepEqual(standing().map(w=>w.ms),[30000])
    assert.deepEqual(fired,[10000,20000,30000])
    down=false
    const last=standing().at(-1)
    last.cleared=true
    await last.f()
    for(let i=0;i<20&&board.held;i++)await new Promise(r=>realTimeout(r,0))
    assert.equal(board.held,null)
    assert.equal(run.sent,true)
  }finally{
    globalThis.fetch=realFetch
    globalThis.setTimeout=realTimeout
    globalThis.clearTimeout=realClear
    Math.random=realRandom
  }
})
