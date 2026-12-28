// The race leaderboard. A board row holds a typed name, a time and a hashed
// random browser ID. No account, no network address and no path through the
// city is stored, and nothing arrives here until a player presses Submit.
import {loop,cities,cityOf,kin,courseOf} from './courses.js'
import {fold} from './history.js'
import {check,plain} from '../src/game/routes/names.js'
import {decode} from '../src/game/courses/code.js'
import {refuse} from '../src/game/courses/fit.js'
import {readReplay,validateReplay} from '../src/game/replay.js'
import {trouble} from './trouble.js'

// Each city's course keeps its own board under its own key, and so does each
// course a player published. An unknown key is answered with its newer key,
// or the summit loop's (courses.js).
const {version}=loop

const uuid=/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/
const day=86400000
export const date=ms=>new Date(ms).toISOString().slice(0,10)
const rows=50, deep=1000
// The physics version a run was set on, as the game reports it, or null.
export const physicsOf=p=>typeof p.physics==='string'&&/^\d{1,3}(\.\d{1,3}){0,3}$/.test(p.physics)?p.physics:null
// A run goes into both boards at once. Each row keeps the splits, input and
// physics of its best time. A database made before rows recorded their
// physics keeps working, without it, until its column is added: see
// "Race leaderboard" in README.md.
const store=withPhysics=>{
  const fields=['route','board','player_id','name','time_cs','splits','input_type','run','hidden','set_at','changed_at',
    ...withPhysics?['physics']:[]]
  const marks='('+fields.map(()=>'?').join(',')+')'
  const best=field=>`${field}=CASE WHEN excluded.time_cs<race_times.time_cs THEN excluded.${field} ELSE race_times.${field} END`
  return `INSERT INTO race_times (${fields.join(',')}) VALUES ${marks},${marks}
    ON CONFLICT(route,board,player_id) DO UPDATE SET
      name=excluded.name,run=excluded.run,changed_at=excluded.changed_at,hidden=MAX(race_times.hidden,excluded.hidden),
      ${['splits','input_type','set_at',...withPhysics?['physics']:[]].map(best).join(',\n      ')},
      time_cs=MIN(race_times.time_cs,excluded.time_cs)`
}
export const insert=store(true),legacy=store(false)
// A ticket is good for two hours, a run may take up to an hour, and a
// browser may post every few seconds.
export const tokenLife=7200000
const slowest=360000, pause=8
const keep=35
const encoder=new TextEncoder()
const hex=bytes=>Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('')

export function json(status,body,cache='no-store'){
  return new Response(body===undefined?null:JSON.stringify(body),{status,headers:{
    ...(body===undefined?{}:{'Content-Type':'application/json'}),
    'Cache-Control':cache,'X-Content-Type-Options':'nosniff'}})
}

// The salt keeps the game's first name: stored IDs and bans depend on it.
export async function digest(id){
  return hex(await crypto.subtle.digest('SHA-256',encoder.encode('2.5D/race/v1/'+id)))
}

// A ticket names one run, so a run goes on the board once. The game asks
// for one when the player presses Submit, and for a course not yet published
// as its maker's test run begins, bound to the course's own text: that run
// goes on the course's board as it is published (community.js). Tickets
// are signed, not stored, so asking writes nothing.
// The key lives in the database and is made the first time it is needed.
const keys=new WeakMap
async function signer(db){
  let key=keys.get(db)
  if(!key){
    const find=()=>db.prepare('SELECT value FROM race_keys WHERE name=?').bind('start').first()
    let stored=await find()
    if(!stored){
      const fresh=hex(crypto.getRandomValues(new Uint8Array(32)))
      await db.prepare('INSERT OR IGNORE INTO race_keys (name,value) VALUES (?,?)').bind('start',fresh).run()
      stored=await find()
    }
    key=await crypto.subtle.importKey('raw',encoder.encode(stored.value),{name:'HMAC',hash:'SHA-256'},false,['sign'])
    keys.set(db,key)
  }
  return async text=>hex(await crypto.subtle.sign('HMAC',key,encoder.encode(text))).slice(0,32)
}

export async function issue(db,now,route=version){
  const sign=await signer(db)
  const nonce=hex(crypto.getRandomValues(new Uint8Array(8)))
  const body=now.toString(36)+'.'+nonce
  return body+'.'+await sign(route+'|'+body)
}

