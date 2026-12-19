import test from 'node:test'
import assert from 'node:assert/strict'
import {openContext,works,tries,limit} from '../src/render/open.js'

// A browser in which alive(power,asked) says whether a new context lives.
// A canvas has one context for good, as in a real one.
// works(power,asked) says whether one that lives also does its first work.
function browser(alive,works=()=>true){
  const asks=[],waits=[],canvases=[],tested=[]
  let clock=0
  const canvas=()=>{
    const c={context:undefined,getContext(){return c.context??null}}
    canvases.push(c)
    return c
  }
  const make=(c,power)=>{
    asks.push(power)
    const state=alive(power,asks.length,ms=>{clock+=ms})
    if(state===null)throw new Error('Error creating WebGL context.')
    c.context??={isContextLost:()=>!state}
    if(!state)throw new TypeError('null is not an object')
    return {domElement:c}
  }
  const run=()=>openContext(canvas(),make,canvas,
    {now:()=>clock,sleep:async ms=>{waits.push(ms);clock+=ms},test:async c=>{
      const power=asks.at(-1),live=works(power,asks.length)
      tested.push(power)
      if(!live)c.context.isContextLost=()=>true
      return live
    }})
  return {asks,waits,canvases,tested,run}
}

test('a live context is taken as it comes, with no wait and no second canvas',async()=>{
  const b=browser(()=>true)
  const {renderer,tried}=await b.run()
  assert.equal(tried,1)
  assert.equal(renderer.domElement,b.canvases[0])
  assert.deepEqual([b.asks,b.waits,b.canvases.length,b.tested],[['high-performance'],[],1,[]])
})

test('when every high-performance context starts lost, the other preference gives one at once',async()=>{
  const b=browser(power=>power==='default')
  const {renderer,tried}=await b.run()
  assert.equal(tried,2)
  assert.equal(renderer.domElement,b.canvases[1],'On a canvas of its own')
  assert.deepEqual(b.waits,[])
})

test('a browser that is restarting its GPU process is given time',async()=>{
  const b=browser((power,asked)=>asked>=3)
  assert.equal((await b.run()).tried,3)
  assert.deepEqual(b.waits,[1000])
})

test('the tries end, and the failure is the last one as it came',async()=>{
  const b=browser(()=>false)
  await assert.rejects(b.run(),/null is not an object/)
  assert.equal(b.asks.length,tries.length)
  assert.equal(b.canvases.length,tries.length,'The last canvas stays in the page')
  assert.ok(b.waits.reduce((a,c)=>a+c,0)<=3000)
})

test('no try starts once the limit has passed',async()=>{
  const b=browser((power,asked,spend)=>{spend(limit+1);return false})
  await assert.rejects(b.run())
  assert.equal(b.asks.length,1)
})

test('a browser without WebGL 2, or any other failure, is not asked again',async()=>{
  const b=browser(()=>null)
  await assert.rejects(b.run(),/Error creating WebGL context/)
  assert.deepEqual([b.asks.length,b.canvases.length],[1,1])
})

test('a later context that fails its first work is passed over, and all failing is a failure',async()=>{
  const some=browser(power=>power==='default',(power,asked)=>asked>2)
  assert.equal((await some.run()).tried,4)
  assert.deepEqual(some.tested,['default','default'])
  const none=browser(power=>power==='default',()=>false)
  await assert.rejects(none.run(),/lost at its first work/)
  assert.equal(none.asks.length,tries.length)
})

test('the first work is waited for, and the canvas keeps its size',async()=>{
  let left=9
  const sizes=[],gl={clear(){},readPixels(){left--},isContextLost:()=>left<=0}
  const canvas={getContext:()=>gl,set width(w){sizes.push(w)},get width(){return sizes.at(-1)??300}}
  assert.equal(await works(canvas,async()=>{}),true)
  assert.deepEqual(sizes,[301,300])
  left=2
  assert.equal(await works(canvas,async()=>{}),false)
})
