import {readFileSync} from 'node:fs'
import test from 'node:test'
import assert from 'node:assert/strict'
import {live,span,fresh} from '../worker/live.js'
import worker from '../worker/index.js'
import {floor,every,hold,worth,spoken,ask,poll} from '../src/game/live.js'
import {database} from './d1.mjs'

const now=Date.UTC(2026,11,14,12)
const seconds=Math.floor(now/1000)
const cols='session_id,player_id,day,started_at,updated_at,input_type,revision,live,active_ms,frames,swings,dives,jumps,climbs,resets,challenges,finishes,metres,peak_cms,swing_ms,run_ms,air_ms,climb_ms,swim_ms'
// A play session as /play leaves it: `ago` seconds since its last report.
function played(sql,session,player,ago,on=1){
  sql.prepare(`INSERT INTO play_sessions (${cols}) VALUES (?,?,'2026-12-14',?,?,'touch',2,?,60000,0,0,0,0,0,0,0,0,0,0,60000,0,0,0,0)`)
    .run(session,player,seconds-ago-60,seconds-ago,on)
}
// A shared cache like the edge's, in memory: the stored responses by URL.
function edge(){
  const kept=new Map
  return {kept,
    async match(request){return kept.get(request.url)?.clone()},
    async put(request,response){kept.set(request.url,response.clone())}}
}
// The binding, counting the statements that reach it.
function counted(db){
  const seen={n:0}
  return {seen,db:{prepare(q){seen.n++;return db.prepare(q)}}}
}
const get=(path='/play/live')=>new Request('https://swing.example'+path)

test('live: counts browsers in play in the last 75 seconds, once each',async()=>{
  const {db,sql}=database()
  played(sql,'a1','alice',5)
  played(sql,'a2','alice',30)           // the same browser in a second tab
  played(sql,'b1','bob',span-1)
  played(sql,'c1','carol',span)         // just outside the window
  played(sql,'d1','dan',10,0)           // stopped playing: not live
  played(sql,'e1','erin',3600)          // an hour ago
  const response=await live(get(),db,now,null)
  assert.equal(response.status,200)
  assert.equal(response.headers.get('Content-Type'),'application/json')
  assert.deepEqual(await response.json(),{live:2,at:seconds})
})

test('live: one count every ten seconds for the whole game, one row read per location, and never older than ten seconds',async()=>{
  const {db:base,sql}=database()
  for(let i=0;i<150;i++)played(sql,'s'+i,'p'+i,i%60)
  const {db,seen}=counted(base),cache=edge()
  const counts=()=>sql.prepare("SELECT COUNT(*) AS n FROM race_stats WHERE key='live'").get().n
  const first=await live(get(),db,now,cache)
  assert.deepEqual(await first.json(),{live:150,at:seconds})
  assert.equal(first.headers.get('Cache-Control'),'public, max-age='+fresh)
  // The stored answer, then the count that stores a new one.
  assert.equal(seen.n,2)
  assert.equal(counts(),1)
  // More players arrive; within ten seconds everyone here gets the shared
  // answer, and a browser may keep it only for what is left of the ten.
  for(let i=150;i<160;i++)played(sql,'s'+i,'p'+i,0)
  for(const later of [1,4,9]){
    const r=await live(get('/play/live?x='+later),db,now+later*1000,cache)
    assert.deepEqual(await r.json(),{live:150,at:seconds})
    assert.equal(r.headers.get('Cache-Control'),'public, max-age='+(fresh-later))
  }
  assert.equal(seen.n,2,'The database is not asked again here in ten seconds')
  // Another location within the ten seconds: one row read, no count, the
  // same answer, for what is left of the ten.
  const there=await live(get(),db,now+3000,edge())
  assert.deepEqual(await there.json(),{live:150,at:seconds})
  assert.equal(there.headers.get('Cache-Control'),'public, max-age='+(fresh-3))
  assert.equal(seen.n,3)
  const fresher=await live(get(),db,now+fresh*1000,cache)
  assert.deepEqual(await fresher.json(),{live:160,at:seconds+fresh})
  assert.equal(seen.n,5)
  // A stored answer from the future, as after a clock step, is not trusted.
  const back=await live(get(),db,now,edge())
  assert.deepEqual(await back.json(),{live:160,at:seconds})
  assert.equal(counts(),1)
  // Without race_stats, each location counts for itself, as before.
  sql.exec('DROP TABLE race_stats')
  assert.deepEqual(await (await live(get(),db,now,edge())).json(),{live:160,at:seconds})
})