// Returns when the ticket was issued and the run it names, or nothing.
export async function begun(db,token,route=version){
  if(typeof token!=='string'||token.length>80)return
  const [time,nonce,mark]=token.split('.')
  if(!/^[\da-z]{8,9}$/.test(time||'')||!/^[\da-f]{16}$/.test(nonce||'')||!/^[\da-f]{32}$/.test(mark||''))return
  const sign=await signer(db)
  const expected=await sign(route+'|'+time+'.'+nonce)
  // Compare every character whatever the first difference.
  let wrong=0
  for(let i=0;i<32;i++)wrong|=expected.charCodeAt(i)^mark.charCodeAt(i)
  if(!wrong)return {at:parseInt(time,36),run:nonce}
}

// The shape of an honest run: every ring in order, none sooner than the
// course allows from the one before, a whole run no faster than the course
// allows, and under an hour. The run's own clock is all there is to go on:
// the game keeps it, and a slow device's clock falls behind the wall clock,
// so a long wait on the summit, a slow phone or a run sent long after it
// ended all pass. Only a run no one could fly is turned away.
export function plausible(splits,{rings,fastest,fastestRun}=loop){
  if(!Array.isArray(splits)||splits.length!==rings.length)return false
  let last=0
  for(let i=0;i<splits.length;i++){
    const t=splits[i]
    if(!Number.isSafeInteger(t)||t-last<Math.max(1,fastest[i]))return false
    last=t
  }
  return last>=fastestRun&&last<=slowest
}

// The board shows each name once. Names that differ only in case, spaces,
// `_` or `-` are one name, read as plain() reads them: every stored name has
// been through check(), which folds accents and leaves only ASCII letters,
// digits, space, `_` and `-`, so SQLite's lower() and three replace() calls
// give the same key as plain(). A name's row is its best visible time, the
// earliest set first on a tie, under that row's spelling. The database keeps
// that row for each name on each board, and how many names each board holds,
// as race_times changes (race_names and race_boards in race.sql), so a list
// reads the rows it shows and its count, however long the board.
const board=(db,route,name,limit=rows)=>db.prepare(`SELECT name,time_cs AS time,set_at AS at,
  (SELECT names FROM race_boards WHERE route=?1 AND board=?2) AS total
  FROM race_names WHERE route=?1 AND board=?2 ORDER BY time_cs,set_at,who LIMIT ?3`).bind(route,name,limit).all()
// The names with a faster time. Count only as far as the board is worth
// counting on a busy day.
const ahead=(db,route,name,time)=>db.prepare(`SELECT COUNT(*) AS n FROM (SELECT 1 FROM race_names
  WHERE route=? AND board=? AND time_cs<? LIMIT ?)`).bind(route,name,time,deep).first()
// Where a player's name stands after a run: the name's row is the best of
// this browser's own row, shown or hidden, and the name's visible row, and
// its rank counts the names listed above it, so it is the row's place in
// the list.
const stands=(db,route,name,player,key)=>db.prepare(`WITH best AS (SELECT t,s FROM
  (SELECT time_cs AS t,set_at AS s FROM race_times WHERE route=?1 AND board=?2 AND player_id=?3
   UNION ALL SELECT time_cs,set_at FROM race_names WHERE route=?1 AND board=?2 AND who=?4) ORDER BY t,s LIMIT 1)
  SELECT t AS time,(SELECT COUNT(*) FROM (SELECT 1 FROM race_names WHERE route=?1 AND board=?2
    AND (time_cs,set_at,who)<(t,s,?4) LIMIT ?5)) AS n
  FROM best`).bind(route,name,player,key,deep).first()
const place=n=>n>=deep?null:n+1
// Two counts, each browser once whatever its sessions, by the hashed ID it
// keeps across them: how many browsers have played at all, the number at the
// top of the leaderboard, and how many have started a race (a session counts
// its race starts, whichever course they were on). Each is one count for the
// whole game, sent with every city's board. Play records are kept for good,
// so the counts are kept up as they come, from only what changed (fold in
// history.js), on a schedule (recount, below), and a board read looks up the
// stored numbers in one query. Nothing stored yet, or a database made before
// the table, shows the board without them.
const whole=n=>Number.isSafeInteger(n)?n:null
const counts=db=>db.prepare(`SELECT (SELECT value FROM race_stats WHERE key='racers') AS racers,
  (SELECT value FROM race_stats WHERE key='players') AS players`).first()
  .then(row=>({racers:whole(row?.racers),players:whole(row?.players)}),()=>({racers:null,players:null}))
