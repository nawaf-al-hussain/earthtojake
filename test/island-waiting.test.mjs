import test from 'node:test'
import assert from 'node:assert/strict'
import {pool} from '../src/island/pool.js'
import {gate} from '../src/gate.js'

// Workers the test answers by hand: each keeps the messages it was sent.
function crew() {
  const made = []
  const make = () => {
    const w = {sent:[],postMessage(m) { this.sent.push(m) },terminate() {}}
    made.push(w)
    return w
  }
  // The worker's answer to its last job.
  const answer = (w,data) => w.onmessage({data:{id:w.sent.at(-1).id,...data}})
  return {made,make,answer}
}
const jobs = w => w.sent.map(m => m.n)

test('a worker whose answers wait under the bound takes its jobs as it always did',async () => {
  const {made,make,answer} = crew()
  const shop = pool(1,1,make), room = gate(100), came = []
  for (const n of [1,2,3]) shop.run({n},{gate:room}).then(d => came.push(d))
  answer(made[0],{bytes:30})
  assert.deepEqual(jobs(made[0]),[1,2],'the job after, in the same turn')
  assert.equal(room.held,60,'the answer that waits, and one as large for the job on its way')
  answer(made[0],{bytes:20})
  assert.deepEqual(jobs(made[0]),[1,2,3])
  assert.equal(room.held,73,'the second answer as itself; the third as the first, less a quarter')
  await Promise.resolve()
  assert.equal(came.length,2)
  assert.equal(typeof came[0].spent,'function','each says how to give its bytes back')
  came[0].spent()
  came[0].spent()
  assert.equal(room.held,43,'once')
})

test('a job there is no room for stays in the queue, and its worker takes the one after it',async () => {
  const {made,make,answer} = crew()
  const shop = pool(2,2,make), room = gate(100), came = []
  for (const n of [1,2,3,4]) shop.run({n},{gate:room,priority:() => n}).then(d => came.push(d))
  let plain = false
  shop.run({n:9},{priority:() => 9}).then(() => { plain = true })
  assert.deepEqual([jobs(made[0]),jobs(made[1])],[[1],[9]],'none has said how large they are: one at a time, and the job asked with no gate meanwhile, though less pressing')
  answer(made[0],{bytes:40})
  assert.deepEqual(jobs(made[0]),[1,2])
  answer(made[1],{})
  await Promise.resolve()
  assert.equal(plain,true)
  assert.deepEqual(jobs(made[1]),[9],'120 would pass the bound: this worker waits for no answer, it has no job')
  assert.deepEqual(came.map(d => d.bytes),[40])
  assert.equal(room.held,80)
  assert.equal(room.waiting,0,'nothing waits in the gate itself')
  assert.equal(shop.idle,false)
  assert.equal(shop.pending(),3)
  assert.equal(shop.retire(),false,'workers are not let go with jobs in the queue')
  // Bytes come back: the most pressing job that waited goes to the worker that is free.
  came[0].spent()
  assert.deepEqual(jobs(made[1]),[9,3])
  assert.equal(room.held,80,'two on their way')
  answer(made[0],{bytes:10})
  assert.equal(room.held,80,'10 that wait, 40 and 30 on their way')
  assert.deepEqual([jobs(made[0]),jobs(made[1])],[[1,2,4],[9,3]])
})

test('each kind of job is counted as its own were, and a kind none has come of yet is built one job at a time',async () => {
  const {made,make,answer} = crew()
  const shop = pool(3,3,make), room = gate(100), failed = []
  for (const [n,like] of [[1,'small'],[2,'small'],[3,'large'],[4,'large']]) shop.run({n},{gate:room,like,priority:() => n})
  assert.deepEqual(made.map(jobs),[[1],[3],[]])
  answer(made[0],{bytes:10})
  assert.deepEqual(made.map(jobs),[[1,2],[3],[]])
  answer(made[1],{bytes:60})
  assert.equal(room.held,80)
  assert.deepEqual(made.map(jobs),[[1,2],[3],[]],'a fourth of 60 would pass the bound')
  shop.run({n:5},{gate:room,like:'small',priority:() => 5})
  assert.deepEqual(made.map(jobs),[[1,2],[3,5],[]],'one of 10 does not')
  // The first of a kind fails: the one after it is as blind, and as alone.
  for (const n of [6,7,8]) shop.run({n},{gate:room,like:'other',priority:() => n}).catch(error => failed.push(n))
  assert.deepEqual(jobs(made[2]),[6])
  answer(made[2],{error:'no such tile'})
  assert.deepEqual(jobs(made[2]),[6,7])
  assert.equal(room.held,90,'nothing for either of them')
  await Promise.resolve()
  await Promise.resolve()
  assert.deepEqual(failed,[6])
})