test('live: reads only the last moments through the play_recent index, and works without it',async()=>{
  const {db,sql}=database()
  const query='SELECT COUNT(DISTINCT player_id) AS n FROM play_sessions WHERE live=1 AND updated_at>?'
  const plan=()=>sql.prepare('EXPLAIN QUERY PLAN '+query).all(seconds-span).map(r=>r.detail).join(' | ')
  for(let i=0;i<500;i++)played(sql,'old'+i,'q'+i,3600+i*60,i%2)
  for(let i=0;i<120;i++)played(sql,'s'+i,'p'+i,i%70)
  assert.match(plan(),/SEARCH play_sessions USING INDEX play_recent \(updated_at>\?\)/)
  sql.exec('ANALYZE')
  assert.match(plan(),/USING INDEX play_recent/)
  assert.deepEqual(await (await live(get(),db,now,null)).json(),{live:120,at:seconds})
  // A database made before the index: the same answer, from every row.
  sql.exec('DROP INDEX play_recent')
  assert.match(plan(),/SCAN play_sessions/)
  assert.deepEqual(await (await live(get(),db,now,null)).json(),{live:120,at:seconds})
})

test('live: no database, another method or a failing database',async()=>{
  const none=await live(get(),undefined,now,null)
  assert.equal(none.status,204)
  assert.equal(none.headers.get('Cache-Control'),'no-store')
  const {db}=database()
  assert.equal((await live(new Request('https://swing.example/play/live',{method:'POST',body:'{}'}),db,now,null)).status,404)
  const broken={prepare(){return {bind(){return {async first(){throw new Error('D1_ERROR')}}}}}}
  const cache=edge()
  const down=await live(get(),broken,now,cache)
  assert.equal(down.status,503)
  assert.equal(down.headers.get('Cache-Control'),'no-store')
  assert.equal(cache.kept.size,0,'A failure is not shared')
  // A cache that fails is only a slower count.
  const flaky={async match(){throw new Error('cache')},async put(){throw new Error('cache')}}
  assert.equal((await live(get(),db,now,flaky)).status,200)
})

test('live: the Worker answers /play/live wherever it is asked, home or not',async()=>{
  const {db,sql}=database()
  // The Worker reads the real clock, so this one's report is a second before it.
  played(sql,'a1','alice',seconds-Math.floor(Date.now()/1000)+1)
  const response=await worker.fetch(new Request('https://old.example/play/live'),{PLAY:db,HOME:'https://swing.example'})
  assert.equal(response.status,200)
  assert.equal((await response.json()).live,1)
  assert.equal((await worker.fetch(new Request('https://swing.example/play/live'),{})).status,204)
})

test('pill: the number from 100 players, else the word Multiplayer, read aloud as a way to the panel',()=>{
  assert.equal(floor,100)
  for(const n of [null,undefined,0,99,NaN,99.5,'150',-1])assert.equal(worth(n),false,String(n))
  for(const n of [100,187,12345])assert.equal(worth(n),true)
  assert.equal(spoken(187),'187 playing now, open multiplayer')
  assert.equal(spoken(1234),'1,234 playing now, open multiplayer')
  for(const n of [null,0,99])assert.equal(spoken(n),'Open multiplayer',String(n))
})