// The play records and their totals may be kept in a database of their own
// (`stats`, the Worker's STATS): the totals are kept up there, and the two
// counts copied here, where the boards are read.
export async function recount(db,now=Date.now(),stats=db){
  if(!db)return null
  // A database made before history.sql stops here and keeps the numbers it
  // has; one where it has not finished changes nothing.
  if(stats&&await fold(stats,now)){
    const at=Math.floor(now/1000)
    // Never below the numbers stored before.
    if(stats===db){
      await db.prepare(`INSERT INTO race_stats (key,value,at)
        SELECT t.key,MAX(t.value,COALESCE(r.value,0)),?1 FROM play_totals t LEFT JOIN race_stats r ON r.key=t.key
        WHERE t.key IN ('players','racers')
        ON CONFLICT(key) DO UPDATE SET value=excluded.value,at=excluded.at`).bind(at).run()
    }else{
      const {results}=await stats.prepare("SELECT key,value FROM play_totals WHERE key IN ('players','racers')").all()
      const store=db.prepare(`INSERT INTO race_stats (key,value,at) VALUES (?1,?2,?3)
        ON CONFLICT(key) DO UPDATE SET value=MAX(race_stats.value,excluded.value),at=excluded.at`)
      const rows=results.filter(r=>Number.isSafeInteger(r.value))
      if(rows.length)await db.batch(rows.map(r=>store.bind(r.key,r.value,at)))
    }
  }
  return counts(db)
}

async function read(request,db,now,cache){
  const url=new URL(request.url)
  // A city's board is asked for by its course's key, or by the city's name
  // (the other city's tab, from a page that has only its own course).
  const named=url.searchParams.has('city')?cities.get(url.searchParams.get('city')):null
  const route=named?named.version:url.searchParams.get('route')
  // On the edge (with a cache), a published course found is kept a little while.
  const edge=cache?now:undefined
  if(!named&&!await courseOf(db,route,edge))return json(400,{error:'version',route:kin(route)})
  const mine=(url.searchParams.get('mine')||'').split(',').map(Number)
  const asked=url.searchParams.has('mine')
  if(asked&&(mine.length!==2||!mine.every(n=>Number.isSafeInteger(n)&&n>=0&&n<=slowest)))return json(400)
  // The lists are the same for everyone. A few seconds of shared cache
  // keeps a busy day off the database however many people are looking.
  const today=date(now)
  const key=new Request(url.origin+url.pathname+'?route='+route+'&day='+today)
  let lists=await cache?.match(key).then(hit=>hit?.json()).catch(()=>null)
  if(!lists?.day||!lists?.all||!lists?.totals){
    const [daily,all,stored]=await Promise.all([board(db,route,today),board(db,route,'all'),counts(db)])
    const list=r=>r.results.map(({name,time,at})=>({name,time,date:date(at*1000)}))
    lists={day:list(daily),all:list(all),totals:{day:daily.results[0]?.total??0,all:all.results[0]?.total??0},...stored}
    await cache?.put(key,json(200,lists,'public, max-age=10')).catch(()=>{})
  }
  // Where a player's own times stand. Inside the list it can be read off
  // the list; only a time beyond it is counted on the database.
  const standing=async(list,name,time)=>{
    if(!time)return null
    if(list.length<rows||time<=list.at(-1).time)return list.filter(r=>r.time<time).length+1
    return place((await ahead(db,route,name,time)).n)
  }
  const [dayRank,allRank]=asked?await Promise.all([standing(lists.day,today,mine[0]),standing(lists.all,'all',mine[1])]):[null,null]
  return json(200,{route,...named?{city:cityOf(named),title:named.title}:{},day:today,deep,
    ...Number.isSafeInteger(lists.racers)?{racers:lists.racers}:{},
    ...Number.isSafeInteger(lists.players)?{players:lists.players}:{},
    boards:{day:{rows:lists.day,rank:dayRank,total:lists.totals.day},all:{rows:lists.all,rank:allRank,total:lists.totals.all}}},
    asked?'no-store':'public, max-age=10')
}

export async function body(request,limit=1024){
  const size=Number(request.headers.get('Content-Length'))
  if(request.headers.get('Origin')!==new URL(request.url).origin||
    request.headers.get('Content-Type')?.split(';')[0]!=='application/json'||
    !Number.isSafeInteger(size)||size<2||size>limit)return null
  const text=await request.text().catch(()=>'')
  if(text.length>limit)return null
  try{return JSON.parse(text)}catch{return null}
}

export const banned=(db,...entries)=>db.prepare(`SELECT entry FROM race_bans WHERE entry IN (${entries.map(()=>'?').join(',')})`)
  .bind(...entries).all()
