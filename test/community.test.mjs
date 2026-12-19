// Community courses on the Worker: publishing a course to the list with its
// maker's run through it, the list's order, taking a course down, each
// course's own board and the count of players who have finished it, on
// Node's SQLite.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {community} from '../worker/community.js'
import {race,digest,finishedKey} from '../worker/race.js'
import {courseOf} from '../worker/courses.js'
import {attempts} from '../worker/attempts.js'
import {encode,decode,MOST} from '../src/game/courses/code.js'
import {floors} from '../src/game/courses/course.js'
import {stages,refuse} from '../src/game/courses/fit.js'
import {edgesOf} from '../src/game/courses/place.js'
import {DAILY,NAME,routeOf} from '../src/game/courses/net.js'
import * as loop from '../src/game/routes/course.js'
import * as island from '../src/game/routes/manhattan.js'
import {database} from './d1.mjs'

const origin='https://example.com'
const noon=Date.UTC(2026,11,12,12)
const uuid=()=>crypto.randomUUID()
// A course in Sunset City spread along a line from the summit; `shift`
// moves it, so each is a course of its own.
const line=(n,shift=0)=>({city:'sunset',start:{x:94,y:460,z:294},
  orbs:Array.from({length:n},(_,i)=>({x:94-40-60*i,y:40+shift,z:294-30*(i%3)}))})
const code=(n=6,shift=0)=>encode(line(n,shift))

function site(){
  const {db,sql}=database()
  const env={PLAY:db}
  let now=noon
  async function call(path,message){
    const body=message===undefined?undefined:JSON.stringify(message)
    const request=new Request(origin+path,body===undefined?{}:{method:'POST',body,headers:{Origin:origin,
      'Content-Type':'application/json','Content-Length':String(Buffer.byteLength(body))}})
    const response=await (path.startsWith('/race/')?race:community)(request,env,now)
    const text=await response.text()
    return {status:response.status,cache:response.headers.get('Cache-Control'),data:text?JSON.parse(text):null}
  }
  // The maker's run through a course, as the game sends it with Publish:
  // on a ticket asked for the course's text as the run began, each leg its
  // share of `time` by its floor.
  async function cleared(text,time=20000){
    const made=decode(text)
    if(!made)return {token:'x',splits:[time],input:'keyboard'}
    const {data}=await call('/race/start',{v:1,code:text})
    const {fastest,fastestRun}=floors(made),weight=fastest.map(f=>f+50),whole=weight.reduce((x,y)=>x+y)
    time=Math.max(time,fastestRun,whole)
    let sum=0
    return {token:data?.token,splits:weight.map(w=>Math.round(time*(sum+=w)/whole)),input:'keyboard',physics:loop.physics}
  }
  const publish=async (id,name,text,author='Rook',run)=>
    call('/courses/publish',{v:1,id,author,name,code:text,run:run??await cleared(text)})
  const list=()=>call('/courses/list')
  // A run through a course, `time` hundredths long, on its board as the
  // game sends it: each leg takes its share by its floor (`legs`, the
  // course's fastest), or an even share of `legs` orbs.
  async function run(id,name,route,legs,time){
    now+=time*10+9000
    const {data:{token}}=await call('/race/start',{v:1,route})
    const weight=Array.isArray(legs)?legs.map(f=>f+50):Array(legs).fill(1),whole=weight.reduce((x,y)=>x+y)
    let sum=0
    const splits=weight.map(w=>Math.round(time*(sum+=w)/whole))
    return call('/race/submit',{v:1,route,id,name,token,splits,input:'keyboard'})
  }
  return {call,publish,cleared,list,run,sql,env,skip:ms=>now+=ms}
}