test('pill: Multiplayer, always there while the HUD is up, the count beside the word from 100 players',()=>{
  const source=readFileSync(new URL('../src/game/live.js',import.meta.url),'utf8')
  const pill=source.slice(source.indexOf('export function livePill'),source.indexOf('// The course, the second button'))
  // Shown from the first answer, whatever it is.
  assert.match(pill,/const show = on && answered/)
  assert.match(pill,/root\.classList\.toggle\('counted',worth\(n\)\)/)
  assert.match(pill,/\$\{people\}<span class="name">Multiplayer<\/span>/)
  assert.match(source,/\.ink-live \.count \{display:none;/)
  assert.match(source,/\.ink-live\.counted \.count \{display:flex\}/)
  // On a phone the people stand for the word, and the button keeps its
  // full name for a screen reader.
  assert.match(source,/@media \(max-width:599px\) \{\n  \.ink-live \.name \{display:none\}\n\}/)
  assert.match(pill,/root\.setAttribute\('aria-label',spoken\(n\)\)/)
  assert.match(pill,/root\.setAttribute\('aria-haspopup','dialog'\)/)
  // No word that folds away.
  assert.doesNotMatch(source,/classList.add\('folded'\)|Playing</)
})

// Multiplayer and the course are pieces of one top-right row: they flow in
// it, docked before Pause, and never set a place of their own. There is no
// Discord in it: the stub's links have it.
test('pill: Multiplayer and the course flow in the top-right row, before Pause',()=>{
  const source=readFileSync(new URL('../src/game/live.js',import.meta.url),'utf8')
  const main=readFileSync(new URL('../src/main.js',import.meta.url),'utf8')
  const overlay=readFileSync(new URL('../src/game/input/overlay.js',import.meta.url),'utf8')
  assert.doesNotMatch(source,/position:fixed|--pills|ResizeObserver/)
  assert.match(main,/ui\.menu\.dock\(playing\.node\)/)
  assert.match(main,/ui\.menu\.dock\(course\.node\)/)
  assert(main.indexOf('ui.menu.dock(playing.node)')<main.indexOf('ui.menu.dock(course.node)'),'Multiplayer comes before the course')
  assert.match(overlay,/corner\.insertBefore\(node, corner\.querySelector\('\.pause'\)\)/)
  assert.doesNotMatch(overlay,/discord/i)
  // Each opens its page of the menu straight from play.
  assert.match(main,/livePill\(\{open:\(\)=>page\('crowd'\)\}\)/)
  assert.match(main,/courseButton\(\{open:\(\)=>page\('map'\)\}\)/)
  assert.match(main,/ui\.menu\.openPanel\('play',at\)/)
})

test('pill: the count, or nothing when it cannot be had',async()=>{
  const answer=(status,body)=>async(path,init)=>{
    assert.equal(path,'/play/live')
    assert.equal(init.credentials,'same-origin')
    return new Response(body===undefined?null:typeof body==='string'?body:JSON.stringify(body),{status})
  }
  assert.equal(await ask(answer(200,{live:187,at:1})),187)
  assert.equal(await ask(answer(204)),null)
  assert.equal(await ask(answer(503,{error:'busy'})),null)
  assert.equal(await ask(answer(404)),null)
  assert.equal(await ask(answer(200,'<html>')),null)
  assert.equal(await ask(answer(200,{live:'many'})),null)
  assert.equal(await ask(async()=>{throw new TypeError('Failed to fetch')}),null)
})

// A page whose visibility the test sets, and timers the test runs.
function clock(){
  const page=new EventTarget()
  page.hidden=false
  const timers=new Map
  let id=0
  return {page,timers,
    wait:(f,ms)=>{timers.set(++id,{f,ms});return id},
    stop:k=>{timers.delete(k)},
    async run(){
      const [[k,{f,ms}]]=timers
      timers.delete(k)
      assert.equal(ms,every)
      await f()
    },
    hide(on){page.hidden=on;page.dispatchEvent(new Event('visibilitychange'))}}
}
const settle=()=>new Promise(r=>setTimeout(r,0))

test('pill: asks every thirty seconds while the tab is on show, and stops while it is hidden',async()=>{
  assert.equal(every,30000)
  const t=clock()
  let asked=0
  const seen=[]
  const read=async()=>{asked++;return asked===3?null:100+asked}
  const p=poll(read,n=>seen.push(n),t)
  await settle()
  assert.equal(asked,1)
  assert.deepEqual(seen,[101])
  assert.equal(t.timers.size,1)
  await t.run();await settle()
  assert.equal(asked,2)
  // Hidden: the next ask is called off, and none is made.
  t.hide(true)
  assert.equal(t.timers.size,0)
  assert.equal(p.waiting,false)
  await settle()
  assert.equal(asked,2)
  // On show again: at once, then every thirty seconds. A failure is passed on.
  t.hide(false);await settle()
  assert.equal(asked,3)
  assert.deepEqual(seen,[101,102,null])
  assert.equal(t.timers.size,1)
  // Hidden while an answer is on its way: it is passed on, and no next ask.
  let release
  const slow=clock(),late=[]
  poll(()=>new Promise(r=>{release=r}),n=>late.push(n),slow)
  slow.hide(true)
  release(150);await settle()
  assert.deepEqual(late,[150])
  assert.equal(slow.timers.size,0)
  p.end()
  assert.equal(t.timers.size,0)
})

test('pill: a credit reads in full for four seconds before it folds to its mark',()=>{
  assert.equal(hold,4000)
})

test('live: those playing are everyone in the multiplayer rooms, paused ones included, where that is more',async()=>{
  const {everyone}=await import('../worker/index.js')
  const counted=(n,at=100)=>new Response(JSON.stringify({live:n,at}),{status:200,headers:{'Content-Type':'application/json','Cache-Control':'public, max-age=7'}})
  const request=new Request('https://swingverse.app/play/live')
  const listed=cities=>async()=>new Response(JSON.stringify({cap:200,at:1,cities}),{headers:{'Content-Type':'application/json'}})
  // More in the rooms than in play in a tab on show: the rooms' count.
  let r=await everyone(counted(188),request,{},listed({manhattan:[196,85],sunset:[60]}))
  assert.deepEqual(await r.json(),{live:341,at:100})
  assert.equal(r.headers.get('Cache-Control'),'public, max-age=7')
  // Fewer: the count of those in play stands.
  r=await everyone(counted(400),request,{},listed({manhattan:[196],sunset:[]}))
  assert.deepEqual(await r.json(),{live:400,at:100})
  // No crowd, or a list that cannot be read: the count of those in play.
  r=await everyone(counted(50),request,{},async()=>new Response('off',{headers:{'Content-Type':'text/plain'}}))
  assert.deepEqual(await r.json(),{live:50,at:100})
  r=await everyone(counted(50),request,{},async()=>{throw new Error('down')})
  assert.deepEqual(await r.json(),{live:50,at:100})
  // An answer that is not a count goes through as it was.
  const none=new Response(null,{status:204})
  assert.equal(await everyone(none,request,{},listed({manhattan:[9]})),none)
})
