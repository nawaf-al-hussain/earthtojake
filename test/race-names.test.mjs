// The boards read from race_names, which the database keeps as race_times
// changes, against the board as it was read before: every visible row of a
// board ranked again on each read. Every way race_times is written, on many
// boards of several courses, with names shared, spelled apart, hidden,
// renamed and cleared, and the lists, counts and ranks must come out the same.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {race,save,digest} from '../worker/race.js'
import * as loop from '../src/game/routes/course.js'
import * as island from '../src/game/routes/manhattan.js'
import {plain} from '../src/game/routes/names.js'
import {database} from './d1.mjs'

const origin='https://example.com'
const day=86400000
const date=ms=>new Date(ms).toISOString().slice(0,10)
const noon=Date.UTC(2026,11,15,12)
const same="lower(replace(replace(replace(name,' ',''),'_',''),'-',''))"

// The reads as they were: the definition the boards keep to.
const before={
  board:(sql,route,board,limit=50)=>sql.prepare(`SELECT name,time,at,COUNT(*) OVER () AS total FROM (SELECT name,time_cs AS time,set_at AS at,
    ${same} AS who,ROW_NUMBER() OVER (PARTITION BY ${same} ORDER BY time_cs,set_at,player_id) AS n
    FROM race_times WHERE route=? AND board=? AND hidden=0) WHERE n=1 ORDER BY time,at,who LIMIT ?`).all(route,board,limit).map(r=>({...r})),
  ahead:(sql,route,board,time)=>sql.prepare(`SELECT COUNT(*) AS n FROM (SELECT 1 FROM race_times
    WHERE route=? AND board=? AND hidden=0 AND time_cs<? GROUP BY ${same} LIMIT 1000)`).get(route,board,time).n,
  stands:(sql,route,board,player,key)=>{
    const r=sql.prepare(`WITH best AS (SELECT time_cs AS t,set_at AS s FROM race_times
      WHERE route=? AND board=? AND (player_id=? OR hidden=0 AND ${same}=?) ORDER BY time_cs,set_at LIMIT 1)
      SELECT t AS time,(SELECT COUNT(*) FROM (SELECT 1 FROM race_times WHERE route=? AND board=? AND hidden=0
        AND ${same}<>? AND (time_cs<t OR time_cs=t AND (set_at<s OR set_at=s AND ${same}<?)) GROUP BY ${same} LIMIT 1000)) AS n
      FROM best`).get(route,board,player,key,route,board,key,key)
    return r?{time:r.time,n:r.n}:null
  },
}
// race_names and race_boards as they would be made afresh from race_times.
const kept=sql=>({
  names:sql.prepare('SELECT route,board,who,name,time_cs,set_at FROM race_names ORDER BY route,board,who').all().map(r=>({...r})),
  boards:sql.prepare('SELECT route,board,names FROM race_boards ORDER BY route,board').all().map(r=>({...r})),
})
const fresh=sql=>({
  names:sql.prepare(`SELECT route,board,who,name,time_cs,set_at FROM (SELECT route,board,${same} AS who,name,time_cs,set_at,
    ROW_NUMBER() OVER (PARTITION BY route,board,${same} ORDER BY time_cs,set_at,player_id) AS n
    FROM race_times WHERE hidden=0) WHERE n=1 ORDER BY route,board,who`).all().map(r=>({...r})),
  boards:sql.prepare(`SELECT route,board,COUNT(*) AS names FROM (SELECT DISTINCT route,board,${same} FROM race_times WHERE hidden=0)
    GROUP BY route,board ORDER BY route,board`).all().map(r=>({...r})),
})

// A small seeded random source, so a failure can be run again.
function random(seed){
  return ()=>{seed=seed+0x6D2B79F5|0;let t=Math.imul(seed^seed>>>15,1|seed);t=t+Math.imul(t^t>>>7,61|t)^t;return ((t^t>>>14)>>>0)/4294967296}
}

// The Worker's answer for a course's boards on a day, against the same
// answer built from the reads as they were.
async function compare(db,sql,course,now,mine,label){
  const query='?route='+course.version+(mine?'&mine='+mine.join(','):'')
  const got=await (await race(new Request(origin+'/race/board'+query),{PLAY:db},now)).json()
  const today=date(now)
  const expected={}
  for(const [tab,board,time] of [['day',today,mine?.[0]],['all','all',mine?.[1]]]){
    const listed=before.board(sql,course.version,board)
    const rows=listed.map(({name,time,at})=>({name,time,date:date(at*1000)}))
    let rank=null
    if(time)rank=rows.length<50||time<=rows.at(-1).time?rows.filter(r=>r.time<time).length+1:
      (n=>n>=1000?null:n+1)(before.ahead(sql,course.version,board,time))
    expected[tab]={rows,rank,total:listed[0]?.total??0}
  }
  assert.deepEqual(got.boards,expected,label)
}