test('the Worker reads a course with the game\'s own decoder and checks it as the game checks a link',()=>{
  const text=code(8)
  assert.deepEqual(decode(text).orbs,line(8).orbs)
  assert.equal(refuse(decode(text),'sunset'),null)
  assert.equal(refuse(decode(text),'manhattan'),'city')
  assert.equal(refuse(null,'sunset'),'broken')
  assert.equal(refuse(decode(encode({city:'sunset',start:{x:94,y:460,z:294},orbs:[{x:5000,y:40,z:0}]})),'sunset'),'edge')
  // The edges written for the Worker are the ones each city sets as it is built.
  const index=JSON.parse(readFileSync(new URL('../data/island/index.json',import.meta.url),'utf8'))
  const [x0,z0,x1,z1]=index.bounds
  assert.deepEqual(stages.manhattan.edges,[['x',x0-500,1],['x',x1+500,-1],['z',z0-700,1],['z',z1+700,-1]])
  const world=readFileSync(new URL('../src/world.js',import.meta.url),'utf8')
  for(const flag of Object.keys(stages.sunset))assert.match(world,new RegExp('ctx\\.'+flag+'=true'))
  const sunset=edgesOf(stages.sunset)
  assert(sunset(94,294,20)&&!sunset(5000,0,20))
})

test('a course goes on the list with its maker\'s run, named, and the same course once',async()=>{
  const {publish,cleared,list,call,sql}=site()
  const a=uuid(),text=code()
  // Its maker's run through it is its board's first time.
  const run=await cleared(text,15000)
  const r=await publish(a,'  Bridge   Dash ',text,'Rook',run)
  assert.equal(r.status,200)
  const {course}=r.data
  assert.match(course.id,/^[0-9a-z]{8}$/)
  assert.deepEqual({...course,id:0},{id:0,name:'Bridge Dash',author:'Rook',city:'sunset',orbs:6,finished:1,code:text,at:noon/1000})
  assert.equal(r.data.time,run.splits.at(-1))
  const board=(await call('/race/board?route='+routeOf(course.id))).data.boards
  assert.deepEqual([board.all.rows.map(x=>[x.name,x.time]),board.day.rows.map(x=>x.name)],[[['Rook',run.splits.at(-1)]],['Rook']])
  const stored=sql.prepare('SELECT * FROM community_courses').all()
  assert.equal(stored.length,1)
  assert.equal(stored[0].player_id,await digest(a))
  assert.equal(stored[0].city,'sunset')
  // The same course again, from anyone and under any name: the one listed,
  // and their run goes nowhere.
  const again=await publish(uuid(),'Other Name',text,'Wren')
  assert.equal(again.status,200)
  assert.equal(again.data.existing,true)
  assert.equal(again.data.mine,false)
  assert.equal(again.data.course.id,course.id)
  assert.equal(again.data.course.name,'Bridge Dash')
  assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM community_courses').get().n,1)
  assert.deepEqual(sql.prepare('SELECT DISTINCT name FROM race_times').all().map(r=>r.name),['Rook'])
  // Its own maker again: theirs.
  assert.deepEqual([(await publish(a,'Bridge Dash',text)).data.mine],[true])
  const {data,cache}=await list()
  assert.match(cache,/max-age=10/)
  assert.deepEqual(data.courses,[{...course,best:run.splits.at(-1)}])
  // Each city's own course comes first, under the city's name in the game.
  assert.deepEqual(data.mains,[{city:'sunset',route:loop.version,title:loop.title,finished:0,best:null},
    {city:'manhattan',route:island.version,title:island.title,finished:0,best:null}])
  assert.equal(JSON.stringify(data).includes(await digest(a)),false)
  // One list for everyone: a city or anything else asked for is no part of it.
  assert.equal((await call('/courses/list?city=manhattan')).status,200)
})

