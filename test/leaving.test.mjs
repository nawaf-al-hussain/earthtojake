// The browser test lets pass only the aborts its own goto and close cause.
import test from 'node:test'
import assert from 'node:assert/strict'
import {EventEmitter} from 'node:events'
import {leaving} from './leaving.mjs'

// A page as the browser test sees it: requests made and failed, and the
// main frame's navigations. Its goto runs `before` while the old page still
// stands, then commits the new one and runs `after`, then loads.
function setup(){
  const page=new EventEmitter(),frame={},failures=[]
  let before=()=>{},after=()=>{}
  page.mainFrame=()=>frame
  page.goto=async url=>{
    request(url)
    await before()
    page.emit('framenavigated',frame)
    await after()
    return {ok:()=>true}
  }
  page.close=async()=>{}
  const request=path=>{
    const r={url:()=>new URL(path,'http://127.0.0.1/').href,failure:()=>r.error&&{errorText:r.error}}
    page.emit('request',r)
    return r
  }
  const abort=(r,error='net::ERR_ABORTED')=>{r.error=error;page.emit('requestfailed',r)}
  const nav=leaving(page,problem=>failures.push(problem))
  return {page,nav,request,abort,failures,on:hooks=>({before=()=>{},after=()=>{}}=hooks)}
}

test('what a page has in flight when the test goes elsewhere is the test\'s abort',async()=>{
  const {nav,request,abort,failures,on}=setup()
  await nav.goto('/')
  const board=request('/race/board?route=x'),live=request('/play/live')
  // The old page asks once more after the test set off: still the old page's.
  let late
  on({before:()=>{late=request('/play/live')},after:()=>{abort(board);abort(late)}})
  await nav.goto('/')
  abort(live)
  assert.deepEqual(failures,[])
})

test('what a page has in flight when the test closes it is the test\'s abort',async()=>{
  const {nav,request,abort,failures}=setup()
  await nav.goto('/')
  const live=request('/play/live')
  await nav.close()
  abort(live)
  assert.deepEqual(failures,[])
})

test('every other failed request still fails',async()=>{
  const {page,nav,request,abort,failures,on}=setup()
  await nav.goto('/')
  // Aborted by the page itself, the test still on it.
  abort(request('/play/live'))
  // A request that fails another way, even on a page the test left.
  const block=request('/scene/abc-1')
  // Made by the next page as soon as it stands, while it loads, and
  // aborted.
  on({after:()=>abort(request('/race/board?city=sunset'))})
  await nav.goto('/')
  abort(block,'net::ERR_FAILED')
  // A reload of the page's own: what the old page had in flight.
  const own=request('/race/board?route=y')
  page.emit('framenavigated',page.mainFrame())
  abort(own)
  // Closed by the test, but failing another way.
  const last=request('/play/live')
  await nav.close()
  abort(last,'net::ERR_CONNECTION_RESET')
  assert.deepEqual(failures,['/play/live net::ERR_ABORTED','/race/board net::ERR_ABORTED',
    '/scene/abc-1 net::ERR_FAILED','/race/board net::ERR_ABORTED','/play/live net::ERR_CONNECTION_RESET'])
})
