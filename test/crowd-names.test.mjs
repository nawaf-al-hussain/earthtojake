// Names in the crowd: what the wire carries, and what the room does with a
// name a page sends: checked once, off the tick, and shown to the others
// only as approved.
import test from 'node:test'
import assert from 'node:assert/strict'
import {blank,encodeUp,encodeName,readName,nameBytes,encodeNames,encodeFrame,readDown,readUp,
  UP_NAME,UP_STATE,NAMES,FRAME,NAME,KEY,MOST,RENAMES,RENAME} from '../src/crowd/wire.js'
import {createRoom,NEAR,FAR,PATIENCE,CAP} from '../src/crowd/room.js'
import {createBots,NAMED} from '../tools/crowd/bots.mjs'
import {check,longest} from '../src/game/routes/names.js'

const key='0f8fad5b-d9cb-469f-a165-70867728950e'
const state=more=>Object.assign(blank(),{time:1,x:10,y:20,z:30,person:1},more)
const text=bytes=>String.fromCharCode(...bytes)
// What one member is sent, read as the page reads it.
function listener(){
  const heard={messages:[],names:[],gone:[],states:[],bytes:0}
  const send=message=>{
    const bytes=message instanceof Uint8Array?message:new Uint8Array(message)
    heard.messages.push(bytes)
    heard.bytes+=bytes.length
    const type=readDown(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),{
      onName:(id,name)=>heard.names.push([id,name]),onGone:id=>heard.gone.push(id),onState:id=>heard.states.push(id)})
    assert.notEqual(type,0,'a message the page cannot read')
  }
  return {heard,sink:{send}}
}
// Let the checks under way answer.
const settle=async()=>{for(let i=0;i<5;i++)await null}

test('a name goes up with its key, and comes back as it was sent', () => {
  // The format holds exactly the names the board does.
  assert.equal(NAME,longest)
  const up=new Uint8Array(encodeName('Swift Heron',key))
  assert.equal(up.length,1+KEY+11)
  assert.equal(up[0],UP_NAME)
  assert.deepEqual(readName(up),{name:'Swift Heron',key})
  // An upper case key is the same key.
  assert.deepEqual(readName(new Uint8Array(encodeName('Rook_9',key.toUpperCase()))),{name:'Rook_9',key})
  // The longest is NAME bytes: 29 in all, as long as the longest state.
  assert.equal(encodeName('abcdefghijkl',key).byteLength,29)
  // Nothing else is a name message: no name, too long a name, anything but
  // plain printable letters, a key that is not one.
  for(const bad of ['', 'abcdefghijklm','Zoë','a\nb','名前',null,undefined,12])assert.equal(encodeName(bad,key),null,String(bad))
  for(const bad of ['',null,undefined,'not-a-key',key.slice(1),key+'0'])assert.equal(encodeName('Rook',bad),null,String(bad))
  assert.equal(readName(up.slice(0,1+KEY)),null)
  assert.equal(readName(Uint8Array.from([...up.slice(0,1+KEY),...nameBytes('abcdefghijkl'),65])),null)
  const other=up.slice();other[0]=UP_STATE
  assert.equal(readName(other),null)
  const odd=up.slice();odd[1+KEY]=7
  assert.equal(readName(odd),null)
  assert.equal(readName('name'),null)
  // A name is never taken for a state, nor a state for a name.
  assert.equal(readUp(up),null)
  assert.equal(readName(new Uint8Array(encodeUp(state()))),null)
})

test('names come down by id, once, and a length of none takes one away', () => {
  const entries=[[7,nameBytes('Rook')],[900,null],[65535,nameBytes('abcdefghijkl')]]
  const message=encodeNames(entries)
  assert.equal(message[0],NAMES)
  assert.equal(message.length,2+(3+4)+3+(3+12))
  const got=[]
  assert.equal(readDown(message.buffer,{onName:(id,name)=>got.push([id,name])}),NAMES)
  assert.deepEqual(got,[[7,'Rook'],[900,null],[65535,'abcdefghijkl']])
  // Cut anywhere, or with a byte too many, it is refused.
  for(let cut=1;cut<message.length;cut++)assert.equal(readDown(message.slice(0,cut).buffer,{}),0,'cut at '+cut)
  assert.equal(readDown(Uint8Array.from([...message,0]).buffer,{}),0)
  // So is a name longer than the format's, or one with anything but plain letters.
  const long=message.slice();long[4]=NAME+1
  assert.equal(readDown(long.buffer,{}),0)
  const odd=message.slice();odd[5]=3
  assert.equal(readDown(odd.buffer,{}),0)
  // A long list goes in several messages, MOST in each.
  const many=Array.from({length:MOST+45},(_,i)=>[i+1,nameBytes('N'+i)])
  const first=[],rest=[]
  readDown(encodeNames(many,0,MOST).buffer,{onName:id=>first.push(id)})
  readDown(encodeNames(many,MOST,MOST).buffer,{onName:id=>rest.push(id)})
  assert.deepEqual([first.length,rest.length,first[0],rest.at(-1)],[MOST,45,1,MOST+45])
})

