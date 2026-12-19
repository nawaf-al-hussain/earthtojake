// Community courses: the courses players publish from the course maker, on
// one list for both cities. A course is its link's text (src/game/courses/
// code.js), read here with the game's own decoder and checked against its
// city as the game checks a link (courses/fit.js), so the list holds only
// courses the game would race. Each keeps its own board under its key
// (courses.js, race.js), whose all-time board gives the count of players
// who have finished it. A course's name and its author's go through the
// board's checks (names.js, race.js). Nothing arrives here until a player
// presses Publish, and what is published stays: only we take one off the
// list, with `hidden`. A course goes up with its maker's own run through it, checked
// as any run on a board is, as the first time on its board.
import {json,body,digest,banned,forms,owns,finishedKey,begun,plausible,tokenLife,physicsOf,insert,legacy,date}
  from './race.js'
import {cities} from './courses.js'
import {check} from '../src/game/routes/names.js'
import {decode} from '../src/game/courses/code.js'
import {refuse} from '../src/game/courses/fit.js'
import {floors} from '../src/game/courses/course.js'
import {NAME,DAILY,SHOWN} from '../src/game/courses/net.js'
import {trouble} from './trouble.js'

const uuid=/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/
const day=86400
// One browser waits a few seconds between courses, as between runs.
const pause=8
const shown='id,name,author_name AS author,city,orbs,finishers AS finished,code,created_at AS at'
const shape=row=>({id:row.id,name:row.name,author:row.author,city:row.city,orbs:row.orbs,finished:row.finished,code:row.code,at:row.at})
const fastest=(route,as='best')=>`(SELECT MIN(time_cs) FROM race_names WHERE route=${route} AND board='all') AS ${as}`
// Ids are eight letters and digits: a link carries one (#c=...&p=<id>).
const letters='0123456789abcdefghijklmnopqrstuvwxyz'
const fresh=()=>Array.from(crypto.getRandomValues(new Uint8Array(8)),b=>letters[b%36]).join('')

// The list: each city's own course with how many have finished it, then up
// to SHOWN courses on show from either city, most finished first, then
// newest, read in that order from one index. Each with the best time on its
// all-time board (`best`, null with none), the first entry of race_rank. The
// same for everyone, so a few seconds of shared cache keep a busy day off
// the database. A database without the tables lists none.
async function list(request,db,cache){
  const url=new URL(request.url)
  const key=new Request(url.origin+url.pathname)
  let lists=await cache?.match(key).then(hit=>hit?.json()).catch(()=>null)
  if(!lists?.mains){
    const own=[...cities.values()]
    const [rows,counts,bests]=await Promise.all([
      db.prepare(`SELECT ${shown},${fastest("'c-'||community_courses.id")} FROM community_courses WHERE hidden=0 AND deleted=0
        ORDER BY finishers DESC,created_at DESC,id DESC LIMIT ?`).bind(SHOWN).all().catch(()=>({results:[]})),
      db.prepare(`SELECT key,value FROM race_stats WHERE key IN (${own.map(()=>'?').join(',')})`)
        .bind(...own.map(c=>finishedKey(c.version))).all().catch(()=>({results:[]})),
      db.prepare('SELECT '+own.map((c,i)=>fastest('?','b'+i)).join(',')).bind(...own.map(c=>c.version)).first().catch(()=>null)])
    const count=Object.fromEntries(counts.results.map(r=>[r.key,r.value]))
    lists={mains:[...cities].map(([city,c],i)=>({city,route:c.version,title:c.title,
      finished:Number.isSafeInteger(count[finishedKey(c.version)])?count[finishedKey(c.version)]:0,best:bests?.['b'+i]??null})),
      courses:rows.results.map(r=>({...shape(r),best:r.best??null}))}
    await cache?.put(key,json(200,lists,'public, max-age=10')).catch(()=>{})
  }
  return json(200,lists,'public, max-age=10')
}

// A reserved name is taken only by a player listed for it.
const allowed=(db,player,n)=>!n.reserved||owns(db,player,n.name)