test('a course is refused unless the game would race it in its city',async()=>{
  const {publish,sql}=site()
  const a=uuid()
  const far=encode({city:'sunset',start:{x:94,y:460,z:294},orbs:[{x:3000,y:40,z:0}]})
  const near=encode({city:'sunset',start:{x:94,y:460,z:294},orbs:[{x:0,y:40,z:0},{x:10,y:40,z:0}]})
  const low=encode({city:'sunset',start:{x:94,y:460,z:294},orbs:[{x:0,y:-25,z:0}]})
  const good=code(),spoilt=good.slice(0,8)+(good[8]==='A'?'B':'A')+good.slice(9)
  const island=encode({city:'manhattan',start:{x:.85,y:519.1,z:4.3},orbs:[{x:15000,y:100,z:5000}]})
  for(const [text,reason] of [[far,'edge'],[near,'near'],[low,'height'],[island,'edge'],['1s.AAAA','broken'],
    [spoilt,'broken'],['2s.'+code().slice(3),'broken'],['x'.repeat(700),'broken']]){
    const r=await publish(a,'Fine Name',text)
    assert.equal(r.status,400,reason)
    assert.deepEqual(r.data,{error:'course',reason})
  }
  // Past the most orbs a course holds: the decoder never reads it.
  const over=line(MOST+1)
  assert.equal(encode(over),null)
  assert.equal(decode(encode(line(MOST))).orbs.length,MOST)
  const run={token:'x',splits:[1],input:'keyboard'}
  for(const bad of [{v:2},{v:1,id:'x'},{v:1,id:uuid(),author:'Rook',name:'Fine Name',code:code()},
    {v:1,id:uuid(),author:'Rook',name:'Fine Name',code:code(),run,more:1}])
    assert.equal((await site().call('/courses/publish',bad)).status,400)
  assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM community_courses').get().n,0)
})

test('a course goes up only with its maker\'s honest run through it, on a ticket for that course',async()=>{
  const {publish,cleared,call,sql,skip}=site()
  const a=uuid(),text=code(5),other=code(5,7)
  const good=await cleared(text)
  const refused=async (run,reason)=>{
    const r=await publish(a,'Fine Course',text,'Rook',run)
    assert.deepEqual([r.status,r.data],[422,{error:'run',reason}],JSON.stringify(run))
  }
  // No run, a run with no ticket (the game was offline as it began), one on
  // another course's ticket, or on the city's.
  await refused({},'run')
  await refused({...good,token:null},'token')
  await refused({...good,token:(await cleared(other)).token},'token')
  await refused({...good,token:(await call('/race/start',{v:1,route:loop.version})).data.token},'token')
  // Faster than the course allows, out of order, a leg short, or more besides.
  const {fastest,fastestRun}=floors(decode(text))
  await refused({...good,splits:fastest.map((_,i)=>i+1)},'run')
  await refused({...good,splits:[...good.splits].reverse()},'run')
  await refused({...good,splits:good.splits.slice(1)},'run')
  await refused({...good,splits:good.splits.map(t=>t*fastestRun)},'run')
  await refused({...good,more:1},'run')
  await refused({...good,input:'mouse'},'run')
  // A ticket two hours old.
  skip(7200001)
  await refused(good,'token')
  assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM community_courses').get().n,0)
  assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM race_times').get().n,0)
  // A ticket is asked only for a course the game would race.
  assert.equal((await call('/race/start',{v:1,code:'1s.AAAA'})).status,400)
  assert.equal((await call('/race/start',{v:1,code:text,more:1})).status,400)
  // The course and its time go in together or not at all.
  sql.exec(`CREATE TRIGGER refuse BEFORE INSERT ON race_times BEGIN SELECT RAISE(ABORT,'refused'); END`)
  assert.equal((await publish(a,'Fine Course',text)).status,503)
  assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM community_courses').get().n,0)
  sql.exec('DROP TRIGGER refuse')
  assert.equal((await publish(a,'Fine Course',text)).status,200)
})