const players=Array.from({length:24},(_,i)=>'p'+String(i).padStart(2,'0'))
const spellings=['Sky Heron','skyheron','SKY_HERON','sky-heron','Rook','rook','R_ook','Wren','W R E N','Kite','Kite2','Late Heron','Ash','ash ']
  .map(n=>n.trim())

test('race_names keeps each board exactly as ranking every row did, whatever writes race_times',async()=>{
  for(const seed of [1,2,3,4,5,6]){
    const rnd=random(seed),pick=a=>a[Math.floor(rnd()*a.length)]
    const {db,sql}=database()
    const routes=[loop.version,island.version,'c-a1b2c3d4']
    const days=[date(noon),date(noon-day),date(noon-40*day)]
    // Few times and moments, so ties on the time and on when it was set are common.
    const time=()=>3000+10*Math.floor(rnd()*12)
    const at=()=>noon/1000-Math.floor(rnd()*4)*3600
    const writes={
      async run(){
        const route=pick(routes),player=pick(players),name=pick(spellings),t=time(),s=at()
        const row=board=>[route,board,player,name,t,'[]','touch','r'+rnd(),rnd()<.1?1:0,s,s]
        const old=Object.fromEntries(sql.prepare('SELECT board FROM race_times WHERE route=? AND player_id=?').all(route,player).map(r=>[r.board,r]))
        const first=await save(db,[row(pick(days)),row('all')],'2.6',old)
        assert.equal(first,!old.all)
      },
      rename(){sql.prepare('UPDATE race_times SET name=?,changed_at=? WHERE player_id=?').run(pick(spellings),noon/1000,pick(players))},
      hideName(){sql.prepare(`UPDATE race_times SET hidden=1 WHERE ${same}=?`).run(plain(pick(spellings)))},
      hidePlayer(){sql.prepare('UPDATE race_times SET hidden=1 WHERE player_id=?').run(pick(players))},
      show(){sql.prepare(`UPDATE race_times SET hidden=0 WHERE ${rnd()<.5?'player_id=?':same+'=?'}`).run(rnd()<.5?pick(players):plain(pick(spellings)))},
      clear(){sql.prepare('DELETE FROM race_times WHERE rowid IN (SELECT rowid FROM race_times WHERE board<? LIMIT ?)').run(date(noon-35*day),1+Math.floor(rnd()*3))},
      remove(){sql.prepare('DELETE FROM race_times WHERE rowid=(SELECT rowid FROM race_times ORDER BY random() LIMIT 1)').run()},
      // By hand: a time made worse, a row moved to another board.
      worse(){sql.prepare('UPDATE race_times SET time_cs=time_cs+20,set_at=set_at+1 WHERE rowid=(SELECT rowid FROM race_times ORDER BY random() LIMIT 1)').run()},
      move(){sql.prepare('UPDATE OR IGNORE race_times SET board=? WHERE rowid=(SELECT rowid FROM race_times ORDER BY random() LIMIT 1)').run(pick(days))},
    }
    const odds=[['run',10],['rename',2],['hideName',1],['hidePlayer',1],['show',2],['clear',1],['remove',1],['worse',1],['move',1]]
    const all=odds.reduce((a,[,w])=>a+w,0)
    for(let step=0;step<400;step++){
      let r=rnd()*all,kind
      for(const [k,w] of odds)if((r-=w)<0){kind=k;break}
      await writes[kind]()
      assert.deepEqual(kept(sql),fresh(sql),`seed ${seed}, step ${step}, after ${kind}`)
      if(step%20===19){
        for(const course of [loop,island])for(const now of [noon,noon-day]){
          await compare(db,sql,course,now,null,`seed ${seed}, step ${step}`)
          await compare(db,sql,course,now,[time(),time()],`seed ${seed}, step ${step}, ranks`)
        }
      }
    }
    assert.ok(sql.prepare('SELECT COUNT(*) AS n FROM race_names').get().n>10)
  }
})

// Many names on a board, so the lists are cut at fifty and ranks are counted
// beyond them, up to the depth the board counts to.
test('long boards: the top fifty, the counts and the ranks beyond the list are the same',async()=>{
  const {db,sql}=database()
  const rnd=random(7)
  const add=sql.prepare(`INSERT INTO race_times (route,board,player_id,name,time_cs,splits,input_type,run,hidden,set_at,changed_at)
    VALUES (?,?,?,?,?,'[]','touch','r',?,?,?)`)
  for(const course of [loop,island])for(const board of [date(noon),'all']){
    const n=board==='all'?1600:300
    for(let i=0;i<n;i++){
      // Two hundred names shared by several browsers in several spellings, the rest their own.
      const name=rnd()<.4?['Player ','player_','PLAYER-'][i%3]+Math.floor(rnd()*200):'Racer'+i
      const s=noon/1000-Math.floor(rnd()*50)
      add.run(course.version,board,'b'+i,name,3000+Math.floor(rnd()*3000),rnd()<.02?1:0,s,s)
    }
  }
  assert.deepEqual(kept(sql),fresh(sql))
  for(const course of [loop,island]){
    await compare(db,sql,course,noon,null,'lists')
    for(let i=0;i<40;i++)await compare(db,sql,course,noon,[3000+Math.floor(rnd()*3000),3000+Math.floor(rnd()*3000)],'ranks')
    await compare(db,sql,course,noon,[3001,5999],'edges')
  }
})