test('the room shows a name only as its check approved it', async () => {
  const asked=[]
  const room=createRoom({verify:async (name,k)=>{asked.push([name,k]);return name==='Mallory'?null:name==='rook'?'Rook':name}})
  const a=listener(),b=listener()
  const one=room.join(a.sink,0),two=room.join(b.sink,0)
  assert.ok(room.receive(one,encodeName('Swift Heron',key),10))
  // The check is asked with the name and the key, as sent.
  assert.deepEqual(asked,[['Swift Heron',key]])
  // Nothing is shown before the answer.
  room.step(200)
  assert.deepEqual(b.heard.names,[])
  await settle()
  room.step(400)
  assert.deepEqual(b.heard.names,[[one.id,'Swift Heron']])
  // The one who sent it hears it too: that is how a page knows it shows.
  assert.deepEqual(a.heard.names,[[one.id,'Swift Heron']])
  assert.equal(room.names,1)
  // Once, not in every frame.
  for(let now=600;now<3000;now+=200)room.step(now)
  assert.equal(b.heard.names.length,1)
  // What goes on is what the check answered, not what was asked.
  assert.ok(room.receive(two,encodeName('rook',key),3000))
  await settle()
  room.step(3200)
  assert.deepEqual(a.heard.names.at(-1),[two.id,'Rook'])
  // A refused name is no name: one shown before is taken away.
  assert.ok(room.receive(one,encodeName('Mallory',key),30000))
  await settle()
  room.step(30200)
  assert.deepEqual(b.heard.names.at(-1),[one.id,null])
  assert.equal(room.names,1)
  // No message from the room carries a key, or a name that was refused.
  const hex=key.replace(/-/g,''),raw=Uint8Array.from({length:16},(_,i)=>parseInt(hex.slice(2*i,2*i+2),16))
  const holds=(bytes,part)=>{
    for(let i=0;i+part.length<=bytes.length;i++)if(part.every((c,j)=>bytes[i+j]===c))return true
    return false
  }
  for(const {heard} of [a,b])for(const m of heard.messages){
    assert.equal(holds(m,[...raw]),false)
    assert.equal(holds(m,[...nameBytes('Mallory')]),false)
  }
})

test('a check that fails, never answers or answers nonsense shows no name', async () => {
  let answer
  const room=createRoom({verify:()=>answer()})
  const a=listener(),b=listener()
  const one=room.join(a.sink,0)
  room.join(b.sink,0)
  // It throws, as a database out of reach does.
  answer=()=>{throw new Error('down')}
  assert.ok(room.receive(one,encodeName('Rook',key),0))
  await settle()
  room.step(200)
  answer=()=>Promise.reject(new Error('down'))
  assert.ok(room.receive(one,encodeName('Rook',key),300))
  await settle()
  room.step(400)
  // It answers something that is not a name the format holds.
  for(const [i,odd] of [undefined,true,{name:'Rook'},'','abcdefghijklm','Zoë'].entries()){
    answer=()=>odd
    assert.ok(room.receive(one,encodeName('Rook',key),30000*(i+1)))
    await settle()
    room.step(30000*(i+1)+200)
  }
  assert.deepEqual(b.heard.names,[])
  assert.equal(room.names,0)
  // It never answers: given up after PATIENCE, and a late answer is ignored.
  let late
  answer=()=>new Promise(resolve=>{late=resolve})
  const t=400000
  assert.ok(room.receive(one,encodeName('Rook',key),t))
  room.step(t+PATIENCE-1)
  room.step(t+PATIENCE+1)
  late('Rook')
  await settle()
  room.step(t+PATIENCE+200)
  assert.deepEqual(b.heard.names,[])
  // A room with no check shows no names at all.
  const bare=createRoom(),c=listener()
  const lone=bare.join(c.sink,0)
  bare.join(listener().sink,0)
  assert.ok(bare.receive(lone,encodeName('Rook',key),0))
  await settle()
  bare.step(200)
  assert.deepEqual(c.heard.names,[])
  assert.equal(bare.names,0)
})

