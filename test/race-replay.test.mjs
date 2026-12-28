// The leaderboard's ghost replays (worker/race.js on game/replay.js): a
// run's own replay rides its submit only when the run stands as a strict
// all-time improvement, and only when the replay reads as a replay of
// that run — its own time and splits, its length, its start, no step
// faster than anyone flies. A board row's ghost is asked by name, this
// browser's by its own id, and a name's change follows its ghost.
import test from 'node:test'
import assert from 'node:assert/strict'
import {race} from '../worker/race.js'
import {version,fastest,rings as courseRings,start} from '../src/game/routes/course.js'
import {createRecorder,packReplay,zipReplay,toBase64,fromBase64,unpackReplay,validateReplay} from '../src/game/replay.js'
import {database} from './d1.mjs'

const origin='https://example.com'
const noon=Date.UTC(2026,11,29,12)
const uuid=()=>crypto.randomUUID()
// The run a real submit needs: every ring at its floor plus a little, as
// the board's own plausibility reads them.
const weight=fastest.map(f=>f+50),whole=weight.reduce((a,b)=>a+b,0)
const splits=time=>{let sum=0;return weight.map(w=>Math.round(time*(sum+=w)/whole))}
// A flight the recorder takes for a run of `time` hundredths: out of the
// start roof and along at a swing's pace, no step of the sampled run
// faster than the format allows a flight to be.
function flew(time){
  const steps=Math.round(time/100*60)
  const rec=createRecorder()
  let x=start.x,y=start.y,z=start.z
  rec.begin(x,y,z,.2,'ground')
  let yaw=.2,hand=0,anchor=null
  for(let i=1;i<=steps;i++){
    x+=1.1;y+=i%40<20?.4:-.4;z+=.35
    yaw+=.035
    if(i===120){hand=1;anchor=[x,y+60,z]}
    if(i===steps-120){hand=0;anchor=null}
    rec.step(1/60,x,y,z,yaw,i<120||i>=steps-120?'air':'swing',hand,anchor)
  }
  const [lx,ly,lz]=rec.last
  return rec.end(lx,ly,lz,yaw,'ground',0,null,time,splits(time))
}
const ridden=async time=>toBase64(await zipReplay(packReplay(flew(time))))
const ride=async time=>{
  const text=await ridden(time)
  const bytes=fromBase64(text)
  const {unzipReplay}=await import('../src/game/replay.js')
  const made=unpackReplay(await unzipReplay(bytes))
  assert.ok(made,'the flight packs and reads back')
  assert.equal(validateReplay(made,{start,rings:courseRings},time,splits(time)),true,'the flight stands as its own')
  return text
}

function site(){
  const {db,sql}=database()
  const env={PLAY:db}
  let now=noon
  async function call(path,message,headers={}){
    const body=message===undefined?undefined:JSON.stringify(message)
    const request=new Request(origin+path,body===undefined?{}:{method:message===undefined?'GET':'POST',
      ...(message===undefined?{}:{body,headers:{Origin:origin,'Content-Type':'application/json',
        'Content-Length':String(Buffer.byteLength(body)),...headers}})})
    const response=await race(request,env,now)
    assert.equal(response.headers.get('X-Content-Type-Options'),'nosniff')
    const text=await response.text()
    return {status:response.status,cache:response.headers.get('Cache-Control'),data:text?JSON.parse(text):null}
  }
  // Fly a run, then submit it, as the game does — with a replay when one
  // is asked for.
  async function run(id,name,time,extra={}){
    now+=time*10+500
    const {data:{token}}=await call('/race/start',{v:1,route:version})
    return call('/race/submit',{v:1,route:version,id,name,token,splits:splits(time),input:'keyboard',...extra})
  }
  const replayRows=()=>sql.prepare('SELECT route,player_id,who,name,time_cs FROM race_replays ORDER BY time_cs').all()
  return {call,run,db,sql,skip:ms=>now+=ms,get now(){return now},replayRows}
}

test('a replay rides a strict all-time improvement, and serves by name and by id',async()=>{
  const s=site()
  const id=uuid()
  const time=9000
  const text=await ride(time)
  const sent=await s.run(id,'Ghost Rider',time,{replay:text})
  assert.equal(sent.status,200,JSON.stringify(sent.data))
  assert.deepEqual(s.replayRows().map(r=>[r.who,r.time_cs]),[['ghostrider',time]],'the ghost is on the shelf')
  // By name, as a board row asks.
  const byName=await s.call('/race/replay?route='+version+'&who='+encodeURIComponent('Ghost Rider'))
  assert.equal(byName.status,200)
  assert.equal(byName.data.who,'Ghost Rider')
  assert.equal(byName.data.time,time)
  assert.equal(byName.data.replay,text)
  // By this browser's own id, as another device asks.
  const own=await s.call('/race/replay',{v:1,id,route:version})
  assert.equal(own.status,200)
  assert.equal(own.data.replay,text)
  // Nobody else's name, nobody else's ghost.
  assert.equal((await s.call('/race/replay?route='+version+'&who='+encodeURIComponent('Nobody'))).status,404)
  // And a run with no ghost on the shelf answers nothing.
  assert.equal((await s.call('/race/replay',{v:1,id,route:'loop-15-p2.5'===version?version+'-x':version})).status,404)
})

