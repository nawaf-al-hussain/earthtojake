// Moving the play records to their own database (scripts/stats-move.mjs)
// counts nothing twice and loses nothing: a database that took every
// record and one that was moved partway through end with the same records
// and the same totals, and so do they after going back.
import test from 'node:test'
import assert from 'node:assert/strict'
import {activity} from '../worker/activity.js'
import {attempts} from '../worker/attempts.js'
import {vitals} from '../worker/vitals.js'
import {recount} from '../worker/race.js'
import {tend} from '../worker/index.js'
import {schema,copy,verify,reverse,quiet,bound,notes,remote,mergeInto} from '../scripts/stats-move.mjs'
import {version,physics,fastest,rings} from '../src/game/routes/course.js'
import {database} from './d1.mjs'

const origin='https://example.com'
const hour=3600000,day=24*hour
const start=Date.UTC(2026,11,12,9)
const all=['play','vitals','race','attempts','history','community']

function post(path,message){
  const body=JSON.stringify(message)
  return new Request(origin+path,{method:'POST',body,headers:{Origin:origin,'Content-Type':'application/json',
    'Content-Length':String(Buffer.byteLength(body))}})
}
const even=(n,extra=150)=>{let sum=0;return fastest.slice(0,n).map(f=>sum+=f+extra)}
// A seeded stream of numbers, so every run sends the same records.
function seeded(seed){
  return ()=>(seed=(seed*16807)%2147483647)/2147483647
}
const hex=r=>Array.from({length:32},()=>Math.floor(r()*16).toString(16)).join('')
const uuid=r=>{const h=hex(r);return `${h.slice(0,8)}-${h.slice(8,12)}-4${h.slice(13,16)}-a${h.slice(17,20)}-${h.slice(20)}`}

// Players coming and going over three days: sessions reported again as they
// go on, race attempts that wait and are taken up again, load tallies with
// errors. `at` is the time of each, in order.
function traffic(seed=7){
  const r=seeded(seed)
  const players=Array.from({length:40},()=>uuid(r))
  const events=[]
  for(let k=0;k<160;k++){
    const player=players[Math.floor(r()*players.length)]
    const session=uuid(r),begin=start+Math.floor(r()*3*day)
    const input=['touch','keyboard','gamepad'][Math.floor(r()*3)]
    const reports=1+Math.floor(r()*5)
    let active=0
    for(let i=1;i<=reports;i++){
      active+=10000+Math.floor(r()*120000)
      const raced=r()<.3?1:0
      events.push({at:begin+i*4*60000,path:'/play',message:{version:1,session,player,input,revision:i,live:1,
        active_ms:active,frames:Math.floor(active/20),swings:i*3,dives:i,jumps:i,climbs:0,resets:0,challenges:raced*i,
        finishes:raced&&r()<.4?1:0,shares:0,metres:i*40,peak_cms:100+Math.floor(r()*900),swing_ms:active>>1,run_ms:active-(active>>1),
        air_ms:0,climb_ms:0,swim_ms:0}})
      // A late copy, now and then.
      if(i>1&&r()<.15)events.push({at:begin+i*4*60000+1000,path:'/play',message:{...events.at(-1).message,revision:i-1}})
      if(raced){
        const attempt=uuid(r),splits=even(3)
        const first={version:1,attempt,session,player,revision:1,course:version,physics,input,assist:0,tier:'high',
          number:i,veteran:0,end:'hidden',splits,elapsed_cs:splits.at(-1)+800,breaks:0,missed:0}
        events.push({at:begin+i*4*60000+2000,path:'/play/attempt',message:first})
        // Taken up again later, sometimes much later.
        if(r()<.6){
          const done=r()<.5,on=even(done?rings.length:5)
          events.push({at:begin+i*4*60000+(r()<.5?60000:5*hour),path:'/play/attempt',
            message:{...first,revision:2,end:done?'finish':'restart',splits:on,elapsed_cs:on.at(-1)+(done?0:300),breaks:1}})
        }
      }
    }
    events.push({at:begin+1000,path:'/vitals',message:{version:1,device:['phone','desktop'][k%2],gpu:'adreno',
      events:[['stage','page'],['stage','frame'],...(r()<.3?[['error',hex(r).slice(0,8)+' TypeError: x']]:[])]}})
  }
  return events.sort((a,b)=>a.at-b.at)
}
const handlers={'/play':activity,'/play/attempt':attempts,'/vitals':vitals}
async function deliver(db,event){
  const response=await handlers[event.path](post(event.path,event.message),db,event.at)
  assert.equal(response.status,204,event.path)
}
const stats=()=>{
  const made=database(':memory:',[])
  made.sql.exec(schema())
  return made
}
const rows=(sql,table,key)=>sql.prepare(`SELECT * FROM ${table} ORDER BY ${key}`).all().map(r=>({...r}))
const compared={
  play_sessions:'session_id',race_attempts:'attempt_id',load_counts:'day,device,gpu,kind,detail',
  play_day_totals:'day,input_type',player_days:'day,player_id,input_type',play_players:'player_id',
  attempt_days:'day,course,input_type,person'
}
function same(a,b,label){
  for(const [table,key] of Object.entries(compared))assert.deepEqual(rows(b,table,key),rows(a,table,key),label+': '+table)
  const counts=sql=>rows(sql,'play_totals','key').filter(r=>['players','racers'].includes(r.key))
  assert.deepEqual(counts(b),counts(a),label+': play_totals')
}