test('the newest name asked for wins, whichever check answers last', async () => {
  const waiting=[]
  const room=createRoom({verify:name=>new Promise(resolve=>waiting.push(()=>resolve(name)))})
  const a=listener(),b=listener()
  const one=room.join(a.sink,0)
  room.join(b.sink,0)
  assert.ok(room.receive(one,encodeName('First',key),0))
  assert.ok(room.receive(one,encodeName('Second',key),10))
  // The second answers first, then the first.
  waiting[1]()
  await settle()
  waiting[0]()
  await settle()
  room.step(200)
  assert.deepEqual(b.heard.names,[[one.id,'Second']])
})

test('a connection may send only so many names', async () => {
  let checks=0
  const room=createRoom({verify:async name=>{checks++;return name}})
  const one=room.join(listener().sink,0)
  for(let i=0;i<RENAMES;i++)assert.ok(room.receive(one,encodeName('Name'+i,key),i))
  // Past that, refused without a check, however well formed.
  for(let i=0;i<20;i++)assert.equal(room.receive(one,encodeName('More'+i,key),100+i),false)
  assert.equal(checks,RENAMES)
  // One more after each RENAME ms.
  assert.equal(room.receive(one,encodeName('Later',key),RENAME-100),false)
  assert.ok(room.receive(one,encodeName('Later',key),RENAME+200))
  assert.equal(room.receive(one,encodeName('Again',key),RENAME+300),false)
  assert.equal(checks,RENAMES+1)
  // A malformed name is refused, and spends the allowance all the same.
  const two=room.join(listener().sink,0)
  for(let i=0;i<RENAMES;i++)assert.equal(room.receive(two,Uint8Array.from([UP_NAME,1,2,3]),i),false)
  assert.equal(room.receive(two,encodeName('Rook',key),RENAMES),false)
  // Names do not spend what a player's states may use, nor the other way.
  const three=room.join(listener().sink,0)
  for(let i=0;i<RENAMES+5;i++)room.receive(three,encodeName('Rook',key),i)
  assert.ok(room.receive(three,encodeUp(state()),10))
  await settle()
})

test('a newcomer learns the names in the room once, and a name leaves with its player', async () => {
  const room=createRoom({verify:async name=>name})
  const a=listener(),b=listener()
  const one=room.join(a.sink,0),two=room.join(b.sink,0)
  room.receive(one,encodeName('Rook',key),0)
  room.receive(two,encodeName('Heron',key),0)
  await settle()
  room.step(200)
  // On joining, after the welcome: everyone named, in one message.
  const c=listener()
  room.join(c.sink,300)
  assert.deepEqual(c.heard.names.sort((p,q)=>p[0]-q[0]),[[one.id,'Rook'],[two.id,'Heron']].sort((p,q)=>p[0]-q[0]))
  assert.equal(c.heard.messages.length,2)
  // And not again.
  for(let now=400;now<3000;now+=200)room.step(now)
  assert.equal(c.heard.names.length,2)
  // A named player who leaves is told to the room, even one who never said
  // where they were, so the name goes with them.
  room.leave(one)
  room.step(3000)
  assert.deepEqual(c.heard.gone,[one.id])
  assert.equal(room.names,1)
  const d=listener()
  room.join(d.sink,3100)
  assert.deepEqual(d.heard.names,[[two.id,'Heron']])
  // So is one whose name was being taken away as they left: no one after
  // them is shown under it.
  const fickle=createRoom({verify:async name=>name==='Mallory'?null:name})
  const f=listener()
  const five=fickle.join(listener().sink,0)
  fickle.join(f.sink,0)
  fickle.receive(five,encodeName('Rook',key),0)
  await settle()
  fickle.step(200)
  fickle.receive(five,encodeName('Mallory',key),300)
  await settle()
  fickle.leave(five)
  fickle.step(400)
  assert.deepEqual(f.heard.names,[[five.id,'Rook']])
  assert.deepEqual(f.heard.gone,[five.id])
  // A check still under way when its player leaves comes to nothing.
  let late
  const slow=createRoom({verify:()=>new Promise(resolve=>{late=resolve})})
  const e=listener()
  const four=slow.join(listener().sink,0)
  slow.join(e.sink,0)
  slow.receive(four,encodeName('Rook',key),0)
  slow.leave(four)
  late('Rook')
  await settle()
  slow.step(200)
  assert.deepEqual(e.heard.names,[])
  assert.equal(slow.names,0)
})