test('a course its maker published while turned away stays off the list with its time',async()=>{
  const {publish,list,sql}=site()
  const a=uuid()
  sql.prepare('INSERT INTO race_bans (entry) VALUES (?)').run(await digest(a))
  const r=await publish(a,'Quiet Hop',code(4))
  assert.equal(r.status,200)
  assert.equal(r.data.course.finished,1)
  assert.deepEqual((await list()).data.courses,[])
  assert.deepEqual({...sql.prepare('SELECT hidden,finishers FROM community_courses').get()},{hidden:1,finishers:0})
  assert.deepEqual(sql.prepare('SELECT DISTINCT hidden FROM race_times').all().map(r=>r.hidden),[1])
})

test('a course\'s name and its author\'s pass the board\'s checks, the name up to 24 letters',async()=>{
  const {publish,sql,skip}=site()
  const a=uuid()
  const turn=s=>s.replace(/[a-z]/g,c=>String.fromCharCode((c.charCodeAt(0)-84)%26+97))
  const tries=[['ab','short'],['x'.repeat(NAME+1),'long'],['Big '+turn('shpx')+' Run','blocked'],['www site','link'],
    ['<b>Run</b>','letters'],['',  'short']]
  for(const [name,reason] of tries){
    const r=await publish(a,name,code())
    assert.equal(r.status,422,name)
    assert.deepEqual(r.data,{error:'name',reason})
  }
  assert.deepEqual((await publish(a,'Fine Course',code(),'thisnameistoolong')).data,{error:'author',reason:'long'})
  assert.deepEqual((await publish(a,'Fine Course',code(),'')).data,{error:'author',reason:'short'})
  const long='Twenty Four Letters Long'
  assert.equal(long.length,NAME)
  assert.equal((await publish(a,long,code(5))).data.course.name,long)
  // Names the owner turned away, and reserved ones, as on the board.
  sql.prepare("INSERT INTO race_bans (entry) VALUES ('badplace'),('meanie')").run()
  skip(10000)
  assert.deepEqual((await publish(a,'Bad Place',code(4))).data,{error:'name',reason:'blocked'})
  assert.deepEqual((await publish(a,'Bad-Pl4ce',code(4))).data,{error:'name',reason:'blocked'})
  assert.deepEqual((await publish(a,'Fine Course',code(4),'Meanie')).data,{error:'author',reason:'blocked'})
  assert.deepEqual((await publish(a,'Official',code(4))).data,{error:'name',reason:'blocked'})
  assert.deepEqual((await publish(a,'Fine Course',code(4),'Admin')).data,{error:'author',reason:'blocked'})
  sql.prepare("INSERT INTO race_owners (player_id,name) VALUES (?,'admin')").run(await digest(a))
  assert.equal((await publish(a,'Fine Course',code(4),'Admin')).status,200)
})

test('one browser publishes fifty courses a day, and more the next, a few seconds apart',async()=>{
  const {publish,skip,env}=site()
  const a=uuid()
  for(let i=0;i<DAILY;i++){
    assert.equal((await publish(a,'Course '+i,code(3,i))).status,200)
    if(i===0){
      assert.deepEqual((await publish(a,'Too Soon',code(3,101))).data,{error:'busy'})
    }
    skip(10000)
  }
  assert.deepEqual((await publish(a,'One More',code(3,102))).data,{error:'limit',reason:'day'})
  // Another browser has its own.
  assert.equal((await publish(uuid(),'Theirs',code(3,103))).status,200)
  skip(86400000)
  assert.equal((await publish(a,'One More',code(3,102))).status,200)
  // The rate limiter, where it is bound, as on the board.
  env.RACE_LIMIT={limit:async()=>({success:false})}
  assert.deepEqual((await publish(uuid(),'Fine Course',code(3,120))).data,{error:'busy'})
})

