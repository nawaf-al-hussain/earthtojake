import test from 'node:test'
import assert from 'node:assert/strict'
import {race} from '../worker/race.js'
import {live} from '../worker/live.js'

test('when the database refuses, the page gets 503 and the log the database\'s own words, cut short',async t=>{
  const said=t.mock.method(console,'error',()=>{})
  const refused=()=>{throw Error('D1 DB is overloaded. '+'x'.repeat(300))}
  const db={prepare:refused,batch:refused}
  const ask=path=>new Request('https://swing.test'+path)
  assert.equal((await race(ask('/race/board?route=loop-15-p2.5'),{PLAY:db},Date.now(),null)).status,503)
  assert.equal((await live(ask('/play/live'),db,Date.now(),null)).status,503)
  assert.deepEqual(said.mock.calls.map(c=>c.arguments.slice(0,2)),[['database','race'],['database','live']])
  for(const c of said.mock.calls){
    assert.match(c.arguments[2],/^D1 DB is overloaded/)
    assert.equal(c.arguments[2].length,160)
  }
})