test('an id rests until the room has been told its holder left', async () => {
  // Ids are dealt from a fixed list: the second join would get the first's again.
  const deal=[.5,.5,.25,.75]
  const room=createRoom({random:()=>deal.shift()??Math.random(),verify:async name=>name})
  const a=listener()
  room.join(a.sink,0)
  const one=room.join(listener().sink,0)
  assert.notEqual(one.id,[...room.members][0].id)
  room.receive(one,encodeName('Rook',key),0)
  await settle()
  room.step(200)
  room.leave(one)
  // Before the tick that tells of it, a newcomer is given another id.
  const next=room.join(listener().sink,250)
  assert.notEqual(next.id,one.id)
  room.step(400)
  assert.deepEqual(a.heard.gone,[one.id])
  // More leave at once than one frame holds: all are told, over the frames after.
  const crowd=createRoom()
  const b=listener()
  crowd.join(b.sink,0)
  const ids=Array.from({length:MOST+40},()=>crowd.claim())
  for(const id of ids)crowd.release(id)
  crowd.step(200)
  assert.equal(b.heard.gone.length,MOST)
  crowd.step(400)
  assert.deepEqual(b.heard.gone,ids)
})

test('everyone near is heard every tick, up to NEAR, and the rest once a second', () => {
  assert.equal(NEAR,50)
  const room=createRoom({city:'sunset',cap:200})
  const a=listener()
  const me=room.join(a.sink,0)
  room.receive(me,encodeUp(state({x:0,z:0})),0)
  // A roomful: as many others as the room holds (the fork's CAP), minus
  // this player. NEAR of them are nearest, the rest ride the FAR slots.
  const others=[]
  for(let i=0;i<CAP-1;i++){
    const m=room.join({send(){}},0)
    room.receive(m,encodeUp(state({x:5+i*4,z:0})),0)
    others.push(m)
  }
  const nearest=new Set(others.slice(0,NEAR).map(m=>m.id))
  const counts=new Map()
  // The first tick tells of everyone new; count the ticks after it.
  room.step(200)
  a.heard.states.length=0
  const ticks=FAR*4
  for(let i=1;i<=ticks;i++){
    for(const m of others)room.receive(m,encodeUp(state({x:m.x,z:0,time:i})),200*i+1)
    room.step(200*i+200)
  }
  for(const id of a.heard.states)counts.set(id,(counts.get(id)||0)+1)
  for(const m of others)assert.equal(counts.get(m.id),nearest.has(m.id)?ticks:ticks/FAR,'player '+others.indexOf(m))
})

test('a share of the stand-ins carry a name, told to the room once each', async () => {
  const dt=.1,rows=[]
  for(let i=0;i<300;i++)rows.push([i*.8,10,0,8,0,0,0,0,0,0,0,0])
  const track={dt,race:false,data:rows.flat()}
  let seed=7
  const random=()=>(seed=seed*16807%2147483647)/2147483647
  const asked=[]
  const room=createRoom({verify:async (name,k)=>{
    asked.push([name,k])
    const named=check(name)
    return named.error||named.reserved?null:named.name
  }})
  // What a page in the room would show: names by id, less those who left.
  const shown=new Map()
  room.join({send(message){
    const bytes=new Uint8Array(message)
    readDown(bytes.buffer,{
      onName:(id,name)=>name?shown.set(id,name):shown.delete(id),onGone:id=>shown.delete(id)})
  }},0)
  const bots=createBots([track],room,{random})
  room.bots=bots
  bots.set(60)
  // Everyone a stand-in has been: a flight that ends begins a new player.
  const players=new Set()
  for(let now=0;now<6000;now+=200){
    room.step(now)
    for(const b of bots.members)if(b.name)players.add(b.id+' '+b.name)
    await settle()
  }
  room.step(6000)
  const named=bots.members.filter(b=>b.name)
  // About NAMED of them, each a name the game itself suggests.
  assert.ok(Math.abs(named.length/60-NAMED)<.2,named.length+' of 60')
  for(const b of named)assert.deepEqual(check(b.name),{name:b.name})
  // Each asked for once, with no key, and shown as anyone's is.
  assert.ok(players.size>named.length)
  assert.equal(asked.length,players.size)
  assert.ok(asked.every(([,k])=>k===null))
  assert.deepEqual([...shown].sort((p,q)=>p[0]-q[0]),named.map(b=>[b.id,b.name]).sort((p,q)=>p[0]-q[0]))
  assert.equal(room.names,named.length)
  // Taken away, their names go with them.
  bots.set(0)
  room.step(6200)
  assert.equal(room.names,0)
  assert.equal(shown.size,0)
})
