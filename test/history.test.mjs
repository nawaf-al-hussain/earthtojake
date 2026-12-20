// Play records kept for good: the totals kept up from what changed, equal
// to counting every record again, the leaderboard's counts that never fall,
// history.sql's fill, and raw days moved to an archive and checked first.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {activity,digest} from '../worker/activity.js'
import {race,recount} from '../worker/race.js'
import {fold,archive,archiveKey,gunzip,archiveAfter,keepDays} from '../worker/history.js'
import {version} from '../src/game/routes/course.js'
import {database} from './d1.mjs'
import {bucket} from './r2.mjs'

const origin='https://example.com'
const day=86400000,minute=60000
// The scenario must sit inside the fold horizon (history.sql folds attempts
// that waited for the last seven days back from real "now"): anchor the
// base day to the current date, noon UTC three days back, so the fixtures
// never age out of that horizon however late this runs.
const start=Date.UTC(new Date().getUTCFullYear(),new Date().getUTCMonth(),new Date().getUTCDate(),12)-3*day
const uuid=()=>crypto.randomUUID()
const date=ms=>new Date(ms).toISOString().slice(0,10)
const history=readFileSync(new URL('../worker/history.sql',import.meta.url),'utf8')
const counters=['active_ms','frames','swings','dives','jumps','climbs','resets','challenges','finishes','metres',
  'swing_ms','run_ms','air_ms','climb_ms','swim_ms']

// A session's report as the Worker stores it (activity.js): the first makes
// the row, a later one with a higher revision replaces its totals.
function session(sql,{id,player,at,input='touch',revision=1,challenges=0,finishes=0,active=60000,swings=0,peak=100}){
  const s=Math.floor(at/1000)
  const totals={active_ms:active,frames:active/16,swings,dives:1,jumps:2,climbs:0,resets:0,challenges,finishes,metres:50,
    swing_ms:0,run_ms:active,air_ms:0,climb_ms:0,swim_ms:0}
  sql.prepare(`INSERT INTO play_sessions (session_id,player_id,day,started_at,updated_at,input_type,revision,live,peak_cms,
      ${counters.join(',')}) VALUES (?,?,?,?,?,?,?,1,?,${counters.map(()=>'?').join(',')})
    ON CONFLICT(session_id) DO UPDATE SET updated_at=excluded.updated_at,revision=excluded.revision,peak_cms=excluded.peak_cms,
      ${counters.map(k=>k+'=excluded.'+k).join(',')} WHERE excluded.revision>play_sessions.revision`)
    .run(id,player,date(at),s,s,input,revision,peak,...counters.map(k=>totals[k]))
}
// A race attempt's record as the Worker stores it (attempts.js): one that
// waited can be replaced, and may change its look.
function attempt(sql,{id,player,at,course='island',input='touch',person='tam',end='restart',time=null,revision=1}){
  sql.prepare(`INSERT INTO race_attempts (attempt_id,session_id,player_id,day,received_at,course,physics,input_type,assist,tier,
      number,veteran,end_reason,rings,splits,time_cs,elapsed_cs,since_ring_cs,breaks,missed,revision,person,outfit,rope)
    VALUES (?,'s',?,?,?,?,'2.6',?,0,'high',1,0,?,0,'[]',?,100,0,0,0,?,?,NULL,NULL)
    ON CONFLICT(attempt_id) DO UPDATE SET received_at=excluded.received_at,end_reason=excluded.end_reason,
      time_cs=excluded.time_cs,revision=excluded.revision,person=excluded.person
    WHERE race_attempts.end_reason IN ('idle','hidden') AND excluded.revision>race_attempts.revision`)
    .run(id,player,date(at),Math.floor(at/1000),course,input,end,time,revision,person)
}