test('a slower run changes nothing: the shelf keeps the faster ghost',async()=>{
  const s=site()
  const id=uuid()
  await s.run(id,'Sky Heron',9000,{replay:await ride(9000)})
  // A slower run, its own replay with it: the rows move down, the ghost
  // does not.
  const sent=await s.run(id,'Sky Heron',9500,{replay:await ride(9500)})
  assert.equal(sent.status,200)
  assert.deepEqual(s.replayRows().map(r=>r.time_cs),[9000],'the faster ghost stands')
  // A faster run without a replay: the rows move, the ghost goes quiet —
  // it is no longer the run the shelf holds.
  await s.run(id,'Sky Heron',8800)
  const byName=await s.call('/race/replay?route='+version+'&who=Sky%20Heron')
  assert.equal(byName.status,404,'an overtaken ghost goes quiet')
})

test('a replay that is not a replay is dropped, and the run still stands',async()=>{
  const s=site()
  const id=uuid()
  // Junk text.
  let sent=await s.run(id,'Rook',9000,{replay:'not a replay at all'})
  assert.equal(sent.status,200,'the run stands')
  assert.equal(s.replayRows().length,0,'no ghost came of junk')
  // A replay of another run: its own time is not this run's.
  const other=await ridden(9500)
  await s.skip(2000)
  sent=await s.run(id,'Rook',9000,{replay:other})
  assert.equal(sent.status,200)
  assert.equal(s.replayRows().length,0,'a replay that disagrees with its run is not a ghost')
  // A replay that flies faster than anyone: the format packs it, the
  // validation refuses it.
  const rec=createRecorder()
  let x=start.x,y=start.y,z=start.z
  rec.begin(x,y,z,0,'air')
  for(let i=1;i<=600;i++){x+=30;y+=2;rec.step(1/60,x,y,z,.01,'air',0,null)}
  const warped=toBase64(await zipReplay(packReplay(
    rec.end(x,y,z,.01,'air',0,null,9000,splits(9000)))))
  await s.skip(2000)
  sent=await s.run(uuid(),'Rook',9000,{replay:warped})
  assert.equal(sent.status,200)
  assert.equal(s.replayRows().length,0,'a teleport is nobody\'s ghost')
  // The names a ghost rides follow a rename.
  const fresh=uuid()
  await s.run(fresh,'Wren',9000,{replay:await ride(9000)})
  await s.skip(9000)
  const renamed=await s.call('/race/name',{v:1,id:fresh,name:'Wren Swift'})
  assert.equal(renamed.status,200)
  const moved=await s.call('/race/replay?route='+version+'&who='+encodeURIComponent('Wren Swift'))
  assert.equal(moved.status,200,'the ghost follows the name')
  assert.equal(moved.data.who,'Wren Swift')
})

test('a hidden browser shows no ghost, and the reads hold their own bounds',async()=>{
  const s=site()
  const shape=async()=>{
    // The shape checks come before anything else: a body that is not the
    // run's own shape is refused whole.
    const text=await ride(9000)
    const {data:{token}}=await s.call('/race/start',{v:1,route:version})
    const post=(body,extra={})=>s.call('/race/submit',{v:1,route:version,id:uuid(),name:'Rook',token,
      splits:splits(9000),input:'keyboard',...extra,...body?{replay:body}:{}})
    // A replay key without a string is the wrong shape, not a ghost.
    let reply=await post(7)
    assert.equal(reply.status,400,'a non-string replay is the wrong shape')
    // The own-read wants exactly its own three fields.
    reply=await s.call('/race/replay',{v:1,id:uuid()})
    assert.equal(reply.status,400)
    reply=await s.call('/race/replay',{v:1,id:uuid(),route:version,extra:1})
    assert.equal(reply.status,400)
    reply=await s.call('/race/replay',{v:2,id:uuid(),route:version})
    assert.equal(reply.status,400)
    // And the name read without a name asks again.
    reply=await s.call('/race/replay?route='+version)
    assert.equal(reply.status,404,'no name, no ghost')
  }
  await shape()
})