test('the list ranks both cities by players who finished, all time, then newest, and shows its first fifty',async()=>{
  const {publish,list,run,skip,sql,call}=site()
  const ids=[]
  for(let i=0;i<4;i++){
    ids.push((await publish(uuid(),'Course '+i,code(3,i*3))).data.course.id)
    skip(60000)
  }
  // Course 1: three players, one of them twice; course 2: one. 0 and 3: none.
  const runners=[uuid(),uuid(),uuid()]
  for(const [who,name] of [[runners[0],'Wren'],[runners[1],'Kite'],[runners[2],'Lark']])
    assert.equal((await run(who,name,routeOf(ids[1]),3,9000)).status,200)
  assert.equal((await run(runners[0],'Wren',routeOf(ids[1]),3,8000)).status,200)
  assert.equal((await run(runners[1],'Kite',routeOf(ids[2]),3,9000)).status,200)
  // Each counts its maker too.
  const {data}=await list()
  assert.deepEqual(data.courses.map(c=>[c.name,c.finished]),[['Course 1',4],['Course 2',2],['Course 3',1],['Course 0',1]])
  // Each with the first time on its own board.
  for(const c of data.courses){
    const board=(await call('/race/board?route='+routeOf(c.id))).data.boards.all.rows
    assert.equal(c.best,board[0].time)
  }
  // The count from the backfill is the same as the one kept as runs arrive.
  sql.exec(readFileSync(new URL('../worker/community.sql',import.meta.url),'utf8'))
  assert.deepEqual(sql.prepare('SELECT name,finishers FROM community_courses ORDER BY name').all().map(r=>[r.name,r.finishers]),
    [['Course 0',1],['Course 1',4],['Course 2',2],['Course 3',1]])
  // A course taken down leaves the list and its board, at once for the database.
  sql.prepare("UPDATE community_courses SET hidden=1 WHERE id=?").run(ids[1])
  assert.deepEqual((await list()).data.courses.map(c=>c.name),['Course 2','Course 3','Course 0'])
  assert.equal((await run(uuid(),'Owl',routeOf(ids[1]),3,9000)).status,400)
  // A course on the island ranks among them by the same count.
  const isle=encode({city:'manhattan',start:{x:.85,y:519.1,z:4.3},orbs:[{x:-60,y:40,z:-80},{x:-140,y:40,z:-180}]})
  const there=(await publish(uuid(),'Isle Hop',isle)).data.course
  assert.equal(there.city,'manhattan')
  assert.equal((await run(runners[0],'Wren',routeOf(there.id),2,9000)).status,200)
  assert.equal((await run(runners[1],'Kite',routeOf(there.id),2,9000)).status,200)
  assert.deepEqual((await list()).data.courses.map(c=>[c.name,c.city]),
    [['Isle Hop','manhattan'],['Course 2','sunset'],['Course 3','sunset'],['Course 0','sunset']])
  // Fifty at most.
  for(let i=0;i<55;i++)sql.prepare(`INSERT INTO community_courses (id,code,city,name,player_id,author_name,orbs,created_at)
    VALUES (?,?,?,?,?,?,3,?)`).run('z'+String(i).padStart(7,'0'),'x'+i,i%2?'sunset':'manhattan','Filler '+i,'a','Rook',i)
  assert.equal((await list()).data.courses.length,50)
  // Read in the index's order, with no sort.
  const plan=sql.prepare(`EXPLAIN QUERY PLAN SELECT id FROM community_courses WHERE hidden=0 AND deleted=0
    ORDER BY finishers DESC,created_at DESC,id DESC LIMIT 50`).all().map(r=>r.detail).join('; ')
  assert.match(plan,/community_ranked/)
  assert.doesNotMatch(plan,/TEMP B-TREE/)
})