test('moved partway through, the records and totals come out as if they had stayed',async()=>{
  const events=traffic()
  const flip=start+40*hour,back=start+60*hour
  const ref=database(':memory:',all),play=database(':memory:',all),moved=stats()
  // The scheduled passes, every ten minutes, on both.
  let next=start
  const passes=async(until,env)=>{
    for(;next<=until;next+=10*60000){
      await recount(ref.db,next)
      if(env)await tend(env,next)
    }
  }
  // Before the move: everything to PLAY, kept up there.
  for(const e of events.filter(e=>e.at<flip)){
    await passes(e.at,{PLAY:play.db})
    await deliver(ref.db,e)
    await deliver(play.db,e)
  }
  // The Worker that writes to STATS is live: records go there, its passes
  // read nothing until the copy is done.
  const env={PLAY:play.db,STATS:moved.db}
  const later=events.filter(e=>e.at>=flip&&e.at<back),half=Math.floor(later.length/2)
  for(const e of later.slice(0,half)){
    await passes(e.at,env)
    await deliver(ref.db,e)
    await deliver(moved.db,e)
  }
  assert.equal(moved.sql.prepare('SELECT COUNT(*) AS n FROM play_players').get().n,0)
  // The copy, while records keep coming. It stops partway once and is run again.
  const now=later[half].at
  const state=notes()
  state.save=()=>{}
  let calls=0
  const failing={...bound(moved.db),query:async(q,p)=>{if(++calls===4)throw Error('D1 DB is overloaded');return bound(moved.db).query(q,p)}}
  await assert.rejects(copy(bound(play.db),failing,{rows:25,state,now}),/overloaded/)
  // Nothing taken from PLAY yet counts twice: the tallies are added once.
  const result=await copy(bound(play.db),bound(moved.db),{rows:25,state,now})
  assert.deepEqual(Object.values(result.counted).map(([a,b])=>a===b),Object.keys(result.counted).map(()=>true))
  assert.equal((await copy(bound(play.db),bound(moved.db),{rows:25,state,now})).done,true)
  assert.equal((await verify(bound(play.db),bound(moved.db),{state})).ok,true)
  for(const e of later.slice(half)){
    await passes(e.at,env)
    await deliver(ref.db,e)
    await deliver(moved.db,e)
  }
  await passes(back,env)
  same(ref.sql,moved.sql,'moved')
  // The board's counts are copied to PLAY.
  const shown=sql=>rows(sql,'race_stats','key').filter(r=>['players','racers'].includes(r.key)).map(r=>r.value)
  assert.deepEqual(shown(play.sql),rows(ref.sql,'play_totals','key').filter(r=>['players','racers'].includes(r.key)).map(r=>r.value))
  // And back: PLAY takes the records again, its passes off until the copy back is done.
  const rest=events.filter(e=>e.at>=back),third=Math.floor(rest.length/3)
  for(const e of rest.slice(0,third)){
    await deliver(ref.db,e)
    await deliver(play.db,e)
  }
  const again=notes()
  again.save=()=>{}
  await reverse(bound(play.db),bound(moved.db),{since:Math.floor(flip/1000),rows:25,state:again})
  await assert.rejects(reverse(bound(play.db),bound(moved.db),{since:Math.floor(flip/1000),rows:25,state:notes()}),/already/)
  for(const e of rest.slice(third)){
    await passes(e.at,{PLAY:play.db})
    await deliver(ref.db,e)
    await deliver(play.db,e)
  }
  await passes(start+5*day,{PLAY:play.db})
  same(ref.sql,play.sql,'back')
})