// A reserved name is taken only by a player listed for it, compared as
// plain() reads names. Without the table there is no one listed.
export async function owns(db,player,name){
  try{
    const {results}=await db.prepare('SELECT name FROM race_owners WHERE player_id=?').bind(player).all()
    return results.some(r=>plain(r.name)===plain(name))
  }catch{return false}
}
// The stored form of a name, and the form with digits read as letters.
export const forms=name=>[plain(name),...['i','l'].map(one=>plain(name).replace(/\d/g,d=>d==='1'?one:'o_zeasgtbg'[d]))]

// The name a player may show the others in the city while they play
// (worker/crowd.js): the one the board would show for them now, or null.
// `id` is the browser's key, as a run carries it. Every check a name gets
// before the board stores it, and the two that keep a row off the board: a
// banned browser shows no name, and neither does one whose times were
// hidden. Small reads by key, and the owners only for a reserved name.
export async function shown(db,raw,id){
  const named=check(raw)
  if(named.error||typeof id!=='string'||!uuid.test(id))return null
  const player=await digest(id)
  const [bans,hidden,allowed]=await Promise.all([banned(db,player,...forms(named.name)),
    db.prepare('SELECT 1 FROM race_times WHERE player_id=? AND hidden=1 LIMIT 1').bind(player).first(),
    !named.reserved||owns(db,player,named.name)])
  return allowed&&!hidden&&!bans.results.length?named.name:null
}

// How many browsers have finished a course, kept as each one's first run on
// its all-time board goes on: a published course's on its row in the list,
// a city's in race_stats (worker/community.sql counts the finishes made
// before). One write, and only on a browser's first finish.
export const finishedKey=route=>'finished:'+route
function counted(db,course,seconds){
  const write=course.made?db.prepare('UPDATE community_courses SET finishers=finishers+1 WHERE id=?').bind(course.made):
    db.prepare(`INSERT INTO race_stats (key,value,at) VALUES (?,1,?)
      ON CONFLICT(key) DO UPDATE SET value=value+1,at=excluded.at`).bind(finishedKey(course.version),seconds)
  return write.run().catch(()=>{})
}

// Puts a run on the day's board and the all-time board, each row keeping
// its best time, and returns whether it is the browser's first finish on the
// course: whether its rows read before the run (`old`, by board) held no
// all-time row. Knowing costs no read of its own; the checks for a run sent
// twice and for a burst rest on the same read.
export async function save(db,[day,all],physics,old){
  try{
    await db.prepare(insert).bind(...day,physics,...all,physics).run()
  }catch(error){
    if(!/physics/.test(String(error?.message)))throw error
    await db.prepare(legacy).bind(...day,...all).run()
  }
  return !old.all
}

// The ghost a run rode in with, when the run stands as a strict all-time
// improvement of this browser's own: the replay read back from its base64
// (the format's own bounds held on the way in) and validated against the
// course and the run it arrived with — its own time and splits, its
// length, its start, no step faster than anyone flies. Anything else is
// not a ghost: it is dropped, and the run itself still stands. One row
// per browser per course, only ever rewritten by a faster time.
export async function storeReplay(db,route,player,name,time,at,text,course,splits){
  const made=await readReplay(text)
  if(!made||!validateReplay(made,course,time,splits))return
  await db.prepare(`INSERT INTO race_replays (route,player_id,who,name,time_cs,set_at,data)
    VALUES (?,?,?,?,?,?,?)
    ON CONFLICT(route,player_id) DO UPDATE SET
      who=excluded.who,name=excluded.name,time_cs=excluded.time_cs,
      set_at=excluded.set_at,data=excluded.data
    WHERE excluded.time_cs<race_replays.time_cs`)
    .bind(route,player,plain(name),name,time,at,text).run()
}

// A ghost to race, asked by name (a board row's): the replay that stands
// for that name's best visible time, and only while it still does — the
// row of a browser whose times were hidden shows no ghost, and a ghost
// overtaken by a run that flew without one goes quiet until a faster run
// rides one in again.
async function serveReplay(db,route,who,cache){
  const key=plain(String(who).slice(0,24))
  const cached=new Request('https://replay/route='+route+'&who='+key)
  const hit=await cache?.match(cached).then(r=>r?.json()).catch(()=>null)
  if(hit)return json(200,hit,'public, max-age=300')
  const row=await db.prepare(`SELECT name,time_cs AS time,data FROM race_replays
     WHERE route=?1 AND who=?2
       AND EXISTS (SELECT 1 FROM race_times t WHERE t.route=race_replays.route
         AND t.board='all' AND t.player_id=race_replays.player_id
         AND t.time_cs=race_replays.time_cs AND t.hidden=0)
     ORDER BY time_cs LIMIT 1`).bind(route,key).first().catch(()=>null)
  if(!row?.data)return json(404)
  const body={route,who:row.name,time:row.time,replay:row.data}
  await cache?.put(cached,json(200,body,'public, max-age=300')).catch(()=>{})
  return json(200,body,'public, max-age=300')
}