test('jobs that wait for room in one gate are no bar to those asked with another, or with one inside it',async () => {
  const {made,make,answer} = crew()
  const shop = pool(1,1,make), all = gate(100), first = gate(50,all), came = {}
  const ask = (n,gate) => shop.run({n},{gate,priority:() => n}).then(d => { came[n] = d })
  ask(1,all); ask(2,all); ask(3,all)
  answer(made[0],{bytes:90})
  assert.deepEqual(jobs(made[0]),[1],'the outer one is full')
  // As a base tile asked again while its neighbours' richer layers wait for frames that have not begun.
  ask(4,first); ask(5,first)
  assert.deepEqual(jobs(made[0]),[1,4])
  answer(made[0],{bytes:30})
  assert.deepEqual([first.held,all.held],[30,120],'counted in both')
  assert.deepEqual(jobs(made[0]),[1,4],'60 would pass its own bound')
  await Promise.resolve()
  came[4].spent()
  assert.deepEqual(jobs(made[0]),[1,4,5])
  assert.deepEqual([first.held,all.held],[30,120])
  answer(made[0],{bytes:5})
  await Promise.resolve()
  came[5].spent()
  came[1].spent()
  assert.deepEqual([first.held,all.held],[0,90],'the second of the outer is on its way, counted as the first')
  assert.deepEqual(jobs(made[0]),[1,4,5,2])
})

test('a job kept for one worker is not left behind jobs that wait for room',() => {
  const {made,make,answer} = crew()
  const shop = pool(1,1,make), room = gate(100)
  for (const n of [1,2,3]) shop.run({n},{gate:room,priority:() => n})
  shop.run({n:7},{pin:0,priority:() => 7})
  answer(made[0],{bytes:80})
  assert.deepEqual(jobs(made[0]),[1,7],'as a far region asked after the richer layers of every tile')
  answer(made[0],{})
  assert.deepEqual(jobs(made[0]),[1,7],'with only those left, it has no job')
  assert.equal(shop.pending(),2)
})

test('an answer larger than the bound is let in alone, and one with no bytes or no gate is not counted',async () => {
  const {made,make,answer} = crew()
  const shop = pool(1,1,make), room = gate(100), came = []
  shop.run({n:1},{gate:room,priority:() => 1}).then(d => came.push(d))
  shop.run({n:2},{gate:room,priority:() => 2}).then(d => came.push(d))
  shop.run({n:3},{priority:() => 3}).then(d => came.push(d))
  shop.run({n:4},{gate:room,priority:() => 4}).catch(error => came.push(error))
  answer(made[0],{bytes:300})
  assert.equal(room.held,300)
  assert.deepEqual(jobs(made[0]),[1,3],'the second waits until nothing is held')
  answer(made[0],{bytes:50})
  await Promise.resolve()
  assert.deepEqual(came.map(d => typeof d.spent),['function','undefined'],'asked with no gate')
  assert.equal(room.held,300)
  came[0].spent()
  assert.deepEqual(jobs(made[0]),[1,3,2],'alone')
  answer(made[0],{})
  assert.deepEqual(jobs(made[0]),[1,3,2,4],'an answer with no bytes holds nothing')
  assert.equal(room.held,225,'the fourth, on its way')
  answer(made[0],{error:'no such tile',bytes:50})
  await Promise.resolve()
  await Promise.resolve()
  assert.equal(room.held,0,'nor does a failure')
  assert.deepEqual(came.map(d => typeof d.spent),['function','undefined','undefined','undefined'])
  assert.match(came[3].message,/no such tile/)
})

test('what a job on its way was counted as is given back if its worker fails, or the pool is closed',async () => {
  const {made,make,answer} = crew()
  const shop = pool(1,1,make), room = gate(100), failed = []
  const first = shop.run({n:1},{gate:room})
  for (const n of [2,3,4]) shop.run({n},{gate:room}).catch(error => failed.push(n+' '+error.message))
  answer(made[0],{bytes:40})
  assert.equal(room.held,80)
  made[0].onerror({message:'out of memory'})
  assert.equal(room.held,80,'the second given back, the third on its way')
  assert.deepEqual(jobs(made[0]),[1,2,3])
  // One let go while it waits in the queue was never counted.
  shop.drop(m => m.n === 4)
  assert.equal(room.held,80)
  shop.close()
  assert.equal(room.held,40,'the first answer alone: whoever asked still holds it')
  const {spent} = await first
  spent()
  assert.equal(room.held,0)
  await Promise.resolve()
  assert.deepEqual(failed,['2 out of memory','4 dropped','3 closed'])
  // Closed, the pool is told no more of the gate.
  room.take(10)
  room.done(10)
  assert.deepEqual(jobs(made[0]),[1,2,3])
})

test('room made by anyone who holds some of a gate sets the queue going again',() => {
  const {made,make} = crew()
  const shop = pool(1,1,make), room = gate(100)
  room.take(130)
  shop.run({n:1},{gate:room})
  shop.run({n:2})
  assert.deepEqual(jobs(made[0]),[2],'more than the bound is held: room for nothing, however small')
  made[0].onmessage({data:{id:made[0].sent[0].id}})
  assert.deepEqual(jobs(made[0]),[2])
  room.done(60)
  assert.deepEqual(jobs(made[0]),[2,1])
})