test('the copy waits until PLAY takes no more records, and leaves a STATS that keeps its totals alone',async()=>{
  const play=database(':memory:',all),moved=stats()
  const e={at:start,path:'/play',message:{version:1,session:crypto.randomUUID(),player:crypto.randomUUID(),input:'touch',
    revision:1,live:1,active_ms:1000,frames:50,swings:0,dives:0,jumps:0,climbs:0,resets:0,challenges:0,finishes:0,shares:0,
    metres:1,peak_cms:1,swing_ms:0,run_ms:1000,air_ms:0,climb_ms:0,swim_ms:0}}
  await deliver(play.db,e)
  await recount(play.db,start)
  assert.deepEqual(await quiet(bound(play.db),{now:start+60000}),{at:start/1000,quiet:false})
  await assert.rejects(copy(bound(play.db),bound(moved.db),{now:start+60000}),/ago/)
  assert.equal((await copy(bound(play.db),bound(moved.db),{now:start+60000,dryRun:true,seconds:30})).dryRun,true)
  assert.equal(moved.sql.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name='moves'").get().n,0)
  moved.sql.exec("INSERT INTO play_totals VALUES ('through',1)")
  assert.equal((await copy(bound(play.db),bound(moved.db),{now:start+600000})).done,true)
  assert.equal(moved.sql.prepare('SELECT COUNT(*) AS n FROM play_sessions').get().n,0)
})

test('the merge keeps the later report, and the fields of its making from the first',()=>{
  const sql=mergeInto('play_sessions',['session_id','player_id','day','started_at','input_type','updated_at','revision','active_ms'])
  assert.match(sql,/day=excluded\.day/)
  assert.match(sql,/revision=CASE WHEN .* THEN play_sessions\.revision ELSE excluded\.revision END/s)
  assert.doesNotMatch(sql,/session_id=/)
})

test('the HTTP client waits and tries again when D1 is busy, and stops on a real error',async()=>{
  const sent=[]
  let answers=[]
  const fetch=async(url,init)=>{
    sent.push({url,body:JSON.parse(init.body)})
    const [status,reply]=answers.shift()
    return new Response(JSON.stringify(reply),{status})
  }
  const waits=[]
  const client=remote({account:'a',token:'t',database:'d',pace:10,fetch,sleep:async ms=>{waits.push(ms)}})
  answers=[[503,{success:false,errors:[{message:'D1 DB is overloaded'}]}],[200,{success:true,result:[{results:[{n:1}]}]}]]
  assert.deepEqual(await client.query('SELECT ?1 AS n',[1]),[{n:1}])
  assert.equal(sent[0].url,'https://api.cloudflare.com/client/v4/accounts/a/d1/database/d/query')
  assert.deepEqual(sent[0].body,{sql:'SELECT ?1 AS n',params:['1']})
  assert.equal(waits.length,3)
  answers=[[400,{success:false,errors:[{message:'no such table: x'}]}]]
  await assert.rejects(client.query('SELECT * FROM x'),/no such table/)
  answers=[[200,{success:true,result:[{},{}]}]]
  await client.batch([['SELECT 1'],['SELECT ?1',[2]]])
  assert.deepEqual(sent.at(-1).body,{batch:[{sql:'SELECT 1',params:[]},{sql:'SELECT ?1',params:['2']}]})
})

test('load tallies are added once, even when the answer to adding them is lost',async()=>{
  const play=database(':memory:',all),moved=stats()
  await deliver(play.db,{at:start,path:'/vitals',message:{version:1,device:'phone',gpu:'mali',events:[['stage','page']]}})
  await deliver(play.db,{at:start,path:'/play',message:{version:1,session:crypto.randomUUID(),player:crypto.randomUUID(),input:'touch',
    revision:1,live:1,active_ms:1000,frames:50,swings:0,dives:0,jumps:0,climbs:0,resets:0,challenges:0,finishes:0,shares:0,
    metres:1,peak_cms:1,swing_ms:0,run_ms:1000,air_ms:0,climb_ms:0,swim_ms:0}})
  await recount(play.db,start)
  await deliver(moved.db,{at:start+hour,path:'/vitals',message:{version:1,device:'phone',gpu:'mali',events:[['stage','page']]}})
  const state=notes()
  state.save=()=>{}
  const lost={...bound(moved.db),batch:async list=>{await bound(moved.db).batch(list);throw Error('Network connection lost')}}
  await assert.rejects(copy(bound(play.db),lost,{state,now:start+hour}),/lost/)
  await copy(bound(play.db),bound(moved.db),{state,now:start+hour})
  assert.equal(moved.sql.prepare('SELECT n FROM load_counts').get().n,2)
})