// A course for the list: {v, id, author, name, code, run}. `id` is the
// browser's own, as the board knows it, and `author` its name there. `run`
// is its maker's finished test run, {token, splits, input, physics}, on a
// ticket asked for this course's text as the run began (race.js): no faster
// than the course allows, every orb in order, and sent within the ticket's
// life. The same course published before is answered with the course on
// the list, and whether this browser put it there, and the run goes
// nowhere.
async function publish(p,db,now,limiter){
  if(p?.v!==1||typeof p.id!=='string'||!uuid.test(p.id)||typeof p.code!=='string'||Object.keys(p).length!==6)
    return json(400,{error:'course'})
  const named=check(p.name,NAME),author=check(p.author)
  if(named.error)return json(422,{error:'name',reason:named.error})
  if(author.error)return json(422,{error:'author',reason:author.error})
  const made=decode(p.code),why=refuse(made,made?.city)
  if(why)return json(400,{error:'course',reason:why})
  const run=p.run
  if(!run||typeof run!=='object'||!['keyboard','touch','gamepad'].includes(run.input)||
    Object.keys(run).length!==3+('physics' in run)||!plausible(run.splits,floors(made)))return json(422,{error:'run',reason:'run'})
  const start=await begun(db,run.token,made.code)
  if(!start||now<start.at||now-start.at>tokenLife)return json(422,{error:'run',reason:'token'})
  const player=await digest(p.id)
  if(limiter&&!(await limiter.limit({key:player})).success)return json(429,{error:'busy'})
  // The same course, already up: `mine` says whether this browser put it
  // there.
  const same=()=>db.prepare(`SELECT ${shown},player_id=? AS mine FROM community_courses WHERE code=? AND deleted=0`)
    .bind(player,made.code).first()
  const existing=row=>json(200,{course:shape(row),existing:true,mine:!!row.mine})
  const known=await same()
  if(known)return existing(known)
  const now_=Math.floor(now/1000),today=now_-now_%day
  const [bans,mayName,mayAuthor,mine,shut]=await Promise.all([banned(db,player,...forms(named.name),...forms(author.name)),
    allowed(db,player,named),allowed(db,player,author),
    db.prepare(`SELECT COALESCE(SUM(created_at>=?),0) AS today,MAX(created_at) AS last,
      COALESCE(MAX(hidden),0) AS hidden FROM community_courses WHERE player_id=?`).bind(today,player).first(),
    db.prepare('SELECT 1 AS hidden FROM race_times WHERE player_id=? AND hidden=1 LIMIT 1').bind(player).first()])
  const turned=n=>bans.results.some(b=>forms(n.name).includes(b.entry))
  if(!mayName||turned(named))return json(422,{error:'name',reason:'blocked'})
  if(!mayAuthor||turned(author))return json(422,{error:'author',reason:'blocked'})
  if(mine.today>=DAILY)return json(429,{error:'limit',reason:'day'})
  if(mine.last&&now_-mine.last<pause)return json(429,{error:'busy'})
  // A browser turned away from the boards, or one with a course taken
  // down, publishes as before, and its courses stay off the list, their
  // times with them.
  const hidden=+(bans.results.some(b=>b.entry===player)||!!shut||mine.hidden>0)
  const time=run.splits.at(-1),physics=physicsOf(run)
  for(let tries=0;tries<2;tries++){
    const id=fresh()
    // The course and its first time, both or neither: a course is never
    // listed without its maker's run.
    const row=board=>['c-'+id,board,player,author.name,time,JSON.stringify(run.splits),run.input,start.run,hidden,now_,now_]
    const course=db.prepare(`INSERT INTO community_courses (id,code,city,name,player_id,author_name,orbs,finishers,hidden,created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?)`).bind(id,made.code,made.city,named.name,player,author.name,made.orbs.length,1-hidden,hidden,now_)
    try{
      try{
        await db.batch([course,db.prepare(insert).bind(...row(date(now)),physics,...row('all'),physics)])
      }catch(error){
        // A database whose boards keep no physics yet, as on the board.
        if(!/physics/.test(String(error?.message)))throw error
        await db.batch([course,db.prepare(legacy).bind(...row(date(now)),...row('all'))])
      }
      return json(200,{course:{id,name:named.name,author:author.name,city:made.city,orbs:made.orbs.length,finished:1,
        code:made.code,at:now_},time})
    }catch(error){
      // The same course, published a moment ago from elsewhere.
      const other=await same().catch(()=>null)
      if(other)return existing(other)
      if(!/constraint/i.test(String(error?.message)))throw error
    }
  }
  return json(503,{error:'busy'})
}

// GET  /courses/list     each city's own course and the community courses,
//                        as above
// POST /courses/publish  a course for the list
// Without a database all answer 204: the game keeps courses in links alone.
export async function community(request,env,now=Date.now(),cache=globalThis.caches?.default){
  const db=env.PLAY,{pathname}=new URL(request.url)
  const get=request.method==='GET'
  if(pathname==='/courses/list'?!get:pathname!=='/courses/publish'||request.method!=='POST')return json(404)
  if(!db)return json(204)
  try{
    if(get)return await list(request,db,cache)
    const p=await body(request,2048)
    if(!p)return json(400,{error:'course'})
    return await publish(p,db,now,env.RACE_LIMIT)
  }catch(error){
    trouble('courses',error)
    return json(503,{error:'busy'})
  }
}
