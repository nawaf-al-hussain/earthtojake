// Losing the graphics context, checked against the shipped client: lost as it
// is made, the way iPads and iPhones hand it out after a GPU error, lost later
// in the load, and lost in play. Run after vite build --mode test.
// node test/context.mjs [--webkit]   (--webkit needs npx playwright install webkit)
import assert from 'node:assert/strict'
import {existsSync,mkdirSync,readdirSync} from 'node:fs'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {chromium,webkit} from 'playwright-core'
import {serve} from '../scripts/serve.mjs'
import {encode} from '../src/game/courses/code.js'

const safari=process.argv.includes('--webkit')
const shots=fileURLToPath(new URL('../out/shots/context',import.meta.url))
mkdirSync(shots,{recursive:true})
const cache=join(homedir(),'.cache/ms-playwright')
const executablePath=safari?process.env.WEBKIT||undefined:process.env.CHROME||(existsSync(cache)&&readdirSync(cache)
  .filter(n=>n.startsWith('chromium_headless_shell-')).sort().reverse()
  .map(n=>join(cache,n,'chrome-headless-shell-linux64/chrome-headless-shell')).find(existsSync))||undefined
const browser=safari?await webkit.launch({executablePath}):await chromium.launch({executablePath,
  args:['--use-angle=swiftshader','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--enable-webgl']})
const server=await serve('test',0)
const root='http://127.0.0.1:'+server.address().port+'/'

// Every WebGL 2 context the page makes is noted, and those the rule names are
// lost before the page can use them.
function lossy(rule){
  // Two minutes pass in four seconds.
  const later=window.setTimeout
  if(rule==='blocked')window.setTimeout=(run,ms,...rest)=>later(run,ms>60e3?4000:ms,...rest)
  const asks=window.asks=[],seen=new WeakSet(),get=HTMLCanvasElement.prototype.getContext
  HTMLCanvasElement.prototype.getContext=function(type,options){
    const gl=get.apply(this,arguments)
    if(type!=='webgl2'||!gl||seen.has(this))return gl
    if(rule==='blocked'&&!sessionStorage.getItem('over')){
      this.dispatchEvent(new WebGLContextEvent('webglcontextcreationerror',{statusMessage:'Web page caused context loss and was blocked'}))
      return null
    }
    seen.add(this)
    const power=options?.powerPreference
    asks.push(power)
    window.ext=gl.getExtension('WEBGL_lose_context')
    if(rule==='all'||rule==='high'&&power==='high-performance'||rule==='refused'&&power==='high-performance'||rule==='first two'&&asks.length<3)window.ext.loseContext()
    // Handed out alive, and lost at its first work.
    else if(rule==='refused')later(()=>this.getContext('webgl2').getExtension('WEBGL_lose_context').loseContext(),20)
    return gl
  }
}

// An iPad: a coarse pointer and a tablet's screen.
async function visit(rule,check){
  const context=await browser.newContext({viewport:{width:1024,height:768},screen:{width:1024,height:768},hasTouch:true,
    ...safari?{}:{isMobile:true}})
  const page=await context.newPage(),loads=[]
  page.on('framenavigated',frame=>{if(frame===page.mainFrame())loads.push(Date.now())})
  await page.addInitScript(lossy,rule)
  const started=Date.now()
  await page.goto(root)
  const ready=()=>page.waitForSelector('#dawn.ready',{state:'attached',timeout:300e3})
  const error=()=>page.waitForSelector('#dawn.error',{state:'attached',timeout:60e3})
  const state=()=>page.evaluate(()=>({asks:window.asks,canvases:document.querySelectorAll('canvas#scene').length,
    label:document.getElementById('scene').getAttribute('aria-label')?.length>0,
    lost:document.getElementById('scene').getContext('webgl2')?.isContextLost(),
    error:document.getElementById('dawn').classList.contains('error'),
    button:!document.querySelector('#dawn button').hidden,
    covered:!document.getElementById('dawn').classList.contains('ready'),
    message:document.getElementById('dawn-message').textContent,
    width:document.getElementById('scene').width}))
  try{await check({page,loads,ready,error,state})}
  catch(failure){await page.screenshot({path:join(shots,rule.replace(' ','-')+'-failed.png')}).catch(()=>{});throw failure}
  await page.screenshot({path:join(shots,rule.replace(' ','-')+'.png')})
  console.log('ok',rule,((Date.now()-started)/1000).toFixed(1)+' s')
  await context.close()
}