// Every total, counted again from every record.
const flagSums="COUNT(*),SUM(sessions),SUM(sessions>=2),SUM(active_ms>=60000),SUM(swings>0),SUM(challenges>0),SUM(finishes>0),MAX(peak_cms)"
function full(sql){
  sql.exec(`DROP TABLE IF EXISTS temp.pd; CREATE TEMP TABLE pd AS SELECT day,player_id,input_type,COUNT(*) AS sessions,
    MAX(peak_cms) AS peak_cms,${counters.map(k=>`SUM(${k}) AS ${k}`).join(',')} FROM play_sessions GROUP BY day,player_id,input_type`)
  const q=s=>sql.prepare(s).all().map(r=>Object.values(r))
  return {
    player_days:q(`SELECT * FROM temp.pd ORDER BY day,player_id,input_type`),
    play_players:q(`SELECT player_id,MIN(day),MAX(day),SUM(sessions),SUM(active_ms),SUM(challenges),SUM(finishes),
      ${['keyboard','touch','gamepad'].flatMap(i=>['sessions','challenges','finishes'].map(k=>`SUM(CASE WHEN input_type='${i}' THEN ${k} ELSE 0 END)`)).join(',')}
      FROM temp.pd GROUP BY player_id ORDER BY player_id`),
    play_day_totals:q(`SELECT * FROM (
      SELECT day,input_type,${flagSums},${counters.map(k=>`SUM(${k})`).join(',')} FROM temp.pd GROUP BY day,input_type
      UNION ALL SELECT day,'all',${flagSums},${counters.map(k=>`SUM(${k})`).join(',')} FROM (SELECT day,player_id,SUM(sessions) AS sessions,
        MAX(peak_cms) AS peak_cms,${counters.map(k=>`SUM(${k}) AS ${k}`).join(',')} FROM temp.pd GROUP BY day,player_id) GROUP BY day)
      ORDER BY day,input_type`),
    new_players:q(`SELECT first,COUNT(*) FROM (SELECT player_id,MIN(day) AS first FROM play_sessions GROUP BY player_id) GROUP BY first ORDER BY first`),
    attempt_days:q(`SELECT day,course,input_type,COALESCE(person,''),COUNT(*),SUM(end_reason='finish'),
      MIN(CASE WHEN end_reason='finish' THEN time_cs END) FROM race_attempts GROUP BY 1,2,3,4 ORDER BY 1,2,3,4`),
    totals:q(`SELECT COUNT(DISTINCT player_id),COUNT(DISTINCT CASE WHEN challenges>0 THEN player_id END) FROM play_sessions`)
  }
}
// The same, as the tables keep them.
function kept(sql){
  const q=s=>sql.prepare(s).all().map(r=>Object.values(r))
  return {
    player_days:q('SELECT * FROM player_days ORDER BY day,player_id,input_type'),
    play_players:q('SELECT * FROM play_players ORDER BY player_id'),
    play_day_totals:q(`SELECT day,input_type,players,sessions,repeaters,engaged,swingers,racers,finishers,peak_cms,
      ${counters.join(',')} FROM play_day_totals ORDER BY day,input_type`),
    new_players:q("SELECT day,new_players FROM play_day_totals WHERE input_type='all' AND new_players>0 ORDER BY day"),
    // A group whose only attempts were taken up again under another look
    // keeps a row of noughts.
    attempt_days:q('SELECT * FROM attempt_days WHERE attempts>0 ORDER BY 1,2,3,4'),
    totals:q("SELECT (SELECT value FROM play_totals WHERE key='players'),(SELECT value FROM play_totals WHERE key='racers')")
  }
}
const same=(sql,label)=>assert.deepEqual(kept(sql),full(sql),label)
const dump=sql=>JSON.stringify(['play_players','player_days','play_day_totals','attempt_days','attempt_folds','play_totals']
  .map(t=>sql.prepare(`SELECT * FROM ${t} ORDER BY 1,2`).all()))