// Runs sent through the Worker, scored against the reads as they were: the
// best and the rank a run is told are the name's, as before.
test('a run is told the same best and rank as before, on both boards',async()=>{
  const {db,sql}=database()
  const rnd=random(11),pick=a=>a[Math.floor(rnd()*a.length)]
  let now=noon
  const call=async(path,message)=>{
    const body=JSON.stringify(message)
    const response=await race(new Request(origin+path,{method:'POST',body,headers:{Origin:origin,
      'Content-Type':'application/json','Content-Length':String(Buffer.byteLength(body))}}),{PLAY:db},now)
    return {status:response.status,data:await response.json()}
  }
  const splits=(course,time)=>{const w=course.fastest.map(f=>f+50),whole=w.reduce((a,b)=>a+b);let s=0;return w.map(x=>Math.round(time*(s+=x)/whole))}
  const ids=Array.from({length:30},()=>crypto.randomUUID())
  let checked=0
  for(let i=0;i<240;i++){
    const course=pick([loop,island]),id=pick(ids),name=pick(spellings)
    now+=10000+Math.floor(rnd()*3)*day/8
    const time=Math.round(course.fastestRun*(1.5+Math.floor(rnd()*8)/4))
    const {data:{token}}=await call('/race/start',{v:1,route:course.version})
    const r=await call('/race/submit',{v:1,route:course.version,id,name,token,splits:splits(course,time),input:'touch',physics:course.physics})
    if(r.status!==200)continue
    const player=await digest(id),key=plain(name)
    const place=n=>n>=1000?null:n+1
    const daily=before.stands(sql,course.version,date(now),player,key),ever=before.stands(sql,course.version,'all',player,key)
    assert.deepEqual(r.data.best,{day:daily.time,all:ever.time})
    assert.deepEqual(r.data.rank,{day:place(daily.n),all:place(ever.n)})
    checked++
    // Now and then the owner hides a name or shows it again, bans a browser,
    // whose runs from then on are hidden, or bans a name, which is refused.
    if(rnd()<.05)sql.prepare(`UPDATE race_times SET hidden=? WHERE ${same}=?`).run(rnd()<.6?1:0,plain(pick(spellings)))
    if(rnd()<.02)sql.prepare('INSERT OR IGNORE INTO race_bans (entry) VALUES (?)').run(await digest(pick(ids)))
    if(rnd()<.01)sql.prepare('INSERT OR IGNORE INTO race_bans (entry) VALUES (?)').run(plain(pick(spellings)))
    if(i%40===39)for(const c of [loop,island])await compare(db,sql,c,now,[c.fastestRun*2,c.fastestRun*3],'boards, run '+i)
  }
  assert.ok(checked>150)
  assert.ok(sql.prepare('SELECT COUNT(*) AS n FROM race_bans').get().n>=3)
  assert.ok(sql.prepare('SELECT COUNT(*) AS n FROM race_times WHERE hidden=1').get().n>0)
  assert.deepEqual(kept(sql),fresh(sql))
})

// Statements of race.sql, one at a time: a trigger's body is part of its own.
const statements=text=>{
  const out=[]
  let current='',inside=false
  for(const line of text.split('\n')){
    if(!current.trim()&&/^\s*--/.test(line))continue
    current+=line+'\n'
    if(/^CREATE TRIGGER/.test(line))inside=true
    if(inside?/^END;\s*$/.test(line):/;\s*$/.test(line)){out.push(current);current='';inside=false}
  }
  return out
}