try{
  // Nothing wrong: one context, asked for as always.
  await visit('none',async({ready,state,loads})=>{
    await ready()
    const s=await state()
    assert.deepEqual(s.asks,['high-performance'])
    assert(!s.error&&!s.lost&&s.canvases===1)
    assert.equal(loads.length,1)
  })
  // Every high-performance context starts lost: the player is in the game
  // without an error or a reload.
  await visit('high',async({page,ready,state,loads})=>{
    await ready()
    const s=await state()
    assert.deepEqual(s.asks,['high-performance','default'])
    assert(!s.error&&!s.lost&&!s.button&&s.canvases===1&&s.label)
    assert(s.width>300,'The fresh canvas is drawn at its own size')
    assert.equal(loads.length,1)
    // The fresh canvas is the one the controls listen to.
    await page.locator('#scene').dispatchEvent('pointerdown',{pointerId:1,pointerType:'touch',clientX:700,clientY:400})
  })
  // A browser still restarting its GPU process: the third try, after a pause.
  await visit('first two',async({ready,state,loads})=>{
    await ready()
    const s=await state()
    assert.deepEqual(s.asks,['high-performance','default','high-performance'])
    assert(!s.error&&!s.lost)
    assert.equal(loads.length,1)
  })
  // No context lives: a bounded number of tries, then the error and its
  // button, with no reload of the page's own.
  await visit('all',async({page,error,state,loads})=>{
    await error()
    await page.waitForTimeout(6000)
    const s=await state()
    assert.equal(s.asks.length,4)
    assert.match(s.message,/Close the browser completely, then open it again\.$/)
    assert(s.error&&s.button&&s.canvases===1)
    assert.equal(loads.length,1)
  })
  // The second connection is lost at its first work: passed over before the
  // city is built on it, and the same word at once.
  await visit('refused',async({page,error,state,loads})=>{
    await error()
    const s=await state()
    assert.deepEqual(s.asks,['high-performance','default','high-performance','default'])
    assert.match(s.message,/Close the browser completely, then open it again\.$/)
    await page.waitForTimeout(3000)
    assert((await state()).button)
    assert.equal(loads.length,1)
  })
  // Lost once the load is under way: word of a new start, the button if the
  // browser takes its time, and one reload when it hands the context back. A
  // second loss waits for the button.
  const lost=page=>page.evaluate(()=>new Promise(done=>{
    document.getElementById('scene').addEventListener('webglcontextlost',()=>setTimeout(done,100))
    window.ext.loseContext()
  }))
  await visit('later',async({page,error,state,loads})=>{
    const lose=async()=>{
      await page.waitForFunction(()=>window.asks?.length&&+document.getElementById('dawn-progress').getAttribute('aria-valuenow')>=10,null,{timeout:120e3})
      await lost(page)
    }
    const restore=()=>page.evaluate(()=>window.ext.restoreContext())
    await lose()
    const first=await state()
    assert(!first.error&&!first.button&&/^Restarting the graphics\.$/.test(first.message))
    await error()
    assert((await state()).button)
    const reloaded=page.waitForEvent('load',{timeout:60e3})
    await restore()
    await reloaded
    assert.equal(loads.length,2)
    await lose()
    assert((await state()).button,'The button at once')
    await restore()
    await page.waitForTimeout(5000)
    assert.equal(loads.length,2,'No reload loop')
    assert((await state()).button)
  })
  // Lost in play, during a run: the page says the run is over, waits until it
  // is in sight, loads again by itself and the game comes back, from the
  // summit. A tab that has lost too many lately waits for the button.
  const sight=(page,hidden)=>page.evaluate(hidden=>{
    Object.defineProperty(document,'hidden',{configurable:true,get:()=>hidden})
    document.dispatchEvent(new Event('visibilitychange'))
  },hidden)
  await visit('play',async({page,ready,state,loads})=>{
    const lose=async()=>{await lost(page);return state()}
    const restore=()=>page.evaluate(()=>window.ext.restoreContext())
    await ready()
    await page.keyboard.down('KeyW')
    await page.waitForTimeout(4000)
    const first=await lose()
    console.log('  '+first.message)
    assert(first.covered&&!first.error&&!first.button)
    assert(/^Restarting the graphics\. Your run has ended\.$/.test(first.message))
    await page.screenshot({path:join(shots,'play-lost.png')})
    await sight(page,true)
    await restore()
    await page.waitForTimeout(7000)
    assert.equal(loads.length,1,'Out of sight, it waits')
    const reloaded=page.waitForEvent('load',{timeout:60e3}),began=Date.now()
    await sight(page,false)
    await reloaded
    await page.keyboard.up('KeyW')
    await page.waitForFunction(()=>/^Graphics restarted\. Your run has ended\.$/.test(document.getElementById('dawn-message').textContent),null,{timeout:30e3})
    await page.screenshot({path:join(shots,'play-loading.png')})
    await ready()
    console.log('  back after '+((Date.now()-began)/1000).toFixed(1)+' s')
    const back=await state()
    assert(!back.error&&!back.lost&&!back.covered)
    assert.equal(loads.length,2)
    await page.evaluate(()=>sessionStorage.setItem('swing-lost',JSON.stringify({at:[3,2,1].map(s=>Date.now()-s*1000),run:false})))
    const last=await lose()
    assert(last.error&&last.button)
    await restore()
    await page.waitForTimeout(5000)
    assert.equal(loads.length,2,'No reload loop')
  })
  // Lost in the course maker: back in the maker, with the course on its bench.
  await visit('maker',async({page,ready,loads})=>{
    const bench={start:{x:94,y:470,z:294},orbs:[{x:94,y:470,z:240}],orb:true}
    const orbs=()=>page.evaluate(()=>{
      const kept=JSON.parse(localStorage.getItem('swing-course-bench-manhattan'))
      return kept&&[kept.start,...kept.orbs]
    })
    await ready()
    await page.evaluate(bench=>localStorage.setItem('swing-course-bench-manhattan',JSON.stringify(bench)),bench)
    await page.evaluate(()=>document.querySelector('.ink-controls [data-do="maker"]').click())
    await page.locator('.ink-maker').waitFor()
    // One more orb, placed and never published.
    await page.locator('.ink-maker [data-act="place"]').dispatchEvent('click')
    await page.waitForTimeout(1500)
    const before=await orbs()
    console.log('  '+before.length+' orbs on the bench')
    await lost(page)
    const reloaded=page.waitForEvent('load',{timeout:60e3})
    await page.evaluate(()=>window.ext.restoreContext())
    await reloaded
    await ready()
    await page.locator('.ink-maker').waitFor({timeout:60e3})
    assert.deepEqual(await orbs(),before)
    assert.equal(loads.length,2)
  })
  // Lost on a course from a link: back at that course's start.
  await visit('course',async({page,ready,loads})=>{
    const code=encode({city:'manhattan',start:{x:94,y:470,z:294},orbs:[{x:94,y:440,z:200}]})
    const there=()=>page.waitForFunction(()=>/^#c=1m\./.test(location.hash)&&document.querySelector('.ink-controls [data-do="leaveCourse"]')?.hidden===false,null,{timeout:60e3})
    await page.goto(root+'?link#c='+code)
    await ready()
    await there()
    const before=loads.length
    await lost(page)
    const reloaded=page.waitForEvent('load',{timeout:60e3})
    await page.evaluate(()=>window.ext.restoreContext())
    await reloaded
    await ready()
    await there()
    assert.equal(loads.length,before+1)
    assert(await page.locator('.ink-maker').isHidden().catch(()=>true),'Not in the maker')
  })
  // Chrome keeps contexts from a site for two minutes after its second loss:
  // the page says so and loads again by itself after them, here at once, as
  // far as the tab's one count of such reloads allows.
  if(!safari)await visit('blocked',async({page,error,ready,state,loads})=>{
    await error()
    const first=await state()
    assert.match(first.message,/paused the graphics for two minutes\. The game starts again by itself\.$/)
    assert(first.button)
    // This tab has reloaded by itself once lately: one is left.
    await page.evaluate(()=>sessionStorage.setItem('swing-lost',JSON.stringify({at:[Date.now()],own:[Date.now()]})))
    await page.waitForEvent('load',{timeout:30e3})
    await error()
    assert.match((await state()).message,/two minutes\. Try again after that\.$/)
    await page.waitForTimeout(6000)
    assert.equal(loads.length,2,'No reload loop')
    // The two minutes are over: the button opens the game.
    await page.evaluate(()=>sessionStorage.setItem('over','1'))
    await page.locator('#dawn button').click()
    await ready()
    assert(!(await state()).error)
  })
  console.log('All context checks passed')
}finally{
  server.close()
  await browser.close()
}