test('play sessions and race attempts are kept, however old',async()=>{
  const {db,sql}=database()
  const post=async(at,player=uuid())=>{
    const body=JSON.stringify({version:1,session:uuid(),player,input:'touch',revision:1,live:1,active_ms:60000,frames:3600,
      swings:0,dives:0,jumps:0,climbs:0,resets:0,challenges:0,finishes:0,shares:0,metres:100,peak_cms:100,
      swing_ms:0,run_ms:60000,air_ms:0,climb_ms:0,swim_ms:0})
    const r=await activity(new Request(origin+'/play',{method:'POST',body,headers:{Origin:origin,
      'Content-Type':'application/json','Content-Length':String(Buffer.byteLength(body))}}),db,at)
    assert.equal(r.status,204)
  }
  for(let i=0;i<5;i++)await post(start+i*1000)
  await recount(db,start+minute)
  for(let i=0;i<5;i++)await post(start+365*day+i*1000)
  assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM play_sessions').get().n,10)
  assert.equal(sql.prepare(`SELECT COUNT(*) AS n FROM play_sessions WHERE day='${date(start)}'`).get().n,5)
  // Without an archive, nothing leaves the database.
  assert.deepEqual(await archive(db,undefined,start+365*day),[])
  assert.deepEqual(await recount(db,start+365*day+minute),{players:10,racers:0})
})

test('a browser counts once, and as a racer once, however often it comes back',async()=>{
  const {db,sql}=database()
  const [a,b]=[uuid(),uuid()]
  session(sql,{id:'a1',player:a,at:start})
  assert.deepEqual(await recount(db,start+minute),{players:1,racers:0})
  // A starts a race later in the same session.
  session(sql,{id:'a1',player:a,at:start+11*minute,revision:2,challenges:1,active:120000})
  assert.deepEqual(await recount(db,start+12*minute),{players:1,racers:1})
  for(let i=1;i<5;i++){
    session(sql,{id:'a'+(i+1),player:a,at:start+i*day,challenges:i%2})
    assert.deepEqual(await recount(db,start+i*day+minute),{players:1,racers:1})
    assert.deepEqual(await recount(db,start+i*day+11*minute),{players:1,racers:1})
  }
  session(sql,{id:'b1',player:b,at:start+5*day})
  session(sql,{id:'b2',player:b,at:start+5*day+minute,input:'keyboard'})
  assert.deepEqual(await recount(db,start+5*day+2*minute),{players:2,racers:1})
  session(sql,{id:'b3',player:b,at:start+6*day,challenges:2,finishes:1})
  assert.deepEqual(await recount(db,start+6*day+minute),{players:2,racers:2})
  same(sql)
  const board=await (await race(new Request(origin+'/race/board?route='+version),{PLAY:db},start+6*day+minute)).json()
  assert.deepEqual([board.players,board.racers],[2,2])
})

test('each pass keeps every total equal to counting every record again',async()=>{
  const {db,sql}=database()
  let seed=11
  const rand=()=>(seed=seed*48271%2147483647)/2147483647
  const pick=list=>list[Math.floor(rand()*list.length)]
  const browsers=[],open=[],waiting=[]
  const courses=['island','loop','c-k3x9q2']
  let now=start,n=0
  for(let pass=0;pass<240;pass++){
    for(let k=Math.floor(rand()*14);k--;){
      // Now and then a report stamped a little before the last pass, as a
      // request still in flight would be.
      const at=now+Math.floor(rand()*10*minute)-(rand()<.05?4*minute:0)
      const r=rand()
      if(r<.35&&open.length){
        const s=pick(open)
        s.revision++
        s.challenges+=rand()<.3?1:0
        s.finishes=Math.min(s.challenges,s.finishes+(rand()<.2?1:0))
        session(sql,{...s,at:Math.max(at,s.at),active:60000*s.revision,swings:s.revision>2?3:0,peak:100+s.revision})
      }else if(r<.7){
        if(!browsers.length||rand()<.5)browsers.push(uuid())
        const s={id:'s'+n++,player:pick(browsers),at,input:pick(['touch','touch','keyboard','gamepad']),revision:1,
          challenges:rand()<.2?1:0,finishes:0}
        session(sql,s)
        open.push(s)
      }else if(r<.85&&waiting.length){
        // An attempt that waited is taken up again: it ends, maybe in
        // another look.
        const a=waiting.splice(Math.floor(rand()*waiting.length),1)[0]
        const end=pick(['finish','restart','idle'])
        attempt(sql,{...a,at:Math.max(at,a.at),end,time:end==='finish'?3000+Math.floor(rand()*900):null,revision:a.revision+1,
          person:rand()<.3?pick(['tam','nia','kai']):a.person})
      }else if(browsers.length){
        const end=pick(['finish','restart','strayed','idle','hidden'])
        const a={id:'t'+n++,player:pick(browsers),at,course:pick(courses),input:pick(['touch','keyboard']),
          person:rand()<.1?null:pick(['tam','nia','rook']),end,time:end==='finish'?3000+Math.floor(rand()*900):null,revision:1}
        attempt(sql,a)
        if(end==='idle'||end==='hidden')waiting.push(a)
      }
    }
    now+=2*60*minute
    // Sessions and attempts end within a day.
    while(open.length&&open[0].at<now-day)open.shift()
    while(waiting.length&&waiting[0].at<now-day)waiting.shift()
    await recount(db,now)
    same(sql,'pass '+pass)
  }
  const f=full(sql)
  assert(f.totals[0][0]>100&&f.totals[0][1]>40&&f.attempt_days.length>50,JSON.stringify(f.totals))
  assert(f.attempt_days.some(r=>r[1]==='c-k3x9q2'))
  // The stage tables are empty between passes, and only attempts that may
  // still change are remembered.
  assert.equal(sql.prepare('SELECT (SELECT COUNT(*) FROM player_stage)+(SELECT COUNT(*) FROM attempt_stage) AS n').get().n,0)
  assert(sql.prepare('SELECT COUNT(*) AS n FROM attempt_folds').get().n<sql.prepare('SELECT COUNT(*) AS n FROM race_attempts').get().n/4)
})