test('race.sql fills race_names on a database made before it, writes nothing applied again, and holds with runs in between',async()=>{
  const schema=readFileSync(new URL('../worker/race.sql',import.meta.url),'utf8')
  const parts=statements(schema)
  assert.ok(parts.length>15&&parts.some(p=>/^CREATE TRIGGER/m.test(p)))
  for(const seed of [21,22,23]){
    const rnd=random(seed),pick=a=>a[Math.floor(rnd()*a.length)]
    const {db,sql}=database()
    // A database as it was: no names table, no counts, no triggers.
    for(const t of ['race_names_insert','race_names_update','race_names_leave','race_names_delete','race_boards_add','race_boards_drop'])
      sql.exec('DROP TRIGGER '+t)
    sql.exec('DROP TABLE race_names; DROP TABLE race_boards; DROP INDEX race_who; DROP INDEX race_days')
    sql.exec('CREATE INDEX race_board ON race_times(route, board, hidden, time_cs, set_at)')
    const runs=async n=>{
      for(let i=0;i<n;i++){
        const route=pick([loop.version,island.version]),player=pick(players),name=pick(spellings),t=3000+10*Math.floor(rnd()*10),s=noon/1000+Math.floor(rnd()*3)
        const old=Object.fromEntries(sql.prepare('SELECT board FROM race_times WHERE route=? AND player_id=?').all(route,player).map(r=>[r.board,r]))
        await save(db,[[route,date(noon),player,name,t,'[]','touch','r',rnd()<.1?1:0,s,s],[route,'all',player,name,t,'[]','touch','r',0,s,s]],null,old)
        if(rnd()<.1)sql.prepare(`UPDATE race_times SET hidden=1 WHERE ${same}=?`).run(plain(pick(spellings)))
        if(rnd()<.1)sql.prepare('UPDATE race_times SET name=? WHERE player_id=?').run(pick(spellings),pick(players))
      }
    }
    await runs(150)
    // The statements one by one, with runs, renames and hidden names between
    // them, as a Worker from before keeps writing while it is applied.
    for(const part of parts){
      sql.exec(part)
      await runs(3)
    }
    assert.deepEqual(kept(sql),fresh(sql),`seed ${seed}`)
    for(const course of [loop,island])await compare(db,sql,course,noon,[3040,3050],`seed ${seed}`)
    // Applied again it writes nothing.
    const changes=()=>sql.prepare('SELECT total_changes() AS n').get().n
    const was=changes()
    sql.exec(schema)
    assert.equal(changes(),was)
    // And it mends a names table written around the triggers.
    sql.exec(`INSERT INTO race_names VALUES ('${loop.version}','all','nobody','Nobody',1,1);
      UPDATE race_names SET name='x' WHERE who=(SELECT who FROM race_names WHERE who<>'nobody' LIMIT 1);
      UPDATE race_boards SET names=names+5`)
    assert.notDeepEqual(kept(sql),fresh(sql))
    sql.exec(schema)
    assert.deepEqual(kept(sql),fresh(sql),`seed ${seed}, mended`)
  }
})

test('a board, a rank, a count and the clearing of old days read through indexes, never a whole table',async()=>{
  const {db,sql}=database()
  const queries=[]
  const watched={prepare:q=>{queries.push(q);return db.prepare(q)}}
  // Enough names that a time beyond the list is counted.
  for(let i=0;i<60;i++)for(const board of [date(noon),'all'])sql.prepare(`INSERT INTO race_times (route,board,player_id,name,time_cs,splits,
    input_type,run,set_at,changed_at) VALUES (?,?,?,?,?,'[]','touch','r',?,?)`).run(island.version,board,'b'+i,'Racer '+i,40000+i,noon/1000,noon/1000)
  const body=message=>{const text=JSON.stringify(message);return {method:'POST',body:text,headers:{Origin:origin,
    'Content-Type':'application/json','Content-Length':String(Buffer.byteLength(text))}}}
  const {token}=await (await race(new Request(origin+'/race/start',body({v:1,route:island.version})),{PLAY:watched},noon)).json()
  const w=island.fastest.map(f=>f+50),whole=w.reduce((a,b)=>a+b)
  let s=0
  const splits=w.map(x=>Math.round(island.fastestRun*3*(s+=x)/whole))
  assert.equal((await race(new Request(origin+'/race/submit',body({v:1,route:island.version,id:crypto.randomUUID(),name:'Rook',token,splits,
    input:'touch',physics:island.physics})),{PLAY:watched},noon+60000)).status,200)
  await race(new Request(origin+'/race/board?route='+island.version+'&mine=1,99999'),{PLAY:watched},noon)
  const reads=[...new Set(queries)].filter(q=>/race_(times|names|boards)/.test(q)&&!/^\s*INSERT/.test(q))
  assert.equal(reads.length,5,reads.join('\n'))
  for(const q of reads){
    const params=Math.max((q.match(/\?(?!\d)/g)||[]).length,...[...q.matchAll(/\?(\d+)/g)].map(m=>Number(m[1])))
    const plan=sql.prepare('EXPLAIN QUERY PLAN '+q).all(...Array.from({length:params},()=>'x'))
      .map(r=>r.detail)
    assert.ok(!plan.some(d=>/^SCAN race_/.test(d)),q+'\n'+plan.join('\n'))
  }
  // The rows that make a board's list come only from race_names and race_boards.
  assert.ok(queries.filter(q=>/ORDER BY time_cs,set_at,who LIMIT/.test(q)).every(q=>!/race_times/.test(q)))
})
