// The name a player may show the others in the city: what the leaderboard
// would show for them now, asked of the database by the room.
import test from 'node:test'
import assert from 'node:assert/strict'
import {shown,digest} from '../worker/race.js'
import {verifier} from '../worker/crowd.js'
import {createRoom} from '../src/crowd/room.js'
import {encodeName,readDown} from '../src/crowd/wire.js'
import {version} from '../src/game/routes/course.js'
import {database} from './d1.mjs'

const uuid=()=>crypto.randomUUID()
const noon=Date.UTC(2026,11,12,12)/1000
function site(){
  const {db,sql}=database()
  const add=async (id,name,hidden=0)=>sql.prepare(`INSERT INTO race_times (route,board,player_id,name,time_cs,splits,input_type,run,hidden,set_at,changed_at)
    VALUES (?,'all',?,?,5000,'[]','touch','r',?,?,?)`).run(version,await digest(id),name,hidden,noon,noon)
  return {db,sql,add}
}

test('a name is shown as the board would take it, tidied',async()=>{
  const {db,add}=site()
  const a=uuid()
  // A browser the board has never seen may show a name that passes.
  assert.equal(await shown(db,'Swift Heron',a),'Swift Heron')
  assert.equal(await shown(db,'  Sky   Heron ',a),'Sky Heron')
  assert.equal(await shown(db,'Zoë-B',a),'Zoe-B')
  // So may one with times on the board.
  await add(a,'Swift Heron')
  assert.equal(await shown(db,'Swift Heron',a),'Swift Heron')
  // What the board refuses outright is no name.
  for(const bad of ['ab','thisnameistoolong','<b>x</b>','www site','名前です',null,undefined,{}])
    assert.equal(await shown(db,bad,a),null,String(bad))
  // Nor is anything shown without the browser's key, as the board holds it.
  for(const bad of [null,undefined,'','not-a-key',a.slice(1),a.toUpperCase()+'0',{}])
    assert.equal(await shown(db,'Swift Heron',bad),null,String(bad))
})

test('a banned name in any spelling, a banned browser and a hidden one show no name',async()=>{
  const {db,sql,add}=site()
  const a=uuid(),b=uuid(),c=uuid()
  sql.exec("INSERT INTO race_bans (entry) VALUES ('mallory')")
  for(const name of ['Mallory','M_al-lo ry','MALLORY','M4llory','Ma11ory'])assert.equal(await shown(db,name,a),null,name)
  assert.equal(await shown(db,'Rook',a),'Rook')
  // A banned browser, whatever it calls itself.
  sql.prepare('INSERT INTO race_bans (entry) VALUES (?)').run(await digest(b))
  assert.equal(await shown(db,'Rook',b),null)
  assert.equal(await shown(db,'Innocent',b),null)
  // A browser whose times were hidden stays unseen under a new name.
  await add(c,'Wren',1)
  assert.equal(await shown(db,'Wren',c),null)
  assert.equal(await shown(db,'Innocent',c),null)
  assert.equal(await shown(db,'Wren',a),'Wren')
})

test('a reserved name is shown only for the player listed for it',async()=>{
  const {db,sql}=site()
  const listed=uuid(),other=uuid()
  sql.prepare('INSERT INTO race_owners (player_id,name) VALUES (?,?)').run(await digest(listed),'admin')
  assert.equal(await shown(db,'Admin',listed),'Admin')
  assert.equal(await shown(db,'a d-m_i n',listed),'a d-m_i n')
  assert.equal(await shown(db,'Admin',other),null)
  // Only the one it is listed for.
  assert.equal(await shown(db,'Official',listed),null)
  // Without the table no one is listed.
  sql.exec('DROP TABLE race_owners')
  assert.equal(await shown(db,'Admin',listed),null)
  assert.equal(await shown(db,'Rook',listed),'Rook')
})

test('the room\'s check reads little, by key, and a database out of reach shows no name',async()=>{
  const {db,sql}=site()
  const a=uuid()
  // Each read goes through an index: never a whole table.
  const plans=[]
  const spied={prepare(query,args){
    const statement=db.prepare(query,args)
    return {...statement,bind(...values){
      plans.push(sql.prepare('EXPLAIN QUERY PLAN '+query).all(...values).map(r=>r.detail).join('; '))
      return db.prepare(query,values)
    }}
  }}
  assert.equal(await shown(spied,'Admin',a),null)
  assert.equal(plans.length,3)
  for(const plan of plans){
    assert.match(plan,/SEARCH/)
    assert.doesNotMatch(plan,/SCAN/)
  }
  // The Worker's check for a room: the database's answer, and no name
  // where there is no database.
  assert.equal(await verifier({PLAY:db})('Rook',a),'Rook')
  assert.equal(await verifier({})('Rook',a),null)
  // A database that fails: the room shows no name, and goes on.
  const down={prepare(){throw new Error('D1_ERROR')}}
  await assert.rejects(shown(down,'Rook',a))
  // Each check's end, however long its hash takes.
  let ended=0
  const counted=check=>(name,key)=>check(name,key).finally(()=>ended++)
  const until=async n=>{
    for(let i=0;i<2000&&ended<n;i++)await new Promise(resolve=>setTimeout(resolve,2))
    await new Promise(resolve=>setTimeout(resolve,2))
  }
  const room=createRoom({verify:counted(verifier({PLAY:down}))})
  const names=[]
  const one=room.join({send(){}},0)
  room.join({send(m){readDown(new Uint8Array(m).buffer,{onName:(id,name)=>names.push([id,name])})}},0)
  assert.ok(room.receive(one,new Uint8Array(encodeName('Rook',a)),0))
  await until(1)
  assert.equal(ended,1)
  room.step(200)
  assert.deepEqual(names,[])
  assert.equal(room.names,0)
  // The same room with the database back shows it.
  const well=createRoom({verify:counted(verifier({PLAY:db}))})
  const seen=[]
  const two=well.join({send(){}},0)
  well.join({send(m){readDown(new Uint8Array(m).buffer,{onName:(id,name)=>seen.push([id,name])})}},0)
  assert.ok(well.receive(two,new Uint8Array(encodeName('Rook',a)),0))
  await until(2)
  well.step(200)
  assert.deepEqual(seen,[[two.id,'Rook']])
})