test('the counts never fall: not below what was stored before, nor if the totals are lost',async()=>{
  const {db,sql}=database()
  for(let i=0;i<6;i++)session(sql,{id:'s'+i,player:'p'+i,at:start+i*1000,challenges:i%2})
  assert.deepEqual(await recount(db,start+minute),{players:6,racers:3})
  sql.exec("UPDATE race_stats SET value=9 WHERE key='players'")
  assert.deepEqual(await recount(db,start+11*minute),{players:9,racers:3})
  session(sql,{id:'s6',player:'p6',at:start+day})
  assert.deepEqual(await recount(db,start+day+minute),{players:9,racers:3})
  for(let i=7;i<10;i++)session(sql,{id:'s'+i,player:'p'+i,at:start+2*day+i*1000})
  assert.deepEqual(await recount(db,start+2*day+minute),{players:10,racers:3})
  sql.exec("UPDATE play_totals SET value=0 WHERE key IN ('players','racers')")
  assert.deepEqual(await recount(db,start+2*day+11*minute),{players:10,racers:3})
})

test('history.sql fills the totals from the records stored, twice changes nothing, and nothing is lost before the deploy',async()=>{
  // A database as it stands before the totals, with the counts the earlier
  // Worker stored from every session.
  const {db,sql}=database(':memory:',['play','race','attempts'])
  const older=()=>sql.exec(`WITH seen AS MATERIALIZED (SELECT COUNT(DISTINCT CASE WHEN challenges>0 THEN player_id END) AS racers,
    COUNT(DISTINCT player_id) AS players FROM play_sessions)
    INSERT INTO race_stats (key,value,at) SELECT 'racers',racers,0 FROM seen UNION ALL SELECT 'players',players,0 FROM seen WHERE true
    ON CONFLICT(key) DO UPDATE SET value=excluded.value,at=excluded.at`)
  for(let i=0;i<40;i++){
    const at=start+(i%4)*day+i*minute
    session(sql,{id:'s'+i,player:'p'+(i%15),at,input:i%3?'touch':'keyboard',challenges:i%4===0?1:0,finishes:i%8===0?1:0})
    attempt(sql,{id:'t'+i,player:'p'+(i%15),at,course:i%5?'island':'c-abc',end:i%3?'restart':i%2?'finish':'idle',time:i%3||!(i%2)?null:3100+i})
  }
  session(sql,{id:'s1',player:'p1',at:start+3*day+50*minute,revision:2,challenges:1,active:120000})
  older()
  const before=await (await race(new Request(origin+'/race/board?route='+version),{PLAY:db},start+4*day)).json()
  assert.deepEqual([before.players,before.racers],[15,full(sql).totals[0][1]])
  // A Worker deployed before the tables are made changes nothing stored.
  await assert.rejects(recount(db,start+4*day),/no such table/)
  // A run that stopped partway, then the whole file: as if run once.
  const statements=history.split(/;\n/)
  sql.exec(statements.slice(0,Math.floor(statements.length*.7)).join(';\n')+';')
  sql.exec(history)
  same(sql,'after the fill')
  const once=dump(sql)
  sql.exec(history)
  assert.equal(dump(sql),once)
  // Between the fill and the deploy the earlier Worker still runs: a new
  // browser races, an old one starts its first race, an attempt that
  // waited finishes, and the earlier counts are stored again.
  session(sql,{id:'new',player:'q1',at:start+4*day,challenges:1})
  session(sql,{id:'s2',player:'p2',at:start+4*day+minute,revision:3,challenges:2})
  attempt(sql,{id:'t0',player:'p0',at:start+4*day+2*minute,end:'finish',time:2999,revision:2})
  older()
  // The new Worker's first pass counts each once.
  const counted=await recount(db,start+4*day+10*minute)
  same(sql,'first pass')
  assert.deepEqual(counted,{players:16,racers:full(sql).totals[0][1]})
  assert.deepEqual(await recount(db,start+4*day+20*minute),counted)
  // The file again after the deploy: nothing changes.
  const after=dump(sql)
  sql.exec(history)
  assert.equal(dump(sql),after)
  // On an empty database it only makes the tables.
  const empty=database(':memory:',['play','race','attempts'])
  empty.sql.exec(history)
  assert.deepEqual(kept(empty.sql).totals,[[0,0]])
  same(empty.sql)
})