test('a published course keeps its own board, with the city\'s checks on every run',async()=>{
  const {publish,run,call,env}=site()
  const {data:{course}}=await publish(uuid(),'Short Hop',code(4))
  const route=routeOf(course.id)
  const own=await courseOf(env.PLAY,route)
  assert.equal(own.version,route)
  assert.equal(own.title,'Short Hop')
  const r=await run(uuid(),'Wren',route,4,6000)
  assert.equal(r.status,200)
  assert.deepEqual(r.data.rank,{day:1,all:1})
  const {data}=await call('/race/board?route='+route)
  assert.equal(data.route,route)
  assert.deepEqual(data.boards.all.rows.map(x=>x.name),['Wren','Rook'])
  // No faster than the course allows, every orb in order, under an hour.
  const {fastest,fastestRun}=floors(decode(course.code))
  assert(fastest.every(f=>f>0)&&fastestRun>0)
  for(const splits of [[1,2,3,4],[100,200,300],[600,500,700,800],[100000,200000,300000,400000]]){
    const {data:{token}}=await call('/race/start',{v:1,route})
    assert.equal((await call('/race/submit',{v:1,route,id:uuid(),name:'Kite',token,splits,input:'touch'})).status,400,String(splits))
  }
  // A key no course has is answered as an unknown one.
  assert.equal((await call('/race/board?route=c-zzzzzzzz')).data.error,'version')
  assert.equal((await call('/race/start',{v:1,route:'c-zzzzzzzz'})).data.error,'version')
})

test('a published course stays: no one can delete it, and one taken off by hand shuts its board',async()=>{
  const {publish,list,run,call,sql,skip}=site()
  const a=uuid(),text=code(4)
  const {data:{course}}=await publish(a,'Short Hop',text)
  const route=routeOf(course.id)
  assert.equal((await run(uuid(),'Wren',route,4,6000)).status,200)
  // Not even the browser that published it.
  assert.equal((await call('/courses/delete',{v:1,id:a,course:course.id})).status,404)
  assert.deepEqual((await list()).data.courses.map(c=>c.id),[course.id])
  // `deleted`, set in the database: off the list, and its board and runs
  // answer as for no course. The same course may go up again, afresh.
  sql.prepare('UPDATE community_courses SET deleted=1').run()
  skip(60000)
  assert.deepEqual((await list()).data.courses,[])
  assert.equal((await call('/race/board?route='+route)).data.error,'version')
  assert.equal((await call('/race/start',{v:1,route})).data.error,'version')
  const again=await publish(a,'Short Hop',text)
  assert.equal(again.status,200)
  assert.equal(again.data.existing,undefined)
  assert.notEqual(again.data.course.id,course.id)
})

test('the city\'s own count rises once for each browser\'s first finish on show, with one write',async()=>{
  const {run,sql,list}=site()
  const writes=[]
  const prepare=sql.prepare.bind(sql)
  sql.prepare=q=>{if(/^\s*(INSERT|UPDATE|DELETE)/i.test(q)&&!/race_keys/.test(q))writes.push(q.trim().split(/\s+/).slice(0,3).join(' '));return prepare(q)}
  const stat=()=>prepare('SELECT value FROM race_stats WHERE key=?').get(finishedKey(loop.version))?.value
  // An even run through the city's course, each leg its share by its floor.
  const time=loop.fastestRun*3
  const a=uuid(),b=uuid()
  assert.equal((await run(a,'Wren',loop.version,loop.fastest,time)).status,200)
  assert.equal(stat(),1)
  assert.deepEqual(writes,['INSERT INTO race_times','INSERT INTO race_stats','DELETE FROM race_times'])
  writes.length=0
  // The same browser again: no write but its run's.
  assert.equal((await run(a,'Wren',loop.version,loop.fastest,time-100)).status,200)
  assert.deepEqual(writes,['INSERT INTO race_times'])
  assert.equal(stat(),1)
  // Another browser, and one the owner turned away, whose rows are hidden.
  assert.equal((await run(b,'Kite',loop.version,loop.fastest,time)).status,200)
  const c=uuid()
  prepare('INSERT INTO race_bans (entry) VALUES (?)').run(await digest(c))
  assert.equal((await run(c,'Lark',loop.version,loop.fastest,time)).status,200)
  assert.equal(stat(),2)
  // Manhattan's count is its own.
  assert.deepEqual((await list()).data.mains.map(m=>[m.route,m.finished]),[[loop.version,2],[island.version,0]])
})

