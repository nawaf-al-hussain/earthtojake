import test from 'node:test'
import assert from 'node:assert/strict'
import {enrich,createBots,E} from '../tools/crowd/bots.mjs'
import {createRoom} from '../src/crowd/room.js'
import {blank,readState,GROUND,AIR,SWING,LAND,JUMP,PAUSE,PAUSE_EVERY} from '../src/crowd/wire.js'

// A flight as recorded: ten rows a second of place, velocity, heading, the
// recorded mode (0 ground, 1 air, 2 swing, 6 jump, 7 land) and the line.
// A run, a jump off a roof at y=40, a fall, a swing, a fall and a landing
// on y=10.
function flight(){
  const dt=.1,rows=[]
  let y=40,vy=0,x=0
  const row=(mode,hand=0,anchor=[0,0,0])=>rows.push([x,y,0,8,vy,0,0,mode,hand,...anchor])
  for(let i=0;i<10;i++){row(0);x+=.8}
  vy=6
  for(let i=0;i<2;i++){y+=vy*dt;vy-=3;row(6);x+=.8}
  for(let i=0;i<8;i++){y+=vy*dt;vy-=3;row(1);x+=.8}
  for(let i=0;i<10;i++){y+=vy*dt;vy+=2;row(2,1,[x+10,y+25,0]);x+=.8}
  vy=4
  for(;;){
    const next=y+vy*dt
    if(next<=10)break
    y=next;vy-=3;row(1);x+=.8
  }
  const met=-vy
  y=10;vy=0
  for(let i=0;i<3;i++){row(7);x+=.8}
  for(let i=0;i<12;i++){row(0);x+=.8}
  return {track:{dt,race:false,data:rows.flat()},rows,met}
}
const MODE=0,AGE=2,FALL=3,IMPACT=4,TENSION=5,ROOM=6

test('a recorded flight tells how far into each thing its player was', () => {
  const {track,rows,met}=flight()
  const more=enrich(track)
  assert.equal(more.length,rows.length*E)
  const at=(i,k)=>more[i*E+k]
  const first=m=>rows.findIndex((r,i)=>at(i,MODE)===m)
  assert.deepEqual([...new Set(rows.map((r,i)=>at(i,MODE)))],[GROUND,JUMP,AIR,SWING,LAND])
  // Ages run on by a row's length within a mode, and begin under one.
  for(let i=1;i<rows.length;i++){
    if(at(i,MODE)===at(i-1,MODE))assert.ok(Math.abs(at(i,AGE)-at(i-1,AGE)-.1)<1e-4,'row '+i)
    else assert.ok(at(i,AGE)>=0&&at(i,AGE)<=.1+1e-6,'row '+i+' began '+at(i,AGE))
  }
  // The fall before the landing counts down to it; none is in sight from a line.
  const land=first(LAND)
  for(let i=land-4;i<land;i++){
    assert.equal(at(i,MODE),AIR)
    assert.ok(Math.abs(at(i,FALL)-((land-i)*.1-at(land,AGE)))<1e-4)
  }
  assert.equal(at(first(SWING)+2,FALL),Infinity)
  assert.equal(at(first(JUMP),FALL),Infinity)
  // The landing is as hard as the fall was fast, and only a landing is hard.
  assert.ok(Math.abs(at(land,IMPACT)-met)<4,at(land,IMPACT)+' for '+met)
  assert.equal(at(land-1,IMPACT),0)
  assert.equal(at(rows.length-1,IMPACT),0)
  // A line pulls only on a swing, and no more than fully.
  for(let i=0;i<rows.length;i++){
    const pull=at(i,TENSION)
    assert.ok(pull>=0&&pull<=1)
    if(at(i,MODE)!==SWING)assert.equal(pull,0)
    // The air below, down to where they land.
    if(at(i,MODE)===AIR&&i>first(SWING))assert.ok(Math.abs(at(i,ROOM)-(rows[i][1]-10))<1e-4)
    if(at(i,MODE)===GROUND)assert.equal(at(i,ROOM),0)
  }
  assert.ok(at(first(SWING)+5,TENSION)>0)
})

test('a stand-in is heard like anyone else', () => {
  const {track}=flight()
  const room=createRoom()
  let seed=1
  const random=()=>(seed=seed*16807%2147483647)/2147483647
  const bots=createBots([track],room,{random})
  room.bots=bots
  bots.set(3)
  const seen=new Set(),out=blank()
  for(let now=0;now<8000;now+=100){
    bots.step(now)
    for(const b of bots.members){
      const view=new DataView(b.state.buffer,b.state.byteOffset,b.state.byteLength)
      assert.equal(readState(view,0,out),b.state.length)
      seen.add(out.mode)
      assert.ok(out.age>=0&&out.outfit<6&&out.person<4)
      if(out.mode===SWING){
        assert.equal(out.hand,1)
        // The anchor is where it was recorded, to the format's sixteenth.
        assert.ok(Math.abs(out.ay-25)<12)
      }else assert.equal(out.move,0)
    }
  }
  for(const mode of [GROUND,AIR,SWING,LAND])assert.ok(seen.has(mode),'mode '+mode)
})

test('a stand-in that pauses is held, says so about once a second for no longer than a page, then carries on', () => {
  const {track}=flight()
  const room=createRoom()
  let seed=7
  const random=()=>(seed=seed*16807%2147483647)/2147483647
  const bots=createBots([track],room,{random,pausing:1})
  room.bots=bots
  bots.set(2)
  const out=blank(),runs=new Map()
  let paused=0,resumed=0
  for(let now=0;now<400000;now+=100){
    bots.step(now)
    for(const b of bots.members){
      const view=new DataView(b.state.buffer,b.state.byteOffset,b.state.byteLength)
      assert.equal(readState(view,0,out),b.state.length)
      const run=runs.get(b)
      if(out.paused){
        if(!run){runs.set(b,{time:out.time,x:out.x,y:out.y,z:out.z,from:now,said:[]});paused++}
        const r=runs.get(b)
        // Held: the same time and place for all of it.
        assert.equal(out.time,r.time);assert.equal(out.x,r.x);assert.equal(out.y,r.y);assert.equal(out.z,r.z)
        assert.ok(out.pausedFor<PAUSE/1000)
        if(b.fresh)r.said.push(now)
      }else if(run){
        // Between ten seconds and seventy, said again about once a second
        // while a page would, and not after.
        const long=now-run.from
        assert.ok(long>=10000-200&&long<=70000+200,'paused for '+long)
        for(let i=1;i<run.said.length;i++)assert.ok(run.said[i]-run.said[i-1]>=PAUSE_EVERY&&run.said[i]-run.said[i-1]<=PAUSE_EVERY+200)
        assert.ok(run.said.at(-1)-run.from<PAUSE)
        assert.equal(run.said.length,Math.min(60,Math.ceil(long/1000)))
        runs.delete(b);resumed++
      }
    }
  }
  assert.ok(paused>=2&&resumed>=2)
  // None pause unless asked.
  const plain=createBots([track],createRoom(),{random})
  plain.set(3)
  for(let now=0;now<300000;now+=500){
    plain.step(now)
    for(const b of plain.members){
      readState(new DataView(b.state.buffer,b.state.byteOffset,b.state.byteLength),0,out)
      assert.equal(out.paused,false)
    }
  }
})