test('a browser\'s days are kept for the longest range asked for, then made again only from the records',async()=>{
  const {db,sql}=database()
  for(let i=0;i<5;i++)session(sql,{id:'s'+i,player:'p'+i,at:start+i*day})
  await recount(db,start+5*day)
  for(let i=0;i<5;i++)await recount(db,start+(keepDays+2)*day+i*10*minute)
  assert.equal(sql.prepare('SELECT MIN(day) AS d FROM player_days').get().d,date(start+2*day))
  // The day totals and the browsers stay.
  assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM play_day_totals WHERE input_type='all'").get().n,5)
  assert.deepEqual(await recount(db,start+(keepDays+3)*day),{players:5,racers:0})
})

test('old days move to the archive, checked before they leave the database, and a rerun changes nothing',async()=>{
  const {db,sql}=database()
  const now=start+80*day
  // Three old days and today, of sessions and attempts.
  for(const [d,count] of [[2,30],[5,20],[25,10],[80,5]])for(let i=0;i<count;i++){
    const at=start+d*day+i*minute
    session(sql,{id:`s${d}-${i}`,player:'p'+(i%7),at,challenges:i%3===0?1:0})
    attempt(sql,{id:`t${d}-${i}`,player:'p'+(i%7),at,end:i%4?'restart':'finish',time:i%4?null:3000+i})
  }
  await recount(db,start+day*3)
  await recount(db,start+day*6)
  await recount(db,start+day*26)
  await recount(db,now)
  const totals=kept(sql)
  const r2=bucket()
  // An archive that loses what it was given: nothing leaves the database.
  const lossy={...r2,get:async key=>{const o=await r2.get(key);return {...o,arrayBuffer:async()=>(await o.arrayBuffer()).slice(0,20)}}}
  await assert.rejects(archive(db,lossy,now))
  assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM play_sessions').get().n,65)
  assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM history_archive').get().n,0)
  // Each pass moves the oldest day of each, past 60 days.
  const moved=await archive(db,r2,now)
  assert.deepEqual(moved.map(m=>[m.table,m.day,m.part,m.rows,m.deleted]),
    [['play_sessions',date(start+2*day),0,30,30],['race_attempts',date(start+2*day),0,30,30]])
  const name=archiveKey('play_sessions',date(start+2*day),0)
  assert.equal(name,'history/play_sessions/'+date(start+2*day)+'.ndjson.gz')
  const object=await r2.get(name)
  const lines=(await gunzip(await object.arrayBuffer())).trim().split('\n').map(l=>JSON.parse(l))
  assert.equal(lines.length,30)
  assert.equal(object.customMetadata.rows,'30')
  assert.deepEqual(Object.keys(lines[0]),sql.prepare('PRAGMA table_info(play_sessions)').all().map(c=>c.name))
  assert.deepEqual(lines.map(l=>l.session_id).sort(),Array.from({length:30},(_,i)=>'s2-'+i).sort())
  assert.equal(sql.prepare(`SELECT COUNT(*) AS n FROM play_sessions WHERE day='${date(start+2*day)}'`).get().n,0)
  assert.deepEqual(sql.prepare('SELECT tbl,day,part,key,rows FROM history_archive ORDER BY tbl').all().map(r=>Object.values(r)),
    [['play_sessions',date(start+2*day),0,name,30],['race_attempts',date(start+2*day),0,'history/race_attempts/'+date(start+2*day)+'.ndjson.gz',30]])
  // The day 25 days in is under 60 days old at `now`: it stays. The next
  // pass takes the day 5 days in.
  assert.deepEqual((await archive(db,r2,now+10*minute)).map(m=>[m.table,m.day]),[['play_sessions',date(start+5*day)],['race_attempts',date(start+5*day)]])
  assert.deepEqual(await archive(db,r2,now+20*minute),[])
  // The totals and the counts are untouched, and the passes go on.
  await recount(db,now+30*minute)
  assert.deepEqual(kept(sql),totals)
  // Run again: nothing more is written or deleted.
  const objects=JSON.stringify([...r2.store.keys()]),rows=sql.prepare('SELECT COUNT(*) AS n FROM play_sessions').get().n
  assert.deepEqual(await archive(db,r2,now+30*minute),[])
  assert.equal(JSON.stringify([...r2.store.keys()]),objects)
  assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM play_sessions').get().n,rows)
  // A pass that dies after writing, before the rows leave: the next writes
  // the same object again and finishes, once.
  const later=start+(25+archiveAfter+1)*day
  // A record of an old day that changes after all (a page left open) stays
  // until the passes have read past it, then goes into a second part.
  session(sql,{id:'s25-0',player:'p0',at:later-minute,revision:9})
  // A pass that dies after writing, before the rows leave: the next writes
  // the same object again and finishes, once.
  const dying={...r2,get:async key=>{await r2.get(key);throw new Error('gone')}}
  await assert.rejects(archive(db,dying,later))
  assert(r2.store.has('history/play_sessions/'+date(start+25*day)+'.ndjson.gz'))
  assert.equal(sql.prepare(`SELECT COUNT(*) AS n FROM play_sessions WHERE day='${date(start+25*day)}'`).get().n,10)
  assert.deepEqual((await archive(db,r2,later)).map(m=>[m.table,m.part,m.rows,m.deleted]),[['play_sessions',0,9,9],['race_attempts',0,10,10]])
  assert.equal(sql.prepare(`SELECT COUNT(*) AS n FROM play_sessions WHERE day='${date(start+25*day)}'`).get().n,1)
  assert.deepEqual(await archive(db,r2,later+minute),[])
  session(sql,{id:'fresh',player:'p9',at:later+10*minute})
  await recount(db,later+20*minute)
  const part=await archive(db,r2,later+21*minute)
  assert.deepEqual(part.map(m=>[m.table,m.day,m.part,m.rows,m.deleted]),[['play_sessions',date(start+25*day),1,1,1]])
  assert(r2.store.has('history/play_sessions/'+date(start+25*day)+'.1.ndjson.gz'))
  assert.deepEqual(await archive(db,r2,later+31*minute),[])
})