test('a change of name on the board shows on the courses its player published',async()=>{
  const {publish,list,run,call,skip}=site()
  const a=uuid()
  await publish(a,'Long Hop',code(5),'Rook')
  assert.equal((await run(a,'Rook',loop.version,loop.fastest,loop.fastestRun*3)).status,200)
  skip(20000)
  assert.equal((await call('/race/name',{v:1,id:a,name:'Heron'})).status,200)
  assert.deepEqual((await list()).data.courses.map(c=>c.author),['Heron'])
  // A player with no runs yet names themselves through the same path.
  const b=uuid()
  await publish(b,'Wide Hop',code(5,9),'Finch')
  skip(20000)
  assert.equal((await call('/race/name',{v:1,id:b,name:'Robin'})).status,200)
  assert.deepEqual((await list()).data.courses.map(c=>c.author).sort(),['Heron','Robin'])
})

test('without a database the list and publishing answer 204',async()=>{
  for(const [path,body] of [['/courses/list'],['/courses/publish',{v:1}]]){
    const request=new Request(origin+path,body?{method:'POST',body:JSON.stringify(body),headers:{Origin:origin,
      'Content-Type':'application/json','Content-Length':'6'}}:{})
    assert.equal((await community(request,{},noon)).status,204)
  }
  assert.equal((await community(new Request(origin+'/courses/list',{method:'POST'}),{},noon)).status,404)
  assert.equal((await community(new Request(origin+'/courses/publish'),{},noon)).status,404)
  // A database made before the table lists none and still has the city's row.
  const {db}=database(':memory:',['play','race'])
  const r=await community(new Request(origin+'/courses/list'),{PLAY:db},noon)
  assert.deepEqual(await r.json(),{mains:[{city:'sunset',route:loop.version,title:loop.title,finished:0,best:null},
    {city:'manhattan',route:island.version,title:island.title,finished:0,best:null}],courses:[]})
})

test('an attempt at a published course is recorded as the city\'s are, under its key',async()=>{
  const {publish,sql,env}=site()
  const {data:{course}}=await publish(uuid(),'Short Hop',code(4))
  const record=(route,splits,end)=>({version:1,attempt:uuid(),session:uuid(),player:uuid(),revision:1,course:route,
    physics:loop.physics,input:'touch',assist:0,tier:'high',number:1,veteran:0,end,splits,
    elapsed_cs:end==='finish'?splits.at(-1):splits.at(-1)+300,breaks:0,missed:0})
  const send=async p=>{
    const body=JSON.stringify(p)
    return (await attempts(new Request(origin+'/play/attempt',{method:'POST',body,headers:{Origin:origin,
      'Content-Type':'application/json','Content-Length':String(Buffer.byteLength(body))}}),env.PLAY,noon)).status
  }
  assert.equal(await send(record(routeOf(course.id),[1500,3000,4500,6000],'finish')),204)
  assert.equal(await send(record(routeOf(course.id),[1500,3000],'restart')),204)
  // Splits the course does not allow, and a course no one published.
  assert.equal(await send(record(routeOf(course.id),[1,2,3,4],'finish')),400)
  assert.equal(await send(record(routeOf(course.id),[1500,3000,4500],'finish')),400)
  assert.equal(await send(record('c-zzzzzzzz',[1500,3000,4500,6000],'finish')),400)
  assert.deepEqual(sql.prepare('SELECT course,end_reason,rings FROM race_attempts ORDER BY rings DESC').all().map(r=>({...r})),
    [{course:routeOf(course.id),end_reason:'finish',rings:4},{course:routeOf(course.id),end_reason:'restart',rings:2}])
})