async function submit(p,db,now,limiter){
  const route=p?.route,course=await courseOf(db,route)
  if(!course)return json(400,{error:'version',route:kin(route)})
  // A page loaded before runs recorded their physics sends none, and one
  // that keeps no replay sends no replay: a replay key that is not text
  // is the wrong shape, not a ghost.
  if(p?.v!==1||typeof p.id!=='string'||!uuid.test(p.id)||
    !['keyboard','touch','gamepad'].includes(p.input)||
    Object.keys(p).length!==7+('physics' in p)+('replay' in p)||
    ('replay' in p&&typeof p.replay!=='string'))return json(400,{error:'run'})
  const named=check(p.name)
  if(named.error)return json(422,{error:'name',reason:named.error})
  if(!plausible(p.splits,course))return json(400,{error:'run'})
  // A ticket from another deployment, a restarted test server or two hours
  // ago: the game asks for a new one and sends the run again.
  const start=await begun(db,p.token,route)
  if(!start||now<start.at||now-start.at>tokenLife)return json(400,{error:'token'})
  const player=await digest(p.id)
  if(limiter&&!(await limiter.limit({key:player})).success)return json(429,{error:'busy'})
  const today=date(now),time=p.splits.at(-1),seconds=Math.floor(now/1000)
  const [bans,mine,allowed]=await Promise.all([banned(db,player,...forms(named.name)),
    db.prepare(`SELECT board,time_cs,run,hidden,changed_at FROM race_times WHERE route=? AND player_id=? AND board IN (?,'all')`)
      .bind(route,player,today).all(),
    !named.reserved||owns(db,player,named.name)])
  const shut=bans.results.some(b=>b.entry===player)
  if(!allowed||bans.results.some(b=>b.entry!==player))return json(422,{error:'name',reason:'blocked'})
  const old=Object.fromEntries(mine.results.map(r=>[r.board,r]))
  // A run goes on the board once, and one browser cannot post in a burst.
  if(mine.results.some(r=>r.run===start.run))return json(409,{error:'sent'})
  if(mine.results.some(r=>seconds-r.changed_at<pause))return json(429,{error:'busy'})
  const hidden=+(shut||mine.results.some(r=>r.hidden))
  const row=name=>[route,name,player,named.name,time,JSON.stringify(p.splits),p.input,start.run,hidden,seconds,seconds]
  const first=await save(db,[row(today),row('all')],physicsOf(p),old)
  // A browser's first finish of the course, on show.
  if(first&&!hidden)await counted(db,course,seconds)
  // The ghost, when the run stands as a strict all-time improvement and
  // flies one that reads: off the run's own success, never in its way.
  if(typeof p.replay==='string'&&!hidden&&(!old.all||time<old.all.time_cs))
    await storeReplay(db,route,player,named.name,time,seconds,p.replay,course,p.splits).catch(()=>{})
  // Clear a few old daily boards, of any course, on a browser's first time
  // of the day: the oldest rows, found through race_days.
  if(!old[today])await db.prepare(`DELETE FROM race_times WHERE rowid IN
    (SELECT rowid FROM race_times WHERE board<? LIMIT 200)`).bind(date(now-keep*day)).run().catch(()=>{})
  // The best and the rank are the name's, as the board shows it: under a
  // name another browser holds with a better time, that time and its place.
  const key=plain(named.name)
  const [daily,ever]=await Promise.all([stands(db,route,today,player,key),stands(db,route,'all',player,key)])
  const best={day:daily?.time??Math.min(time,old[today]?.time_cs??Infinity),all:ever?.time??Math.min(time,old.all?.time_cs??Infinity)}
  return json(200,{name:named.name,day:today,best,rank:{day:place(daily?.n??0),all:place(ever?.n??0)}})
}