test('the Worker\'s schedule keeps the totals, then archives only with an archive bound',async()=>{
  const {default:worker}=await import('../worker/index.js')
  const {db,sql}=database()
  const old=Date.now()-(archiveAfter+5)*day
  session(sql,{id:'old',player:'p',at:old})
  await recount(db,old+minute)
  session(sql,{id:'new',player:'q',at:Date.now()})
  const run=async env=>{const work=[];await worker.scheduled({},env,{waitUntil:p=>work.push(p)});return Promise.all(work)}
  assert.deepEqual(await run({PLAY:db}),[{players:2,racers:0}])
  assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM play_sessions').get().n,2)
  const r2=bucket()
  await run({PLAY:db,ARCHIVE:r2})
  assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM play_sessions').get().n,1)
  assert.equal(r2.store.size,1)
  assert.deepEqual(await recount(db),{players:2,racers:0})
})

test('a day of more records than one file holds goes in parts, each checked',async()=>{
  const {db,sql}=database()
  const {most}=await import('../worker/history.js')
  assert.equal(most,50000)
  const at=start
  const n=most+30
  sql.exec('BEGIN')
  for(let i=0;i<n;i++)session(sql,{id:'s'+String(i).padStart(6,'0'),player:'p'+(i%50),at:at+(i%600)*1000})
  sql.exec('COMMIT')
  await recount(db,at+day)
  const r2=bucket()
  const later=at+(archiveAfter+1)*day
  session(sql,{id:'today',player:'q',at:later})
  await recount(db,later+10*minute)
  assert.deepEqual((await archive(db,r2,later)).map(m=>[m.table,m.part,m.rows,m.deleted]),[['play_sessions',0,most,most]])
  assert.deepEqual((await archive(db,r2,later)).map(m=>[m.table,m.part,m.rows,m.deleted]),[['play_sessions',1,30,30]])
  assert.deepEqual(await archive(db,r2,later),[])
  assert.deepEqual([...r2.store.keys()].sort(),['history/play_sessions/'+date(start)+'.1.ndjson.gz','history/play_sessions/'+date(start)+'.ndjson.gz'])
  assert.deepEqual(await recount(db,later+20*minute),{players:51,racers:0})
})

