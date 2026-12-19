// The route a page asks before it joins the crowd (worker/crowd.js).
import test from 'node:test'
import assert from 'node:assert/strict'
import {crowd} from '../worker/crowd.js'

const ask=(env,headers={})=>{
  const url=new URL('https://game.example/crowd?city=manhattan')
  return crowd(new Request(url,{headers}),env,url)
}

test('asked plainly, the route says whether there is a crowd, and never an error',async()=>{
  for(const [env,answer] of [[{},'off'],[{CROWD:'on'},'off'],[{CROWD_ROOM:{}},'on'],[{CROWD_ROOM:{},CROWD:'on'},'on'],
    [{CROWD_ROOM:{},CROWD:'off'},'off']]){
    const response=await ask(env)
    assert.equal(response.status,200)
    assert.equal(await response.text(),answer)
    assert.equal(response.headers.get('Cache-Control'),'no-store')
  }
})

test('a socket from another site is refused before any room is asked',async()=>{
  let asked=0
  const env={CROWD_ROOM:{idFromName(){asked++},get(){asked++}}}
  const response=await ask(env,{Upgrade:'websocket',Origin:'https://elsewhere.example'})
  assert.equal(response.status,403)
  assert.equal(asked,0)
})

test('a full room answers 503 and the next is asked',async()=>{
  const names=[]
  const env={CROWD_ROOM:{idFromName:name=>name,get:name=>({async fetch(){
    names.push(name)
    return new Response(null,{status:name==='manhattan-2'?200:503})
  }})}}
  const response=await ask(env,{Upgrade:'websocket',Origin:'https://game.example'})
  assert.equal(response.status,200)
  assert.deepEqual(names,['manhattan-0','manhattan-1','manhattan-2'])
})