async function rename(p,db,now,limiter){
  if(p?.v!==1||typeof p.id!=='string'||!uuid.test(p.id)||Object.keys(p).length!==3)return json(400,{error:'name'})
  const named=check(p.name)
  if(named.error)return json(422,{error:'name',reason:named.error})
  const player=await digest(p.id)
  if(limiter&&!(await limiter.limit({key:player})).success)return json(429,{error:'busy'})
  const [bans,allowed]=await Promise.all([banned(db,...forms(named.name)),!named.reserved||owns(db,player,named.name)])
  if(!allowed||bans.results.length)return json(422,{error:'name',reason:'blocked'})
  const seconds=Math.floor(now/1000)
  // The rows renamed are counted as the statement returns them: the
  // database's own count of changes also counts what race_names changed.
  const {results:renamed}=await db.prepare('UPDATE race_times SET name=?,changed_at=? WHERE player_id=? AND changed_at<=? RETURNING 1')
    .bind(named.name,seconds,player,seconds-pause).all()
  // Nothing changed: either no times yet, or the last change was moments ago.
  if(!renamed.length&&await db.prepare('SELECT 1 FROM race_times WHERE player_id=? LIMIT 1').bind(player).first())
    return json(429,{error:'busy'})
  // The courses the player has published show the new name as their author's.
  await db.prepare('UPDATE community_courses SET author_name=? WHERE player_id=?').bind(named.name,player).run().catch(()=>{})
  // Their ghost follows the name, as their rows do.
  await db.prepare('UPDATE race_replays SET who=?,name=? WHERE player_id=?').bind(plain(named.name),named.name,player).run().catch(()=>{})
  return json(200,{name:named.name,rows:renamed.length})
}

// GET  /race/board   the day's and the all-time top times, how many names each holds
//                    for one course (?route=<course key>, a city's or a published
//                    course's, or ?city=<name> for a city's,
//                    answered with the city's name and its course's title too),
//                    and how many browsers have started a race and how many have
//                    played, in any city
// GET  /race/replay  a name's ghost to race (?route=<course key>&who=<name>),
//                    or this browser's own with a POST of {v, id, route}
// POST /race/start   a signed ticket for one run, asked for on Submit, or as
//                    a course not yet published is tried ({v, code})
// POST /race/submit  a finished run and the name to show beside it
// POST /race/name    a new name for this browser's times
// Without a database every route answers 204 and the game keeps local bests.
export async function race(request,env,now=Date.now(),cache=globalThis.caches?.default){
  const db=env.PLAY,{pathname}=new URL(request.url)
  const get=request.method==='GET'
  if(pathname==='/race/board'?!get:pathname==='/race/replay'?false:request.method!=='POST')return json(404)
  if(!db)return json(204)
  try{
    if(pathname==='/race/board')return await read(request,db,now,cache)
    if(pathname==='/race/replay'&&get)return await serveReplay(db,new URL(request.url).searchParams.get('route'),
      new URL(request.url).searchParams.get('who'),cache)
    const p=await body(request,pathname==='/race/submit'?73728:1024)
    if(!p)return json(400,{error:'run'})
    if(pathname==='/race/start'&&'code' in p){
      const made=typeof p.code==='string'&&decode(p.code)
      if(!made||refuse(made,made.city))return json(400,{error:'course'})
      if(p.v!==1||Object.keys(p).length!==2)return json(400,{error:'run'})
      return json(200,{token:await issue(db,now,made.code)})
    }
    if(pathname==='/race/start'){
      if(!await courseOf(db,p.route,cache?now:undefined))return json(400,{error:'version',route:kin(p.route)})
      if(p.v!==1||Object.keys(p).length!==2)return json(400,{error:'run'})
      return json(200,{token:await issue(db,now,p.route)})
    }
    if(pathname==='/race/submit')return await submit(p,db,now,env.RACE_LIMIT)
    if(pathname==='/race/name')return await rename(p,db,now,env.RACE_LIMIT)
    if(pathname==='/race/replay'){
      if(p?.v!==1||typeof p.id!=='string'||!uuid.test(p.id)||typeof p.route!=='string'||
        p.route.length>80||Object.keys(p).length!==3)return json(400,{error:'run'})
      const player=await digest(p.id)
      const row=await db.prepare('SELECT name,time_cs AS time,data FROM race_replays WHERE route=? AND player_id=?')
        .bind(p.route,player).first().catch(()=>null)
      return row?.data?json(200,{route:p.route,who:row.name,time:row.time,replay:row.data}):json(404)
    }
    return json(404)
  }catch(error){
    trouble('race',error)
    return json(503,{error:'busy'})
  }
}