test('a pass that reads records again unchanged writes none of their totals again',async()=>{
  const {db,sql}=database()
  const players=[uuid(),uuid(),uuid()]
  for(let i=0;i<9;i++){
    session(sql,{id:'s'+i,player:players[i%3],at:start+i*minute,input:i%2?'touch':'keyboard',challenges:i%2})
    attempt(sql,{id:'t'+i,player:players[i%3],at:start+i*minute,end:i%3?'finish':'idle',time:i%3?3000+i:null})
  }
  await recount(db,start+10*minute)
  same(sql,'first pass')
  // The rows changed, by what was done to which table ('INSERT INTO
  // player_days'), whatever a WITH ahead of it reads.
  const changed={}
  const tally=(query,result)=>{
    const done=query.match(/^\s*(?:INSERT INTO|UPDATE|DELETE FROM) \w+|\)\s*(INSERT INTO|UPDATE|DELETE FROM) \w+/)
    const key=(done[1]?done[0].replace(/^\)\s*/,''):done[0]).trim()
    changed[key]=(changed[key]??0)+(result?.meta?.changes??0)
    return result
  }
  const counting={
    ...db,
    prepare(query,args){
      const statement=db.prepare(query,args)
      return {...statement,bind:(...values)=>counting.prepare(query,values),
        run:async()=>tally(query,await statement.run()),get sent(){return [query,args??[]]}}
    },
    async batch(statements){
      const results=await db.batch(statements)
      statements.forEach((s,i)=>tally(s.sent[0],results[i]))
      return results
    }
  }
  // The next pass reads the same records again (they are within its
  // overlap) and nothing of them has changed.
  await recount(counting,start+12*minute)
  same(sql,'second pass')
  // The day totals move by a few rows per day and pass, off and on again.
  for(const done of ['INSERT INTO player_days','INSERT INTO play_players','UPDATE play_players','INSERT INTO attempt_folds'])
    assert.equal(changed[done]??0,0,done+' '+JSON.stringify(changed))
  assert(changed['INSERT INTO play_totals']>0,JSON.stringify(changed))
  // A change is still written.
  session(sql,{id:'s0',player:players[0],at:start+13*minute,input:'keyboard',revision:2,swings:4})
  await recount(counting,start+14*minute)
  same(sql,'after a change')
  assert(changed['INSERT INTO player_days']>0,JSON.stringify(changed))
})
