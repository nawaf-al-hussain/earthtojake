import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
import {tally,describe,family,corner,corners,unlinked,refusal,stages,families,devices,times,rates,cities,rated,starts,steps,sinces,deeds,stills,busies,views,fixeds,settled,phases,spans,budgets,fills,sides,safaris,side,safari} from '../src/vitals.js'
import {budget,MB} from '../src/budget.js'
import {vitals,sweep} from '../worker/vitals.js'
import {life,key,room,reaches,lasted,beat,recent,helds,bandOf,acts,near,often,marked} from '../src/alive.js'

const origin='https://example.com'
const now=Date.UTC(2026,11,12,8)

function memory(){
  const sql=new DatabaseSync(':memory:')
  sql.exec(readFileSync(new URL('../worker/vitals.sql',import.meta.url),'utf8'))
  const statement=(query,args=[])=>({
    bind:(...next)=>statement(query,next),
    run:()=>sql.prepare(query).run(...args)
  })
  const db={prepare:query=>statement(query),batch:async list=>list.map(s=>s.run())}
  const rows=()=>sql.prepare('SELECT day,device,gpu,kind,detail,n FROM load_counts ORDER BY kind,detail').all()
    .map(r=>({...r}))
  return {db,rows,sql}
}
function post(body,headers={}){
  const text=typeof body==='string'?body:JSON.stringify(body)
  return new Request(origin+'/vitals',{method:'POST',body:text,
    headers:{Origin:origin,'Content-Type':'application/json','Content-Length':String(text.length),...headers}})
}
const page=(events,etc={})=>({version:1,device:'phone',gpu:'adreno',events,...etc})

test('the client sends each stage once, with the load time and failures',async()=>{
  const sent=[]
  let clock=0,on=true
  const report=tally({send:d=>sent.push(d),allowed:()=>on,device:'phone',now:()=>clock})
  report.gpu(null)
  report.stage('page')
  report.stage('page')
  await null
  assert.equal(sent.length,0,'Loading stages wait for the first frame')
  clock=12300
  report.stage('scene')
  report.stage('world')
  report.stage('frame')
  report.stage('nonsense')
  await null
  assert.deepEqual(sent,[{version:1,device:'phone',gpu:'none',
    events:[['stage','page'],['stage','scene'],['stage','world'],['stage','frame'],['time','20']]}])
  report.lost()
  const error=new Error('Failed to fetch https://example.com/scene/0123?token=secret#x at line 3')
  report.error(error)
  report.error(error)
  await null
  assert.deepEqual(sent[1].events.map(e=>e[0]),['lost','error'])
  assert.equal(sent[1].events[0][1],'play')
  assert.match(sent[1].events[1][1],/^[\da-f]{8} Failed to fetch 0123 at line 3$/)
  for(let i=0;i<9;i++)report.error('distinct '+i)
  await null
  assert.equal(sent[2].events.length,3,'At most four different errors a page')
  assert.equal(sent.length,3)
  on=false
  report.stage('input')
  await null
  assert.equal(sent.length,3,'A page that may not report sends nothing')
  // Every value the client can send is one the Worker accepts.
  const {db}=memory()
  for(const packet of sent)assert.equal((await vitals(post(packet),db,now,1)).status,204)
})

test('a page left while loading sends what it reached',async()=>{
  const sent=[]
  const report=tally({send:d=>sent.push(d),now:()=>3000})
  report.gpu({getExtension:()=>null,getParameter:()=>'Mali-G57'})
  report.stage('page')
  report.stage('scene')
  await null
  assert.equal(sent.length,0)
  report.flush()
  assert.deepEqual(sent,[{version:1,device:'desktop',gpu:'mali',events:[['stage','page'],['stage','scene']]}])
  report.flush()
  assert.equal(sent.length,1,'Nothing is sent twice')
  report.stage('world')
  report.stage('frame')
  await null
  assert.deepEqual(sent[1].events,[['stage','world'],['stage','frame'],['time','5']])
})

test('the frame rate of play goes out once, on its own, after half a minute',async()=>{
  const sent=[]
  // Where the load's time went and the corner the card reads at are tested on their own below.
  const report=tally({send:d=>{if(!['took','corner'].includes(d.events[0][0]))sent.push(d)},device:'desktop',city:'manhattan',now:()=>4000})
  report.gpu({getExtension:()=>null,getParameter:()=>'Intel(R) Iris(R) Xe Graphics'})
  report.stage('page')
  report.stage('frame')
  await null
  assert.equal(sent.length,1)
  // 40 frames a second, with a pause and a hidden page in between that are not frames.
  for(let i=0;i<40*(rated-1);i++)report.played(1/40)
  report.played(4.5)
  report.played(0)
  report.played(-1)
  report.played(NaN)
  assert.equal(sent.length,1,'Nothing before half a minute of play')
  for(let i=0;i<41;i++)report.played(1/40)
  assert.deepEqual(sent[1],{version:1,device:'desktop',gpu:'intel',events:[['rate','manhattan 40']]})
  assert.deepEqual(sent[2].events,[['busy','manhattan 40 0']],'No time given: none counted')
  sent.pop()
  for(let i=0;i<4000;i++)report.played(1/60)
  report.flush()
  assert.equal(sent.length,2,'Once a page')
  const {db,rows}=memory()
  assert.equal((await vitals(post(sent[1]),db,now,1)).status,204)
  assert.deepEqual(rows().map(r=>[r.device,r.gpu,r.kind,r.detail,r.n]),[['desktop','intel','rate','manhattan 40',1]])
})

test('the rate falls in the band below it, for each city, and never without one',()=>{
  const band=(fps,city='sunset')=>{
    const sent=[]
    const report=tally({send:d=>sent.push(d),city})
    for(let t=0;t<=rated+1;t+=1/fps)report.played(1/fps)
    return sent[0]?.events[0][1]
  }
  assert.equal(band(59.9),'sunset 55')
  assert.equal(band(60),'sunset 55')
  assert.equal(band(31),'sunset 30')
  assert.equal(band(20.01,'manhattan'),'manhattan 20')
  assert.equal(band(19.5,'manhattan'),'manhattan 15')
  assert.equal(band(4),'sunset 0')
  assert.equal(band(30,null),undefined)
  assert.equal(band(30,'paris'),undefined)
  const held=[]
  const report=tally({send:d=>held.push(d),allowed:()=>false,city:'sunset'})
  for(let i=0;i<60*(rated+1);i++)report.played(1/60)
  assert.equal(held.length,0,'A page that may not report sends nothing')
})

test('messages lose addresses, queries and non-printable text',()=>{
  assert.match(describe('x'.repeat(200)),/^[\da-f]{8} x{80}$/)
  assert.match(describe(null),/^[\da-f]{8} unknown$/)
  assert.match(describe({message:'café \n blob:https://example.com/9a-b?k=v failed'}),/^[\da-f]{8} caf 9a-b failed$/)
  assert.match(describe('GET /scene/abc?player=42#top failed'),/^[\da-f]{8} GET \/scene\/abc failed$/)
  assert.notEqual(describe('a').slice(0,8),describe('b').slice(0,8))
  assert.equal(describe('a'),describe('a'))
})

test('the reason for no WebGL reduces to a fixed word, without the card it may name',()=>{
  assert.equal(refusal('Web page caused context loss and was blocked'),'blocked')
  assert.equal(refusal('disabled by enterprise policy or commandline switch'),'disabled')
  assert.equal(refusal('WebGL is currently disabled.'),'disabled')
  assert.equal(refusal('Could not create a WebGL context, VENDOR = 0x8086, DEVICE = 0x0102, GL_RENDERER = Some Card, '+
    'ErrorMessage = BindToCurrentSequence failed: .'),'driver')
  assert.equal(refusal('Exhausted GL driver options.'),'driver')
  assert.equal(refusal('Could not create a WebGL context.'),'failed')
  for(const none of ['',null,undefined])assert.equal(refusal(none),'silent')
})

test('GPU names reduce to a family',()=>{
  const gl=name=>({getExtension:()=>({UNMASKED_RENDERER_WEBGL:1}),getParameter:()=>name})
  assert.equal(family(null),'none')
  assert.equal(family(gl('Apple GPU')),'apple')
  assert.equal(family(gl('ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)')),'apple')
  assert.equal(family(gl('Adreno (TM) 740')),'adreno')
  assert.equal(family(gl('Mali-G78 MP14')),'mali')
  assert.equal(family(gl('ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11 vs_5_0 ps_5_0, D3D11)')),'intel')
  assert.equal(family(gl('ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0, D3D11)')),'nvidia')
  assert.equal(family(gl('ANGLE (AMD, AMD Radeon(TM) Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)')),'amd')
  assert.equal(family(gl('ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)')),'software')
  assert.equal(family(gl('Something new')),'other')
  assert.equal(family({getExtension(){throw Error('lost')}}),'other')
})

test('the Worker keeps tallies only',async()=>{
  const {db,rows}=memory()
  const events=[['stage','page'],['stage','scene'],['time','10'],['lost','load'],['error','0123abcd TypeError: x is undefined']]
  for(let i=0;i<3;i++)assert.equal((await vitals(post(page(events)),db,now,1)).status,204)
  assert.equal((await vitals(post(page([['stage','page']],{device:'desktop',gpu:'intel'})),db,now,1)).status,204)
  const all=rows()
  assert.equal(all.length,6)
  assert(all.every(r=>r.day==='2026-12-12'&&Object.keys(r).length===6))
  assert.deepEqual(all.filter(r=>r.detail==='page').map(r=>[r.device,r.gpu,r.n]).sort(),
    [['desktop','intel',1],['phone','adreno',3]])
  assert.equal(all.find(r=>r.kind==='error').n,3)
})

test('the Worker refuses anything else',async()=>{
  const {db,rows}=memory()
  const good=page([['stage','page']])
  const bad=[
    page([]),page([['stage','nowhere']]),page([['time','7']]),page([['lost','later']]),
    page([['error','short']]),page([['error','0123abcd '+'x'.repeat(81)]]),page([['error','0123abcd café']]),
    page([['stage','page','extra']]),page(Array(7).fill(['stage','page'])),
    {...good,device:'watch'},{...good,gpu:'voodoo'},{...good,version:2},{...good,agent:'Mozilla'},
    page([['user','x']]),page('stage'),
    page([['rate','manhattan 12']]),page([['rate','paris 30']]),page([['rate','sunset']]),page([['rate','sunset  30']]),page([['rate','30 sunset']]),
    page([['start','manhattan kept']]),page([['start','manhattan low 30']]),page([['start','paris top 30']]),page([['start','sunset lower 12']]),
    page([['split','view 30']]),
    page([['early','on chosen']]),page([['early','off frame 40']])
  ]
  for(const body of bad)assert.equal((await vitals(post(body),db,now,1)).status,400,JSON.stringify(body))
  assert.equal((await vitals(post('{'),db,now,1)).status,400)
  assert.equal((await vitals(post(good,{Origin:'https://elsewhere.example'}),db,now,1)).status,404)
  assert.equal((await vitals(post(good,{'Content-Type':'text/plain'}),db,now,1)).status,404)
  assert.equal((await vitals(post(good,{'Content-Length':'2000'}),db,now,1)).status,404)
  assert.equal((await vitals(new Request(origin+'/vitals'),db,now,1)).status,404)
  assert.equal((await vitals(post(good),null,now,1)).status,404,'No database binding')
  assert.equal(rows().length,0)
  const broken={prepare(){throw Error('down')},batch(){throw Error('down')}}
  assert.equal((await vitals(post(good),broken,now,1)).status,503)
})

test('a flood of invented messages is capped, and old days are swept on the schedule',async()=>{
  const {db,rows,sql}=memory()
  for(let i=0;i<420;i++){
    const hash=i.toString(16).padStart(8,'0')
    assert.equal((await vitals(post(page([['error',hash+' invented']])),db,now,1)).status,204)
  }
  assert.equal(rows().filter(r=>r.kind==='error').length,400)
  // A message already counted today still counts.
  await vitals(post(page([['error','00000000 invented']])),db,now,1)
  assert.equal(rows().find(r=>r.detail==='00000000 invented').n,2)
  await vitals(post(page([['stage','page']])),db,now,1)
  assert.equal(rows().filter(r=>r.kind==='stage').length,1)
  // Days past the 90 go on the schedule, never on a request.
  sql.prepare("INSERT INTO load_counts VALUES ('2026-09-01','phone','mali','stage','page',5)").run()
  sql.prepare("INSERT INTO load_counts VALUES ('2026-09-14','phone','mali','stage','page',5)").run()
  for(let i=0;i<50;i++)await vitals(post(page([['stage','page']])),db,now)
  assert.equal(rows().some(r=>r.day==='2026-09-01'),true)
  await sweep(db,now)
  assert.equal(rows().some(r=>r.day==='2026-09-01'),false)
  assert.equal(rows().some(r=>r.day==='2026-09-14'),true)
  assert.deepEqual([stages.length,families.length,devices.length,times.length,rates.length,cities.length],[6,11,3,6,11,2])
})

test('where Auto chose its start, the rate goes out again with how it started',async()=>{
  const {db,rows}=memory()
  for(const how of [...starts,'sideways',null]){
    const sent=[]
    const report=tally({send:d=>sent.push(d),device:'phone',city:'manhattan'})
    report.started(how)
    for(let i=0;i<16*(rated+1);i++)report.played(1/16)
    const want=[[['rate','manhattan 15']]]
    if(starts.includes(how))want.push([['start','manhattan '+how+' 15']])
    want.push([['busy','manhattan 15 0']])
    assert.deepEqual(sent.map(d=>d.events),want,String(how))
    for(const d of sent)assert.equal((await vitals(post(d),db,now,1)).status,204)
  }
  assert.deepEqual(rows().filter(r=>r.kind==='start').map(r=>[r.device,r.detail,r.n]),
    [['phone','manhattan kept 15',1],['phone','manhattan lower 15',1],['phone','manhattan top 15',1]])
})

test('with the rate goes the main thread\'s own time per drawn frame, in bands',async()=>{
  const {db,rows}=memory()
  const busy=(ms,fps=16)=>{
    const sent=[]
    const report=tally({send:d=>sent.push(d),device:'phone',city:'manhattan'})
    for(let t=0;t<=rated+1;t+=1/fps)report.played(1/fps,ms)
    // Pauses and hidden pages are not frames, and their time is not counted.
    report.played(4,900)
    return sent
  }
  assert.deepEqual(busy(12).map(d=>d.events[0]),[['rate','manhattan 15'],['busy','manhattan 15 10']])
  assert.deepEqual([3,5,9.9,19,29.9,44,45,80,2000].map(ms=>busy(ms).at(-1).events[0][1]),
    ['manhattan 15 0','manhattan 15 5','manhattan 15 5','manhattan 15 10','manhattan 15 20','manhattan 15 30','manhattan 15 45','manhattan 15 45','manhattan 15 0'])
  for(const d of busy(40,64))assert.equal((await vitals(post(d),db,now,1)).status,204)
  assert.deepEqual(rows().filter(r=>r.kind==='busy').map(r=>[r.device,r.detail,r.n]),[['phone','manhattan 55 30',1]])
  for(const bad of ['manhattan 15','manhattan 15 7','paris 20 10','manhattan 12 10','manhattan 15 10 x'])
    assert.equal((await vitals(post(page([['busy',bad]])),db,now,1)).status,400,bad)
  assert.equal(busies.length,6)
})

test('in Manhattan, the first view\'s frame, its fixed share and its main thread\'s go out again with the rate',async()=>{
  const {db,rows}=memory()
  const run=(how,city='manhattan')=>{
    const sent=[]
    const report=tally({send:d=>sent.push(d),device:'phone',city})
    report.probe(how)
    for(let t=0;t<=rated+1;t+=1/16)report.played(1/16,4)
    return sent
  }
  assert.deepEqual(run({ms:40,fixed:.3,cpu:.5}).map(d=>d.events[0]),[['rate','manhattan 15'],['view','32 20 40 15'],['busy','manhattan 15 0']])
  assert.deepEqual([[0,0,0],[7.9,.199,.2],[8,.2,.199],[100,.8,1],[300,1,.9],[20,null,.1]].map(([ms,fixed,cpu])=>run({ms,fixed,cpu})[1].events[0][1]),
    ['0 0 0 15','0 0 20 15','8 20 0 15','64 80 80 15','128 80 80 15','16 cut 0 15'])
  for(const how of [null,{ms:NaN,fixed:.5,cpu:.1},{ms:-1,fixed:.5,cpu:.1},{ms:20,fixed:.5},{ms:20,fixed:.5,cpu:1.5}])assert.equal(run(how).length,2,JSON.stringify(how))
  assert.equal(run({ms:20,fixed:.5,cpu:.1},'sunset').length,2)
  for(const d of run({ms:20,fixed:.5,cpu:.3}))assert.equal((await vitals(post(d),db,now,1)).status,204)
  assert.deepEqual(rows().filter(r=>r.kind==='view').map(r=>[r.device,r.detail,r.n]),[['phone','16 40 20 15',1]])
  for(const bad of ['16 40 20','16 40 15','16 50 20 15','17 40 20 15','16 cut 20 12','16 40 cut 15','16 40 20 15 x'])
    assert.equal((await vitals(post(page([['view',bad]])),db,now,1)).status,400,bad)
  assert.deepEqual([views.length,fixeds.length],[6,5])
})

test('the first view taken where Auto ends goes out as its own kind, `floor`',async()=>{
  const {db,rows}=memory()
  const sent=[]
  const report=tally({send:d=>sent.push(d),device:'desktop',city:'manhattan'})
  report.probe({ms:40,fixed:.6,cpu:.1},'bottom')
  for(let t=0;t<=rated+1;t+=1/16)report.played(1/16,4)
  assert.deepEqual(sent.map(d=>d.events[0]),[['rate','manhattan 15'],['floor','32 60 0 15'],['busy','manhattan 15 0']])
  for(const d of sent)assert.equal((await vitals(post(d),db,now,1)).status,204)
  assert.deepEqual(rows().filter(r=>r.kind==='floor').map(r=>[r.device,r.detail,r.n]),[['desktop','32 60 0 15',1]])
  assert.deepEqual(rows().filter(r=>r.kind==='view'),[])
  for(const bad of ['32 60 0','bottom 32 60 0 15','32 60 0 12'])
    assert.equal((await vitals(post(page([['floor',bad]])),db,now,1)).status,400,bad)
})

test('a context saved by a later try is told apart from a loss the player saw',async()=>{
  const open=()=>{
    const sent=[],report=tally({send:d=>sent.push(d),device:'tablet',now:()=>9000})
    report.gpu({getExtension:()=>null,getParameter:()=>'Apple GPU'})
    report.stage('page')
    return {sent,report}
  }
  // The first try is the rule: nothing more is sent.
  const plain=open()
  plain.report.opened(1)
  plain.report.stage('frame')
  await null
  assert.deepEqual(plain.sent.map(d=>d.events.map(e=>e[0])),[['stage','stage','time']])
  // A later one counts with its number, then again once the page has drawn,
  // each in a request of its own.
  const saved=open()
  saved.report.opened(2)
  saved.report.opened(3)
  saved.report.stage('frame')
  saved.report.stage('frame')
  await null
  const own=saved.sent.filter(d=>d.events[0][0]==='lost')
  assert.deepEqual(own.map(d=>d.events),[[['lost','saved 2']],[['lost','saved drawn']]])
  assert(own.every(d=>d.gpu==='apple'))
  // No table change: both are details of a kind it has.
  const {db,rows}=memory()
  for(const packet of saved.sent)assert.equal((await vitals(post(packet),db,now,1)).status,204)
  assert.deepEqual(rows().filter(r=>r.kind==='lost').map(r=>[r.gpu,r.detail,r.n]),[['apple','saved 2',1],['apple','saved drawn',1]])
  for(const detail of ['saved','saved 1','saved 22','saved drawn 2'])
    assert.equal((await vitals(post(page([['lost',detail]])),db,now,1)).status,400,detail)
})

test('a lost context goes out again with what the page was doing and whether it was in sight',async()=>{
  const {db,rows}=memory()
  const lose=async({gl,stages:reached=[],after=0,seen='seen',city='manhattan'})=>{
    const sent=[]
    let clock=1000
    const report=tally({send:d=>sent.push(d),device:'phone',city,now:()=>clock,sight:()=>seen})
    if(gl)report.gpu({getExtension:()=>null,getParameter:()=>'Adreno (TM) 740',RENDERER:1})
    for(const name of reached)report.stage(name)
    clock+=after*1000
    report.restored()
    report.lost()
    report.lost()
    report.restored()
    report.restored()
    report.restored()
    await null
    for(const packet of sent)assert.equal((await vitals(post(packet),db,now,1)).status,204)
    const own=sent.filter(d=>d.events[0][0]==='loss')
    assert(own.every(d=>d.events.length===1),'In requests of their own')
    return own.map(d=>d.events[0][1])
  }
  assert.deepEqual(await lose({}),['open manhattan seen','open manhattan restored'])
  assert.deepEqual(await lose({gl:true,stages:['page','scene']}),['build manhattan seen','build manhattan restored'])
  assert.deepEqual(await lose({gl:true,stages:['page','world'],seen:'hidden'}),['draw manhattan hidden','draw manhattan restored'])
  assert.deepEqual(await lose({gl:true,stages:['page','world','frame'],after:settled-1,city:'sunset'}),['early sunset seen','early sunset restored'])
  assert.deepEqual(await lose({gl:true,stages:['page','world','frame'],after:settled,seen:'back'}),['play manhattan back','play manhattan restored'])
  assert.deepEqual(await lose({gl:true,city:null}),[],'No city, no tally')
  assert.equal(rows().filter(r=>r.kind==='loss').reduce((n,r)=>n+r.n,0),10)
  // A page opened right after a loss counts once it draws, and only then.
  const sent=[],report=tally({send:d=>sent.push(d),device:'phone',city:'sunset',now:()=>1000})
  report.returned()
  report.stage('world')
  assert.equal(sent.length,0)
  report.stage('frame')
  await null
  assert.deepEqual(sent.filter(d=>d.events[0][0]==='loss').map(d=>d.events),[[['loss','sunset returned']]])
  for(const packet of sent)assert.equal((await vitals(post(packet),db,now,1)).status,204)
  // A tab that had lost one before, and a page a later try had saved.
  const more=[],second=tally({send:d=>more.push(d),device:'tablet',city:'sunset',now:()=>1000,sight:()=>'seen'})
  second.gpu({getExtension:()=>null,getParameter:()=>'Apple GPU',RENDERER:1})
  second.stage('page')
  second.opened(2)
  second.stage('world')
  second.lost(true)
  second.lost(true)
  await null
  assert.deepEqual(more.filter(d=>d.events.length===1).map(d=>d.events[0].join(' ')),
    ['lost saved 2','loss draw sunset seen','loss draw sunset again','lost saved lost'])
  for(const packet of more)assert.equal((await vitals(post(packet),db,now,1)).status,204)
  for(const detail of ['play','play paris seen','frame manhattan seen','play manhattan','play manhattan seen 2','returned','sunset returned 2'])
    assert.equal((await vitals(post(page([['loss',detail]])),db,now,1)).status,400,detail)
})

test('a loss in play in Manhattan on an Android phone says when, after what and how still the page was',async()=>{
  const {db,rows}=memory()
  const lose=async(run,{device='phone',city='manhattan',name='Adreno (TM) 619',seen='seen',bottom=false}={})=>{
    const sent=[]
    let clock=90e3
    const report=tally({send:d=>sent.push(d),device,city,now:()=>clock,sight:()=>seen})
    report.gpu({getExtension:()=>null,getParameter:()=>name,RENDERER:1})
    for(const stage of ['page','scene','world'])report.stage(stage)
    report.did('tile')
    run(report,ms=>{clock+=ms})
    report.lost(false,bottom)
    report.lost(false,bottom)
    await null
    for(const packet of sent)assert.equal((await vitals(post(packet),db,now,1)).status,204)
    const own=sent.filter(d=>d.events[0][1].startsWith('in '))
    assert(own.every(d=>d.events.length===1),'In a request of its own')
    return own.map(d=>d.events[0][1]).join()
  }
  // Milliseconds of steady turns in brackets, without a turn bare; '' is a turn.
  const play=(...steps)=>(r,wait)=>{
    r.stage('frame')
    for(const s of steps)if(Array.isArray(s))for(let ms=0;ms<s[0];ms+=100){wait(100);r.turn()}
    else typeof s==='number'?wait(s):s?r.did(s):r.turn()
  }
  // What was sent while loading is not done in play.
  assert.equal(await lose(play()),'in 0 none 0 above')
  assert.equal(await lose(play([6000],'tile','',30,'bake','',400)),'in 5 bake 0 above')
  assert.equal(await lose(play([12e3],'size','',2100)),'in 10 size 2 above','It waited after the change')
  assert.equal(await lose(play([25e3],'bake','',900,'',700),{bottom:true}),'in 20 bake 0.5 bottom')
  assert.equal(await lose(play([40e3],'bake','',[1000],40),{device:'tablet',name:'Mali-G57'}),'in 30 none 0 above','Too long ago')
  assert.equal(await lose(play([3000],'tea','')),'in 0 none 0 above')
  // The wait was over and the page had turns again before it heard; or well before.
  assert.equal(await lose(play([6000],'bake','',2300,'',30,'',20)),'in 5 bake 2 above')
  assert.equal(await lose(play([6000],'bake','',2300,[600])),'in 5 none 0 above')
  // Only there: not while loading, out of sight, in Sunset, on a desktop or on Apple's.
  assert.equal(await lose(()=>{}),'')
  for(const other of [{seen:'hidden'},{seen:'back'},{city:'sunset'},{device:'desktop'},{name:'Apple GPU'}])assert.equal(await lose(play(''),other),'')
  assert.equal(rows().filter(r=>r.detail.startsWith('in ')).reduce((n,r)=>n+r.n,0),8)
  // Every row there can be, few enough to read by hand.
  const all=sinces.flatMap(a=>[...deeds,'none'].flatMap(b=>stills.flatMap(c=>['above','bottom'].map(d=>['in',a,b,c,d].join(' ')))))
  assert.equal(all.length,120)
  for(const detail of all)assert.equal((await vitals(post(page([['loss',detail]])),db,now,1)).status,204,detail)
  for(const detail of ['in 5','in 5 tile 2','in 6 tile 2 above','in 5 tea 2 above','in 5 tile 1 above','in 5 tile 0x5 above','in 5 tile 2 low','in 5 tile 2 above manhattan'])
    assert.equal((await vitals(post(page([['loss',detail]])),db,now,1)).status,400,detail)
})

test('at the first frame, where the load\'s time went goes out once, a phase an event, in seconds',async()=>{
  const {db,rows}=memory()
  const sent=[]
  // The page's own script took 1.5 s before the tally began.
  let clock=1500
  const report=tally({send:d=>sent.push(d),device:'desktop',city:'manhattan',now:()=>clock})
  report.gpu({getExtension:()=>null,getParameter:()=>'Intel(R) UHD Graphics'})
  clock=4000;report.phase('city')
  // Uploads inside the build, and back to it; a wait for the scene's download.
  clock=10000;assert.equal(report.phase('uploads'),'city')
  clock=12500;report.phase('city')
  clock=30000;const was=report.phase('download')
  clock=33000;report.phase(was)
  clock=40000;report.phase('download')
  report.phase('nowhere')
  clock=41000;report.phase('rest')
  clock=43000;report.phase('draws')
  clock=52000;report.stage('frame')
  // After the first frame nothing moves the phases or sends them again.
  clock=60000;report.phase('rest');report.stage('frame');report.hid()
  const took=sent.filter(d=>d.events.some(e=>e[0]==='took'))
  assert.equal(took.length,1)
  // download 1.5 + 3 + 1 s, stage 2.5, city 6 + 17.5 + 7, uploads 2.5, rest 2, draws 9.
  assert.deepEqual(took[0].events,[['took','manhattan 80 download 5'],['took','manhattan 80 stage 2'],['took','manhattan 80 city 15'],
    ['took','manhattan 80 uploads 2'],['took','manhattan 80 draws 5'],['took','manhattan 80 rest 2']])
  assert.equal(took[0].gpu,'intel')
  assert.ok(!sent.some(d=>d.events.some(e=>e[0]==='wait')))
  for(const d of sent)assert.equal((await vitals(post(d),db,now,1)).status,204)
  assert.equal(rows().filter(r=>r.kind==='took').length,6)
  for(const r of rows())assert.deepEqual(Object.keys(r),['day','device','gpu','kind','detail','n'])
})

test('a page hidden while loading counts where it was and how long it had waited, and its time only as hidden',async()=>{
  const {db,rows}=memory()
  const sent=[]
  let clock=900
  const report=tally({send:d=>sent.push(d),device:'phone',city:'sunset',now:()=>clock})
  clock=3000;report.phase('city')
  clock=26000;report.hid()
  // Once only, however often it is hidden.
  clock=27000;report.hid()
  assert.deepEqual(sent.map(d=>d.events),[[['wait','sunset city 40']]])
  clock=50000;report.stage('frame')
  assert.deepEqual(sent.filter(d=>d.events.some(e=>e[0]==='took')).map(d=>d.events),[[['took','sunset 80 hidden']]])
  for(const d of sent)assert.equal((await vitals(post(d),db,now,1)).status,204)
  assert.deepEqual(rows().filter(r=>['took','wait'].includes(r.kind)).map(r=>[r.kind,r.detail,r.n]),
    [['took','sunset 80 hidden',1],['wait','sunset city 40',1]])
  // Not where it is not allowed, and only for the cities.
  const quiet=[]
  const blocked=tally({send:d=>quiet.push(d),city:'manhattan',allowed:()=>false})
  blocked.hid();blocked.stage('frame')
  const elsewhere=tally({send:d=>quiet.push(d),city:'paris'})
  elsewhere.hid();elsewhere.stage('frame')
  assert.ok(!quiet.some(d=>d.events.some(e=>['took','wait'].includes(e[0]))))
})

test('the worker takes every phase and band, and nothing else, for took and wait',async()=>{
  const {db}=memory()
  const good=[]
  for(const city of cities)for(const total of times){
    good.push(['took',city+' '+total+' hidden'])
    for(const p of phases){
      for(const s of spans)good.push(['took',city+' '+total+' '+p+' '+s])
      good.push(['wait',city+' '+p+' '+total])
    }
  }
  // Few enough rows a day for a device and family.
  assert.ok(good.length<500,String(good.length))
  for(const e of good)assert.equal((await vitals(post(page([e])),db,now,1)).status,204,e.join(' '))
  for(const detail of [['took','manhattan 80 city 3'],['took','paris 80 city 5'],['took','manhattan 7 city 5'],['took','manhattan 80 scene 5'],
    ['took','manhattan 80'],['took','manhattan 80 hidden city'],['wait','manhattan city'],['wait','manhattan frame 40'],['wait','sunset city 40 hidden']])
    assert.equal((await vitals(post(page([detail])),db,now,1)).status,400,detail.join(' '))
})

test('a loss in the load is counted once more under its step, where the page looks after each',async()=>{
  const {db,rows}=memory()
  const page=(run,{looks=true,city='sunset'}={})=>{
    const sent=[]
    let clock=0
    const report=tally({send:d=>sent.push(d),device:'tablet',city,now:()=>clock})
    report.gpu({getExtension:()=>null,getParameter:()=>'Apple GPU'})
    if(looks)report.begin('made')
    run(report,ms=>{clock+=ms})
    return sent
  }
  const all=[
    // Between two looks: the step under way. Just after one: the step it looked after.
    page((r,wait)=>{wait(900);r.begin('baked');wait(900);r.begin('player');r.stage('world');wait(900);r.lost()}),
    page((r,wait)=>{wait(900);r.begin('sent 25');wait(20);r.lost()}),
    page((r,wait)=>{wait(900);r.begin('baked');wait(900);r.lost()},{city:'manhattan'}),
    page(r=>{r.begin('sent 50');r.memory();r.begin('baked');r.memory()}),
    // A name that is not a step changes nothing.
    page((r,wait)=>{wait(900);r.begin('tea');wait(900);r.lost()},{city:'manhattan'}),
    // In play, and on a page that does not look: no step.
    page((r,wait)=>{r.begin('picture');r.stage('frame');wait(900);r.lost()}),
    page(r=>{r.memory();r.lost()},{looks:false})
  ].flat()
  for(const d of all)assert.equal((await vitals(post(d),db,now,1)).status,204,JSON.stringify(d))
  assert.deepEqual(rows().filter(r=>r.kind==='loss').map(r=>[r.detail,r.n]).sort(),[
    ['at baked manhattan',1],['at made manhattan',1],['at made sunset',1],['at player sunset',1],['at sent 50 sunset memory',1],
    ['build manhattan seen',2],['build sunset seen',2],['draw sunset seen',1],['early sunset seen',1]])
  for(const step of steps)assert.equal((await vitals(post({version:1,device:'phone',gpu:'apple',events:[['loss','at '+step+' manhattan']]}),db,now,1)).status,204,step)
  for(const detail of ['at sunset','at sent sunset','at sent 10 sunset','at made paris','at made sunset seen','made sunset','at made sunset memory 2'])
    assert.equal((await vitals(post({version:1,device:'phone',gpu:'apple',events:[['loss',detail]]}),db,now,1)).status,400,detail)
})

// A tab's storage, and the time of day.
function tab(){
  const kept=new Map()
  return {kept,getItem:k=>kept.has(k)?kept.get(k):null,setItem:(k,v)=>kept.set(k,String(v)),removeItem:k=>kept.delete(k)}
}

test('a page in sight keeps a note that it is alive, and takes it away when hidden, left or failed',()=>{
  const store=tab()
  let wall=1e12
  const page=life({store,city:'manhattan',cities,wall:()=>wall})
  assert.equal(page.died,null,'no page before it')
  assert.equal(page.ended,0)
  assert.deepEqual(JSON.parse(store.getItem(key)),{city:'manhattan',stage:'start',at:1e12,t:1e12,n:0,a:'',w:0})
  wall+=3000
  page.stage('page')
  page.stage('nowhere')
  wall+=beat
  page.beat()
  assert.deepEqual(JSON.parse(store.getItem(key)),{city:'manhattan',stage:'page',at:1e12+3000,t:1e12+3000+beat,n:0,a:'',w:0})
  page.hid()
  assert.equal(store.getItem(key),null,'hidden: a page ended now is not counted')
  page.beat()
  page.stage('scene')
  assert.equal(store.getItem(key),null,'nor while it stays hidden')
  wall+=60000
  page.seen()
  assert.deepEqual(JSON.parse(store.getItem(key)),{city:'manhattan',stage:'scene',at:1e12+3000+beat,t:wall,n:0,a:'',w:0})
  page.stage('failed')
  page.end()
  page.beat()
  page.seen()
  assert.equal(store.getItem(key),null,'a page that failed has said so itself')
  // Another map keeps no note, and clears one it finds.
  store.setItem(key,'{}')
  const other=life({store,city:'elsewhere',cities,wall:()=>wall})
  other.stage('page')
  other.beat()
  assert.equal(store.getItem(key),null)
  // Storage that is refused changes nothing.
  const refused={getItem(){throw Error('refused')},setItem(){throw Error('refused')},removeItem(){throw Error('refused')}}
  const quiet=life({store:refused,city:'sunset',cities,wall:()=>wall})
  quiet.stage('page')
  quiet.beat()
  quiet.hid()
  assert.equal(quiet.died,null)
})

test('a page that finds the note of the one before it counts it once, with where it ended',async()=>{
  const store=tab()
  let wall=1e12
  const open=()=>life({store,city:'manhattan',cities,wall:()=>wall})
  // The first plays for nine seconds and is ended without a word.
  const first=open()
  for(const name of ['page','scene','world','frame']){
    wall+=2000
    first.stage(name)
  }
  wall+=1000
  first.stage('input')
  for(let k=0;k<4;k++){
    wall+=beat
    first.beat()
  }
  wall+=1500
  // The tab opens the game again.
  wall+=3000
  const second=open()
  assert.equal(second.died,'manhattan input 5 idle')
  assert.equal(second.ended,1)
  assert.equal(JSON.parse(store.getItem(key)).n,1)
  // Ended again, while loading.
  wall+=4000
  second.stage('page')
  wall+=700
  const third=open()
  assert.equal(third.died,'manhattan page 0 again')
  assert.equal(third.ended,2,'two in a row')
  // Left as any page is: the one after it finds nothing.
  third.hid()
  const fourth=open()
  assert.equal(fourth.died,null)
  assert.equal(fourth.ended,0)
  // A note from long ago is of another sitting; one that is not ours is no note.
  const old=open()
  old.stage('input')
  wall+=recent+1
  assert.equal(open().died,null)
  for(const note of ['nonsense','[]','null','{"city":"paris","stage":"input","at":1,"t":2,"n":0}',
    '{"city":"sunset","stage":"failed","at":1,"t":2,"n":0}',JSON.stringify({city:'sunset',stage:'input',at:wall+5,t:wall,n:0}),
    JSON.stringify({city:'sunset',stage:'input',at:wall,t:wall+9e5,n:0}),JSON.stringify({city:'sunset',stage:'input',at:'1',t:wall,n:0})]){
    store.setItem(key,note)
    assert.equal(open().died,null,note)
  }
  // A long life is in the last band.
  store.setItem(key,JSON.stringify({city:'sunset',stage:'input',at:wall-3.6e6,t:wall-10,n:0}))
  assert.equal(open().died,'sunset input 600')

  // A page with the crowd says so in its note, each time it writes.
  const town=tab()
  const enter=()=>life({store:town,city:'manhattan',cities,wall:()=>wall})
  const alone=enter()
  alone.stage('input')
  assert.equal(JSON.parse(town.getItem(key)).c,undefined)
  town.setItem(room,'in')
  wall+=6000
  alone.beat()
  assert.equal(JSON.parse(town.getItem(key)).c,1)
  // Ended there: the page after it tells it, and is not with the crowd by
  // the mark it found, whatever it goes on to write.
  const after=enter()
  assert.equal(after.died,'manhattan input 5 crowd idle')
  after.stage('frame')
  assert.equal(JSON.parse(town.getItem(key)).c,undefined)
  wall+=1000
  assert.equal(enter().died,'manhattan frame 0 again idle')
  // Out of the room before it ended: not with the crowd.
  town.removeItem(room)
  town.removeItem(key)
  const guest=enter()
  town.setItem(room,'in')
  guest.stage('input')
  town.removeItem(room)
  wall+=beat
  guest.beat()
  const last=enter()
  assert.equal(last.died,'manhattan input 0 idle')
  // And one ended in the room, after another: both words, in that order.
  town.setItem(room,'in')
  last.beat()
  assert.equal(enter().died,'manhattan start 0 crowd again')

  // The tally sends it once the GPU family is known, in a request of its
  // own, and tells the note of each stage but a failure.
  const sent=[],told=[]
  const note={died:'manhattan input 5',stage:name=>told.push(name),end:()=>told.push('end')}
  const report=tally({send:d=>sent.push(d),device:'phone',city:'manhattan',now:()=>0,life:note})
  assert.equal(sent.length,0)
  const apple={getExtension:()=>({UNMASKED_RENDERER_WEBGL:1}),getParameter:()=>'Apple GPU'}
  report.gpu(apple)
  report.gpu(apple)
  report.stage('page')
  report.stage('page')
  report.stage('failed')
  await null
  assert.deepEqual(told,['page','end'])
  const own=sent.filter(d=>d.events.some(e=>e[0]==='died'))
  assert.deepEqual(own,[{version:1,device:'phone',gpu:'apple',events:[['died','manhattan input 5']]}])
  const none=[]
  tally({send:d=>none.push(d),device:'phone',city:'manhattan',life:{died:null,stage(){},end(){}}}).gpu(null)
  tally({send:d=>none.push(d),allowed:()=>false,device:'phone',city:'manhattan',life:note}).gpu(null)
  assert.equal(none.length,0)

  // The Worker counts each, and refuses what is off the lists.
  const {db,rows}=memory()
  for(const packet of own)assert.equal((await vitals(post(packet),db,now,1)).status,204)
  assert.deepEqual(rows().map(r=>[r.device,r.gpu,r.kind,r.detail,r.n]),[['phone','apple','died','manhattan input 5',1]])
  for(const city of cities)for(const stage of reaches)for(const band of lasted)for(const more of ['',' again',' crowd',' crowd again'])
    assert.equal((await vitals(post(page([['died',city+' '+stage+' '+band+more]])),db,now,1)).status,204,city+' '+stage+' '+band+more)
  for(const detail of ['manhattan input','manhattan input 7','paris input 5','manhattan failed 5','manhattan input 5 twice','input 5','manhattan input 5 again crowd','manhattan input 5 crowd crowd'])
    assert.equal((await vitals(post(page([['died',detail]])),db,now,1)).status,400,detail)
})

test('what a page holds on the graphics card goes out once with the rate, in its band, on its own',async()=>{
  const MB=1048576
  const run=(read,etc={})=>{
    const sent=[]
    const report=tally({send:d=>sent.push(d),device:'phone',city:'manhattan',...etc})
    report.holds(read)
    for(let t=0;t<=rated+1;t+=1/16)report.played(1/16,4)
    for(let i=0;i<4000;i++)report.played(1/60)
    return sent
  }
  assert.deepEqual(run(()=>512*MB).map(d=>d.events),[[['rate','manhattan 15']],[['busy','manhattan 15 0']],[['held','manhattan 500']]])
  assert.deepEqual(run(()=>512*MB).at(-1),{version:1,device:'phone',gpu:'none',events:[['held','manhattan 500']]})
  const band=bytes=>run(()=>bytes,{city:'sunset'}).at(-1).events[0][1]
  assert.deepEqual([0,199.9,200,299,300,450,699,700,999,1000,1499,1500,9000].map(mb=>band(mb*MB)),
    ['0','0','200','200','300','400','600','700','800','1000','1000','1500','1500'].map(edge=>'sunset '+edge))
  assert.deepEqual(helds.map(edge=>bandOf(Number(edge)*MB)),helds)
  assert.equal(helds.length,10)
  // Not told, or not a number of bytes: the rate goes out without it.
  for(const read of [null,undefined,'512',()=>NaN,()=>-1,()=>undefined,()=>null,()=>Infinity,()=>'512',()=>{throw Error('lost')}])
    assert.deepEqual(run(read).map(d=>d.events[0][0]),['rate','busy'],String(read))
  assert.equal(run(()=>512*MB,{allowed:()=>false}).length,0)
  assert.equal(run(()=>512*MB,{city:'paris'}).length,0)
  // The Worker counts each band of each city, and nothing else.
  const {db,rows}=memory()
  for(const d of run(()=>512*MB))assert.equal((await vitals(post(d),db,now,1)).status,204)
  assert.deepEqual(rows().filter(r=>r.kind==='held').map(r=>[r.device,r.gpu,r.detail,r.n]),[['phone','none','manhattan 500',1]])
  for(const city of cities)for(const edge of helds)
    assert.equal((await vitals(post(page([['held',city+' '+edge]])),db,now,1)).status,204,city+' '+edge)
  for(const bad of ['manhattan','manhattan 250','manhattan 512','paris 200','manhattan h200','200','manhattan 200 again','manhattan 200 300'])
    assert.equal((await vitals(post(page([['held',bad]])),db,now,1)).status,400,bad)
})

test('the note that a page is alive carries the band of what it holds, and the page after it counts it with the band',async()=>{
  const MB=1048576,store=tab()
  let wall=1e12,bytes=0
  const open=()=>life({store,city:'manhattan',cities,wall:()=>wall})
  const first=open()
  first.stage('page')
  assert.equal('h' in JSON.parse(store.getItem(key)),false,'Before the page can tell, the note is as it was')
  first.holds(()=>bytes)
  first.beat()
  assert.equal(JSON.parse(store.getItem(key)).h,'0')
  bytes=180*MB
  first.stage('world')
  assert.equal(JSON.parse(store.getItem(key)).h,'0')
  for(const [held,band] of [[420,'400'],[530,'500'],[2000,'1500']]){
    bytes=held*MB
    wall+=beat
    first.beat()
    assert.deepEqual(JSON.parse(store.getItem(key)),{city:'manhattan',stage:'world',at:1e12,t:wall,n:0,h:band,a:'',w:0})
  }
  // What is not a number of bytes leaves the note without a band.
  for(const read of [()=>NaN,()=>-5,()=>undefined,()=>{throw Error('lost')},null]){
    first.holds(read)
    first.beat()
    assert.equal('h' in JSON.parse(store.getItem(key)),false,String(read))
  }
  first.holds(()=>530*MB)
  first.stage('input')
  wall+=7000
  first.beat()
  // Ended without a word; the tab opens the game again.
  wall+=3000
  const second=open()
  assert.equal(second.died,'manhattan input 5 h500 idle')
  second.holds(()=>250*MB)
  second.stage('page')
  wall+=700
  const third=open()
  assert.equal(third.died,'manhattan page 0 h200 again')
  // With the crowd, the band comes before that word.
  store.setItem(room,'in')
  third.holds(()=>610*MB)
  third.stage('frame')
  assert.deepEqual(JSON.parse(store.getItem(key)),{city:'manhattan',stage:'frame',at:wall,t:wall,n:1,h:'600',c:1,a:'',w:0})
  wall+=100
  assert.equal(open().died,'manhattan frame 0 h600 crowd again idle')
  store.removeItem(room)
  // A note without a band, as pages wrote before, counts as it did; one
  // with a band off the list counts without it.
  for(const [h,told] of [[undefined,'sunset input 5'],['500','sunset input 5 h500'],[500,'sunset input 5'],['250','sunset input 5'],
    ['h500','sunset input 5'],[null,'sunset input 5'],[['500'],'sunset input 5']]){
    store.setItem(key,JSON.stringify({city:'sunset',stage:'input',at:wall-6000,t:wall,n:0,h}))
    assert.equal(open().died,told,JSON.stringify(h))
  }

  // The tally gives the note what to ask, and sends what the note before
  // told with its band, in a request of its own.
  const sent=[],asked=[]
  const note={died:'manhattan input 5 h500 again',stage(){},end(){},holds:read=>asked.push(read)}
  const report=tally({send:d=>sent.push(d),device:'phone',city:'manhattan',now:()=>0,life:note})
  const read=()=>530*MB
  report.holds('nothing')
  report.holds(read)
  assert.deepEqual(asked,[read])
  report.gpu({getExtension:()=>({UNMASKED_RENDERER_WEBGL:1}),getParameter:()=>'Apple GPU'})
  assert.deepEqual(sent,[{version:1,device:'phone',gpu:'apple',events:[['died','manhattan input 5 h500 again']]}])
  // A note that cannot be told what to ask is left alone.
  tally({send(){},city:'manhattan',life:{died:null,stage(){},end(){}}}).holds(read)

  // The Worker counts every label, with a band or without, and refuses
  // what is off the lists.
  const {db,rows}=memory()
  assert.equal((await vitals(post(sent[0]),db,now,1)).status,204)
  assert.deepEqual(rows().map(r=>[r.device,r.gpu,r.kind,r.detail,r.n]),[['phone','apple','died','manhattan input 5 h500 again',1]])
  const labels=new Set()
  for(const city of cities)for(const stage of reaches)for(const band of lasted)for(const held of ['',...helds.map(edge=>' h'+edge)])
    for(const more of ['',' again',' crowd',' crowd again'])labels.add(city+' '+stage+' '+band+held+more)
  assert.equal(labels.size,5280)
  for(const label of labels)assert.equal((await vitals(post(page([['died',label]])),db,now,1)).status,204,label)
  for(const detail of ['manhattan input 5 h250','manhattan input 5 500','manhattan input 5 again h500','manhattan input h500',
    'manhattan input 5 h500 h500','manhattan input 5 h','manhattan input 5 h500 twice','manhattan input 5  h500','manhattan input 5 crowd h500'])
    assert.equal((await vitals(post(page([['died',detail]])),db,now,1)).status,400,detail)
})

test('a page\'s note tells its release, and the page that counts it tells which release was ended',async()=>{
  const store=tab()
  let wall=1e12
  const open=release=>life({store,city:'manhattan',cities,release,wall:()=>wall})
  // A release's mark is two hex digits, as a commit's name begins.
  for(const mark of ['3f','00','a8'])assert.equal(marked(mark),true,mark)
  for(const mark of ['','3','3fa','3F','zz',' 3f',0x3f,null,undefined,['3f']])assert.equal(marked(mark),false,JSON.stringify(mark))
  const first=open('3f')
  first.holds(()=>330*MB)
  first.stage('input')
  assert.deepEqual(JSON.parse(store.getItem(key)),{city:'manhattan',stage:'input',at:wall,t:wall,n:0,h:'300',v:'3f',a:'',w:0})
  wall+=7000
  first.beat()
  // Ended without a word. The page that counts it is of a later release:
  // it tells the mark of the one that was ended, and writes its own.
  wall+=3000
  const second=open('a8')
  assert.equal(second.died,'manhattan input 5 h300 v3f idle')
  assert.equal(JSON.parse(store.getItem(key)).v,'a8')
  // With the crowd and after another, the mark comes before those words.
  store.setItem(room,'in')
  second.stage('page')
  wall+=700
  assert.equal(open('a8').died,'manhattan page 0 va8 crowd again')
  store.removeItem(room)
  // A build that could not tell its release writes none, and a note with
  // none, as pages wrote before, counts as it did; so does one whose mark
  // is not one.
  const plain=open()
  assert.equal('v' in JSON.parse(store.getItem(key)),false)
  for(const mark of ['','3fa']){
    open(mark)
    assert.equal('v' in JSON.parse(store.getItem(key)),false,mark)
  }
  plain.stage('input')
  wall+=100
  assert.equal(open('a8').died,'manhattan input 0 again idle')
  for(const [v,told] of [[undefined,'sunset input 5 h500'],['3f','sunset input 5 h500 v3f'],['3F','sunset input 5 h500'],['3fa','sunset input 5 h500'],
    [63,'sunset input 5 h500'],[null,'sunset input 5 h500'],['b1','sunset input 5 h500 vb1']]){
    store.setItem(key,JSON.stringify({city:'sunset',stage:'input',at:wall-6000,t:wall,n:0,h:'500',v}))
    assert.equal(open('a8').died,told,JSON.stringify(v))
  }

  // The Worker counts a label with a mark or without, and with the word of
  // the pages of before; it refuses a mark that is not one, or out of place.
  const {db,rows}=memory()
  assert.equal((await vitals(post(page([['died','manhattan input 5 h300 v3f idle']])),db,now,1)).status,204)
  assert.deepEqual(rows().map(r=>[r.kind,r.detail,r.n]),[['died','manhattan input 5 h300 v3f idle',1]])
  for(const held of ['',' h0',' h300'])for(const mark of ['',' v00',' v3f',' vff',' b0',' b4'])
    for(const more of ['',' again',' crowd',' crowd again',' crowd again tile',' idle']){
      const label='sunset frame 10'+held+mark+more
      assert.equal((await vitals(post(page([['died',label]])),db,now,1)).status,204,label)
    }
  for(const detail of ['manhattan input 5 v3','manhattan input 5 v3fa','manhattan input 5 v3F','manhattan input 5 vzz','manhattan input 5 v',
    'manhattan input 5 3f','manhattan input 5 v3f h300','manhattan input 5 crowd v3f','manhattan input 5 idle v3f','manhattan input 5 b1 v3f',
    'manhattan input 5 v3f b1','manhattan input 5 v3f v3f','manhattan v3f input 5','manhattan input 5  v3f'])
    assert.equal((await vitals(post(page([['died',detail]])),db,now,1)).status,400,detail)
})

test('the Worker counts a device\'s budget by its size and how far it reached, and still takes what an older build sent',async()=>{
  const {db,rows}=memory()
  assert.deepEqual(budgets,['0','200','400','800','1600'])
  assert.deepEqual(fills,['all','fine','mid','base'])
  // Every size with every reach, in each city, and a budget asked for by hand.
  const labels=cities.flatMap(city=>[...budgets.flatMap(size=>fills.map(far=>city+' '+size+' '+far)),city+' asked'])
  assert.equal(labels.length,42)
  for(const label of labels)assert.equal((await vitals(post(page([['budget',label]])),db,now,1)).status,204,label)
  assert.equal(rows().filter(r=>r.kind==='budget').length,42)
  assert.equal((await vitals(post(page([['budget','manhattan 400 mid']])),db,now,1)).status,204)
  assert.deepEqual(rows().filter(r=>r.detail==='manhattan 400 mid').map(r=>[r.device,r.gpu,r.kind,r.n]),[['phone','adreno','budget',2]])
  // An older build told its device's class, with the arm of a comparison it was in.
  const before=cities.flatMap(city=>['full','light','phone','small','ipad','iphone'].flatMap(kind=>['','-0','-1','-2','-3','-4'].map(step=>city+' '+kind+step)))
  for(const label of before)assert.equal((await vitals(post(page([['budget',label]])),db,now,1)).status,204,label)
  for(const bad of ['manhattan','400 mid','manhattan 400','manhattan mid','manhattan 460 mid','manhattan 400 some','manhattan 400  mid','manhattan 400 mid all',
    'manhattan 0400 mid','manhattan asked mid','manhattan 400 asked','paris 400 mid','manhattan iphone-5','manhattan watch-0','manhattan asked-1','manhattan 225'])
    assert.equal((await vitals(post(page([['budget',bad]])),db,now,1)).status,400,bad)
  // A page the browser ended: every label it tells, and each again with
  // the arm an older build told, after the band and before the crowd.
  const died=new Set()
  for(const city of cities)for(const stage of reaches)for(const band of lasted)for(const held of ['',...helds.map(edge=>' h'+edge)])
    for(const step of ['',' b0',' b1',' b2',' b3',' b4'])for(const more of ['',' again',' crowd',' crowd again'])died.add(city+' '+stage+' '+band+held+step+more)
  assert.equal(died.size,6*5280)
  for(const label of died)assert.equal((await vitals(post(page([['died',label]])),db,now,1)).status,204,label)
  for(const detail of ['manhattan input 5 b5','manhattan input 5 b','manhattan input 5 b1 b2','manhattan input 5 b1 h500',
    'manhattan input 5 crowd b1','manhattan input 5 again b1','manhattan input b1','manhattan input 5 h500b1','manhattan input 5  b1','manhattan b1 input 5'])
    assert.equal((await vitals(post(page([['died',detail]])),db,now,1)).status,400,detail)
})

test('a page counts its device\'s budget once at its first frame, with how far it reached by then',async()=>{
  const iphone={low:true,coarse:true,cores:6,gpu:'apple'}
  const run=(tell,etc={})=>{
    const sent=[]
    const report=tally({send:d=>sent.push(d),device:'phone',city:'manhattan',now:()=>3000,...etc})
    tell(report)
    report.gpu(null)
    for(const stage of ['page','scene','world','frame','frame','input'])report.stage(stage)
    return sent.filter(d=>d.events.some(e=>e[0]==='budget'))
  }
  const said=(means,about,etc)=>run(r=>r.budget(means,about),etc).map(d=>d.events[0][1])
  assert.deepEqual(run(r=>r.budget(budget(iphone),{reached:()=>'mid'})),[{version:1,device:'phone',gpu:'none',events:[['budget','manhattan 400 mid']]}])
  // The size is the budget's megabytes, by the band's lower edge.
  for(const [mb,band] of [[0,'0'],[115,'0'],[199,'0'],[200,'200'],[230,'200'],[460,'400'],[799,'400'],[920,'800'],[1599,'800'],[1840,'1600'],[9000,'1600']])
    assert.deepEqual(said({bytes:mb*MB},{reached:()=>'fine'}),['manhattan '+band+' fine'],mb+' MB')
  assert.deepEqual(said(budget({cores:8})),['manhattan 1600 all'])
  assert.deepEqual(said(budget({low:true,coarse:true}),{reached:()=>'all'}),['manhattan 800 all'])
  // How far it reached is asked at the first frame, not when the budget is told.
  let far='base',asked=0
  const late=[]
  const report=tally({send:d=>late.push(d),device:'phone',city:'manhattan',now:()=>3000})
  report.budget(budget(iphone),{reached:()=>{asked++;return far}})
  report.gpu(null)
  for(const stage of ['page','scene','world'])report.stage(stage)
  assert.equal(asked,0)
  far='fine'
  report.stage('frame')
  report.stage('frame')
  assert.deepEqual(late.filter(d=>d.events[0][0]==='budget').map(d=>d.events[0][1]),['manhattan 400 fine'])
  assert.equal(asked,1)
  // A city built whole streams nothing and holds all of it; so does a page
  // that is told nothing of its reach, or something off the list.
  assert.deepEqual(said(budget(iphone),{},{city:'sunset'}),['sunset 400 all'])
  for(const reached of [undefined,null,()=>undefined,()=>null,()=>'some',()=>{throw new Error('no city')}])
    assert.deepEqual(said(budget(iphone),{reached}),['manhattan 400 all'])
  // Asked for by hand: only that.
  assert.deepEqual(said(budget({...iphone,ask:'150'}),{reached:()=>'mid'}),['manhattan asked'])
  // Told twice: the last word counts, once.
  assert.deepEqual(run(r=>{
    r.budget(budget({cores:8}))
    r.budget(budget(iphone),{reached:()=>'base'})
  }).map(d=>d.events[0][1]),['manhattan 400 base'])
  // Not told, told of nothing the page knows, not allowed, or in no city.
  assert.equal(run(()=>{}).length,0)
  for(const none of [null,undefined,{},{bytes:NaN},{bytes:-1},{kind:'iphone'}])
    assert.equal(run(r=>r.budget(none)).length,0,JSON.stringify(none))
  assert.equal(run(r=>r.budget(budget(iphone)),{allowed:()=>false}).length,0)
  assert.equal(run(r=>r.budget(budget(iphone)),{city:'paris'}).length,0)
  // The note that a page is alive carries no budget: an ended page is
  // counted as it was.
  const store=tab()
  const first=life({store,city:'manhattan',cities,wall:()=>1e12})
  first.stage('input')
  assert.equal('b' in JSON.parse(store.getItem(key)),false)
  // The Worker counts every label a page can make.
  const {db,rows}=memory()
  const devices=[{cores:8},{low:true},{low:true,coarse:true},iphone]
  for(const city of cities)for(const device of devices)for(const ask of [null,'200'])for(const far of fills){
    const [packet]=run(r=>r.budget(budget({...device,ask}),{reached:()=>far}),{city})
    assert.equal((await vitals(post(packet),db,now,1)).status,204,packet.events[0][1])
  }
  assert.deepEqual([...new Set(rows().filter(r=>r.kind==='budget').map(r=>r.detail.split(' ')[1]))].sort(),['1600','400','800','asked'])
})

test('the page tells the tally its budget once its card is known',()=>{
  const main=readFileSync(new URL('../src/main.js',import.meta.url),'utf8')
  assert.equal(main.match(/report\?\.budget\(/g)?.length,1)
  assert.match(main,/\n  report\?\.budget\(means,\{apple:apple&&touch,reached:\(\)=>ctx\.island\?\.budget\.reached\}\)\n/)
})

test('a screen is one of Apple\'s short sides or none, a browser a Safari on the list, another, or none named',()=>{
  assert.deepEqual(sides,[320,360,375,390,393,402,414,420,428,430,440,744,768,810,820,834,1024,1032])
  assert.deepEqual(safaris,[15,16,17,18,19,26,27,28])
  for(const short of sides)assert.equal(side(short),'s'+short)
  for(const short of [0,1,319,321,376,389,412,600,1023,1033,1366,-390,390.5,NaN,Infinity,null,undefined,'390','s390',[390]])
    assert.equal(side(short),'s0',String(short))
  const iphone=version=>'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/'+version+' Mobile/15E148 Safari/604.1'
  for(const major of safaris){
    assert.equal(safari(iphone(major+'.0')),'v'+major)
    assert.equal(safari(iphone(major+'.3.1')),'v'+major)
    assert.equal(safari(iphone(String(major))),'v'+major)
  }
  // An iPad that asks for the desktop site names its Safari the same way.
  assert.equal(safari('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Safari/605.1.15'),'v26')
  // A version off the list is only that.
  for(const other of ['4.0','9.3','14.1','20.0','25.9','29.0','100.2','180','1.8','0'])assert.equal(safari(iphone(other)),'v0',other)
  // No version named: inside another app, or another browser on iOS.
  for(const none of ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148',
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/140.0.7339.101 Mobile/15E148 Safari/604.1',
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/143.0 Mobile/15E148 Safari/605.1.15',
    'Version/','Version/x','version/18.0','Version 18','',null,undefined,18])assert.equal(safari(none),'vapp',String(none))
  // Whatever it is given, each is a label the Worker takes.
  for(const short of [390,391,NaN,null])assert.match(side(short),/^s(?:0|390)$/)
})

test('an iPhone or iPad counts its screen and its Safari at its first frame, and again for a page the browser ended',async()=>{
  const iphone={low:true,coarse:true,cores:6,gpu:'apple'},ipad=iphone
  const agent='Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1'
  const apple={getExtension:()=>({UNMASKED_RENDERER_WEBGL:1}),getParameter:()=>'Apple GPU'}
  const note=died=>({died,stage(){},end(){}})
  // As the page does: the GPU family, then the budget, then the stages.
  const run=(means,etc={},order=['gpu','budget'],about={apple:true})=>{
    const sent=[]
    const report=tally({send:d=>sent.push(d),device:'phone',city:'manhattan',now:()=>3000,narrow:390,agent,...etc})
    for(const step of order)step==='gpu'?report.gpu(apple):report.budget(means,about)
    const before=sent.length
    for(const stage of ['page','scene','world','frame','frame','input'])report.stage(stage)
    const own=kind=>sent.filter(d=>d.events.some(e=>e[0]===kind))
    return {drew:own('drew'),gone:own('gone'),died:own('died'),budget:own('budget'),early:sent.slice(0,before)}
  }
  // The first frame: once, in a request of its own, beside the budget,
  // which is as it was.
  const first=run(budget(iphone))
  assert.deepEqual(first.drew,[{version:1,device:'phone',gpu:'apple',events:[['drew','manhattan s390 v18']]}])
  assert.deepEqual(first.budget,[{version:1,device:'phone',gpu:'apple',events:[['budget','manhattan 400 all']]}])
  assert.deepEqual(first.gone,[],'no page before it')
  assert.deepEqual(first.early,[],'nothing before the first frame')
  assert.deepEqual(run(budget(ipad),{device:'tablet',narrow:820,city:'sunset'}).drew.map(d=>[d.device,d.events[0][1]]),[['tablet','sunset s820 v18']])
  // With a budget asked for by hand, the same: the screen and the browser
  // are the device's.
  assert.deepEqual(run(budget({...iphone,ask:'150'})).drew.map(d=>d.events[0][1]),['manhattan s390 v18'])
  // A screen that is none of Apple's, and a page inside another app.
  assert.deepEqual(run(budget(iphone),{narrow:400,agent:'Mozilla/5.0 (iPhone) AppleWebKit/605.1.15 Mobile/15E148'}).drew.map(d=>d.events[0][1]),['manhattan s0 vapp'])
  assert.deepEqual(run(budget(iphone),{narrow:undefined,agent:undefined}).drew.map(d=>d.events[0][1]),['manhattan s0 vapp'])
  // The page before it, ended by the browser: once, in a request of its
  // own, with that page's city, as soon as the family and the class are
  // both known, whichever comes first. `died` is as it was.
  for(const order of [['gpu','budget'],['budget','gpu'],['gpu','gpu','budget','budget'],['budget','gpu','budget','gpu']]){
    const after=run(budget(iphone),{life:note('manhattan input 5 h500 crowd again')},order)
    assert.deepEqual(after.gone,[{version:1,device:'phone',gpu:'apple',events:[['gone','manhattan s390 v18']]}],order.join())
    assert.deepEqual(after.died,[{version:1,device:'phone',gpu:'apple',events:[['died','manhattan input 5 h500 crowd again']]}],order.join())
    assert.equal(after.early.length,2,order.join())
    assert.equal(after.drew.length,1,order.join())
  }
  assert.deepEqual(run(budget(ipad),{device:'tablet',narrow:1024,city:'manhattan',life:note('sunset start 0')}).gone.map(d=>d.events[0][1]),['sunset s1024 v18'])
  // Every other device counts neither, and tells of an ended page as
  // before, whatever its budget: one asked to hold what an iPhone does is none.
  for(const device of [{cores:8},{low:true},{low:true,coarse:true},{low:true,coarse:true,ask:'460'}])for(const about of [{apple:false},{}]){
    const other=run(budget(device),{life:note('manhattan input 5')},['gpu','budget'],about)
    assert.deepEqual([other.drew.length,other.gone.length,other.died.length,other.budget.length],[0,0,1,1],JSON.stringify(device))
  }
  // Nor does a page that was told no budget, one not allowed, or one in no city;
  // a page in no city still tells of the one before it.
  for(const none of [null,undefined,{},{bytes:NaN},{kind:'iphone'}]){
    const quiet=run(none,{life:note('manhattan input 5')})
    assert.deepEqual([quiet.drew.length,quiet.gone.length,quiet.died.length],[0,0,1],JSON.stringify(none))
  }
  const barred=run(budget(iphone),{life:note('manhattan input 5'),allowed:()=>false})
  assert.deepEqual([barred.drew.length,barred.gone.length,barred.died.length],[0,0,0])
  const lobby=run(budget(iphone),{life:note('manhattan input 5'),city:'paris'})
  assert.deepEqual([lobby.drew.length,lobby.gone.map(d=>d.events[0][1]).join()],[0,'manhattan s390 v18'])
  // Told again as no iPhone: the last word counts at the first frame.
  const sent=[]
  const report=tally({send:d=>sent.push(d),device:'phone',city:'manhattan',now:()=>3000,narrow:390,agent})
  report.budget(budget(iphone),{apple:true})
  report.budget(budget(iphone),{apple:false})
  for(const stage of ['page','scene','world','frame'])report.stage(stage)
  assert.equal(sent.filter(d=>d.events.some(e=>e[0]==='drew')).length,0)

  // The Worker counts every label the two make, and refuses what is off
  // the lists.
  const {db,rows}=memory()
  const labels=cities.flatMap(city=>[0,...sides].flatMap(short=>[0,...safaris,'app'].map(version=>city+' s'+short+' v'+version)))
  assert.equal(labels.length,2*19*10)
  for(const kind of ['drew','gone'])for(const label of labels)
    assert.equal((await vitals(post(page([[kind,label]])),db,now,1)).status,204,kind+' '+label)
  assert.equal(rows().filter(r=>r.kind==='drew').length,380)
  assert.equal(rows().filter(r=>r.kind==='gone').length,380)
  for(const short of [390,400,null])for(const text of [agent,'',null,'Version/99.1','Version/26.0'])for(const city of cities)
    assert.equal((await vitals(post(page([['drew',city+' '+side(short)+' '+safari(text)]])),db,now,1)).status,204)
  for(const packet of [...first.drew,...run(budget(iphone),{life:note('sunset frame 0')}).gone])
    assert.equal((await vitals(post(packet),db,now,1)).status,204)
  assert.deepEqual(rows().filter(r=>r.device==='phone'&&r.gpu==='apple').map(r=>[r.kind,r.detail,r.n]).sort(),
    [['drew','manhattan s390 v18',1],['gone','sunset s390 v18',1]])
  for(const kind of ['drew','gone'])for(const bad of ['manhattan','manhattan s390','manhattan v18','s390 v18','paris s390 v18','manhattan s391 v18',
    'manhattan s390 v14','manhattan s390 v18.5','manhattan s390 vApp','manhattan s390 v','manhattan s v18','manhattan 390 18','manhattan s390 v18 again',
    'manhattan s390  v18','manhattan v18 s390','manhattan s0390 v18','manhattan s390 v018','manhattan iphone s390 v18','manhattan s390 v18 b1'])
    assert.equal((await vitals(post(page([[kind,bad]])),db,now,1)).status,400,kind+' '+bad)
})

test('the page gives the tally its screen\'s short side and its user agent',()=>{
  const source=readFileSync(new URL('../src/vitals.js',import.meta.url),'utf8')
  assert.match(source,/\n    narrow:Math\.min\(screen\.width,screen\.height\),agent:navigator\.userAgent,\n/)
})


test('a page tells the heavy thing it is about to do before it begins, and the page after it counts it',async()=>{
  assert.deepEqual(acts,['size','tile','light','others','grow','sound','drop'])
  assert.equal(near,2000)
  assert.equal(often,250)
  const kept=tab(),writes=[]
  const store={...kept,setItem:(k,v)=>{if(k===key)writes.push(JSON.parse(v));kept.setItem(k,v)}}
  let wall=1e12
  const open=()=>life({store,city:'manhattan',cities,wall:()=>wall})
  const note=()=>JSON.parse(store.getItem(key))
  const first=open()
  first.stage('input')
  assert.deepEqual([note().a,note().w],['',0],'none yet')
  // Written at once, before the act: with when, and as the page's last word.
  wall+=1000
  let n=writes.length
  first.act('tile')
  assert.equal(writes.length,n+1)
  assert.deepEqual(note(),{city:'manhattan',stage:'input',at:1e12,t:1e12+1000,n:0,a:'tile',w:1e12+1000})
  // The same one again, soon: not written, and the note still tells of it.
  wall+=100
  first.act('tile')
  wall+=often-101
  first.act('tile')
  assert.equal(writes.length,n+1)
  assert.equal(note().w,1e12+1000)
  // Once the last writing is `often` old, written again.
  wall+=1
  first.act('tile')
  assert.equal(writes.length,n+2)
  assert.deepEqual([note().a,note().w,note().t],['tile',1e12+1000+often,1e12+1000+often])
  // Another is written at once, however soon, and so is the first after it.
  wall+=1
  first.act('light')
  assert.deepEqual([writes.length,note().a,note().w],[n+3,'light',wall])
  first.act('tile')
  assert.deepEqual([writes.length,note().a,note().w],[n+4,'tile',wall])
  // A beat writes the note too: the same act within `often` of it waits.
  wall+=1000
  first.beat()
  wall+=often-1
  first.act('tile')
  assert.deepEqual([writes.length,note().w],[n+5,wall-1000-often+1])
  // What is not an act is not kept.
  for(const none of ['bake','Tile','idle','crowd','',null,undefined,3,['tile']])first.act(none)
  assert.deepEqual([writes.length,note().a],[n+5,'tile'])
  // The page after it counts the act, last of all.
  assert.equal(open().died,'manhattan input 0 tile')

  // Each act, as the last thing begun before the page ended; after any other.
  for(const act of acts){
    const page=open()
    page.stage('frame')
    page.act(acts[(acts.indexOf(act)+1)%acts.length])
    wall+=10
    page.act(act)
    assert.equal(open().died,'manhattan frame 0 again '+act,act)
  }
  // Begun no more than `near` before the page's last word, it is counted;
  // older than that, the page was idle.
  store.removeItem(key)
  for(const [later,told] of [[0,'grow'],[1,'grow'],[near,'grow'],[near+1,'idle'],[60000,'idle']]){
    const page=open()
    page.stage('input')
    page.act('grow')
    wall+=later
    page.beat()
    assert.equal(open().died,'manhattan input '+lasted.findLast(edge=>later>=Number(edge)*1000)+' '+told,String(later))
    store.removeItem(key)
  }
  // Only a page that had drawn tells of one: the load does these too.
  for(const stage of reaches){
    const page=open()
    page.stage(stage)
    page.act('tile')
    assert.equal(open().died,'manhattan '+stage+' 0'+(['frame','input'].includes(stage)?' tile':''),stage)
    store.removeItem(key)
  }
  // Hidden, a page writes nothing; seen again, its note has its last act.
  const hidden=open()
  hidden.stage('input')
  hidden.hid()
  n=writes.length
  hidden.act('size')
  assert.equal(writes.length,n)
  assert.equal(store.getItem(key),null)
  hidden.seen()
  assert.deepEqual([note().a,note().w,note().t],['size',wall,wall])
  hidden.end()
  hidden.act('tile')
  assert.equal(store.getItem(key),null,'nor one that failed')

  // After every other word of the note, in this order.
  const full={city:'manhattan',stage:'input',at:wall-6000,t:wall,n:1,h:'500',c:1,a:'others',w:wall-500}
  store.setItem(key,JSON.stringify(full))
  assert.equal(open().died,'manhattan input 5 h500 crowd again others')
  // A note of a page from before the budget was one number told its arm
  // of a comparison: it is not told on.
  store.setItem(key,JSON.stringify({...full,b:2}))
  assert.equal(open().died,'manhattan input 5 h500 crowd again others')
  store.setItem(key,JSON.stringify(full))
  // A note as pages wrote before has no word of an act; one whose act is
  // off the list, or begun at no time the note could have, was idle.
  const {a,w,...old}=full
  for(const [more,told] of [[{},''],[{w:wall-500},''],[{a:5,w:wall-500},''],[{a:null,w:wall-500},''],[{a:'',w:0},' idle'],[{a:'tile'},' idle'],
    [{a:'tile',w:'soon'},' idle'],[{a:'tile',w:wall+1},' idle'],[{a:'tile',w:wall-near-1},' idle'],[{a:'walk',w:wall},' idle'],[{a:'idle',w:wall},' idle'],
    [{a:'tile',w:wall},' tile'],[{a:'tile',w:wall-near},' tile']]){
    store.setItem(key,JSON.stringify({...old,...more}))
    assert.equal(open().died,'manhattan input 5 h500 crowd again'+told,JSON.stringify(more))
  }

  // The tally hands an act to the note, and does without a note or with
  // one that keeps none.
  const heard=[]
  tally({send(){},city:'manhattan',life:{died:null,stage(){},end(){},act:name=>heard.push(name)}}).act('light')
  assert.deepEqual(heard,['light'])
  tally({send(){},city:'manhattan',life:{died:null,stage(){},end(){}}}).act('light')
  tally({send(){},city:'manhattan'}).act('light')
  // And it sends what the note before told as it is.
  const sent=[]
  tally({send:d=>sent.push(d),device:'phone',city:'manhattan',life:{died:'manhattan input 5 h500 b2 crowd again others',stage(){},end(){}}}).gpu(null)
  assert.deepEqual(sent,[{version:1,device:'phone',gpu:'none',events:[['died','manhattan input 5 h500 b2 crowd again others']]}])

  // The Worker takes every label with an act or idle after it, and each as
  // it was without; and refuses an act that is off the list or out of place.
  const {db,rows}=memory()
  for(const packet of sent)assert.equal((await vitals(post(packet),db,now,1)).status,204)
  assert.deepEqual(rows().map(r=>[r.device,r.gpu,r.kind,r.detail,r.n]),[['phone','none','died','manhattan input 5 h500 b2 crowd again others',1]])
  const labels=new Set()
  for(const city of cities)for(const stage of reaches)for(const band of lasted)for(const held of ['',' h0',' h1500'])for(const step of ['',' b0',' b4'])
    for(const more of ['',' again',' crowd',' crowd again'])for(const last of ['',...acts.map(act=>' '+act),' idle'])labels.add(city+' '+stage+' '+band+held+step+more+last)
  assert.equal(labels.size,2*6*10*3*3*4*9)
  for(const label of labels)assert.equal((await vitals(post(page([['died',label]])),db,now,1)).status,204,label)
  assert.equal(rows().filter(r=>r.kind==='died').length,labels.size+1)
  for(const bad of ['manhattan input 5 walk','manhattan input 5 bake','manhattan input 5 Tile','manhattan input 5 tile idle','manhattan input 5 tile tile',
    'manhattan input 5 tile again','manhattan input 5 tile crowd','manhattan input 5 idle b1','manhattan input 5 tile h500','manhattan input tile',
    'manhattan tile input 5','manhattan input 5  tile','manhattan input 5 tile ','manhattan input 5tile','manhattan input 5 crowd crowd'])
    assert.equal((await vitals(post(page([['died',bad]])),db,now,1)).status,400,bad)
})

test('each heavy act is told where it begins',()=>{
  const read=path=>readFileSync(new URL('../src/'+path,import.meta.url),'utf8')
  const main=read('main.js'),stage=read('render/index.js'),crowd=read('crowd/index.js'),figures=read('crowd/actors.js'),
    city=read('island/index.js'),sound=read('sound.js')
  // The level of detail, ahead of whoever makes anything again for it.
  assert.match(main,/\nconst report=proof\?null:vitals\(\)\n(?:\/\/.*\n)*quality\.on\(\(\)=>report\?\.act\('size'\)\)\n/)
  assert.ok(main.indexOf("quality.on(()=>report?.act('size'))")<main.indexOf('makeStage(opened.renderer'))
  // The picture's size, first in what makes it again.
  assert.match(stage,/\n  ctx\.resize=\(w,h\)=>\{\n    ctx\.act\?\.\('size'\)\n/)
  // A tile on its way to the card, and the light baked again: before each.
  assert.match(main,/\n    ctx\.act=report\.act\n/)
  assert.match(main,/report\.act\('tile'\)\n      try\{send\(meshes\)\}/)
  assert.match(main,/report\.act\('light'\)\n      rebake\(part\)/)
  // The others: before their lines and names are compiled, before they are
  // made, and before each lot of them is compiled.
  assert.equal(crowd.match(/\n\s+ctx\.act\?\.\('others'\)\n/g)?.length,2)
  assert.match(crowd,/ctx\.act\?\.\('others'\)\n  try\{\n    renderer\.setRenderTarget\(target\)\n    compiled=renderer\.compileAsync\(/)
  assert.match(crowd,/ctx\.act\?\.\('others'\)\n    characters=actors\(/)
  assert.match(figures,/light\.ctx\?\.act\?\.\('others'\)\n    try\{\n      renderer\.setRenderTarget\(target\)\n      compiled=renderer\.compileAsync\(/)
  // A builder started or let go in play, and parts of the city let go.
  assert.match(city,/\n    if \(regrow\?\.\(performance\.now\(\),ctx\.act\)\) regrow = null\n/)
  assert.match(city,/surplus\(spares,held-most\)\) \{\n      ctx\.act\?\.\('drop'\)\n/)
  // The audio clock, before it is made or started.
  assert.match(sound,/\n    act\?\.\('sound'\)\n    ctx \?\?= new AudioContext\(/)
  assert.match(main,/\nconst sound=createSound\(\{act:name=>report\?\.act\(name\)\}\)\n/)
})

test('a page counts the corner its card reads a flat field at, once at its first frame',async()=>{
  // The card as the page left it: with the switch and set to the first corner, with it and not set, without it.
  const card=(has,value)=>({getExtension:name=>name==='WEBGL_provoking_vertex'&&has?{}:name==='WEBGL_debug_renderer_info'?{UNMASKED_RENDERER_WEBGL:1}:null,
    getParameter:name=>name===0x8E4F?value:'Apple GPU'})
  assert.deepEqual(corners,['first','last'])
  assert.equal(corner(card(true,0x8E4D)),'first')
  assert.equal(corner(card(true,0x8E4E)),'last','a switch the page did not set')
  assert.equal(corner(card(false,0x8E4D)),'last','no switch: the parameter is not asked')
  assert.equal(corner({getExtension(){throw new Error('lost')}}),'last')
  assert.equal(corner(null),null,'no card at all')
  const run=(gl,etc={},about=null)=>{
    const sent=[]
    const report=tally({send:d=>sent.push(d),device:'phone',city:'manhattan',now:()=>3000,...etc})
    if(about)report.budget(budget({low:true,coarse:true,gpu:'apple'}),about)
    report.gpu(gl)
    for(const stage of ['page','scene','world','frame','frame','input'])report.stage(stage)
    return sent.filter(d=>d.events.some(e=>e[0]==='corner'))
  }
  assert.deepEqual(run(card(true,0x8E4D)),[{version:1,device:'phone',gpu:'apple',events:[['corner','manhattan first']]}])
  assert.deepEqual(run(card(false)).map(d=>d.events[0][1]),['manhattan last'])
  // An iPhone or iPad says its Safari too; a page with no card, or one that may not count, says nothing.
  const agent='Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1'
  assert.deepEqual(run(card(true,0x8E4D),{agent},{apple:true}).map(d=>d.events[0][1]),['manhattan first v18'])
  assert.deepEqual(run(card(false),{agent,city:'sunset'},{apple:true}).map(d=>d.events[0][1]),['sunset last v18'])
  assert.deepEqual(run(null),[])
  assert.deepEqual(run(card(true,0x8E4D),{allowed:()=>false}),[])
  assert.deepEqual(run(card(true,0x8E4D),{city:'paris'}),[])
  // The Worker takes each, and nothing else.
  const {db,rows}=memory()
  const labels=cities.flatMap(city=>corners.flatMap(c=>[city+' '+c,...['v0','vapp',...safaris.map(v=>'v'+v)].map(v=>city+' '+c+' '+v)]))
  for(const label of labels)assert.equal((await vitals(post(page([['corner',label]])),db,now,1)).status,204,label)
  assert.equal(rows().filter(r=>r.kind==='corner').length,labels.length)
  for(const bad of ['manhattan','first','manhattan middle','manhattan first v14','manhattan first s390 v18','paris first','manhattan first  v18','manhattan first last'])
    assert.equal((await vitals(post(page([['corner',bad]])),db,now,1)).status,400,bad)
  // The page reads what the renderer set (render/open.js) by the switch's own numbers.
  const open=readFileSync(new URL('../src/render/open.js',import.meta.url),'utf8')
  assert.match(open,/corner\?\.provokingVertexWEBGL\(corner\.FIRST_VERTEX_CONVENTION_WEBGL\)/)
})

test('a program the card will not link is told as an error, by its material\'s name',()=>{
  const vertex='#version 300 es\n#define SHADER_TYPE ShaderMaterial\n#define SHADER_NAME Island far walls\nvoid main(){}'
  const card=logs=>({getShaderSource:s=>s===vertex?vertex:null,getShaderInfoLog:s=>logs[s]??'',getProgramInfoLog:()=>logs.program??null})
  const said=unlinked(card({[vertex]:'ERROR: 0:12: no such function',program:'Vertex shader is not compiled.'}),{},vertex,'f')
  assert.equal(said,'Not linked: Island far walls: ERROR: 0:12: no such function')
  assert.match(describe(said),/^[\da-f]{8} Not linked: Island far walls: ERROR: 0:12: no such function$/)
  assert.equal(unlinked(card({f:'ERROR: in the fragment',program:'p'}),{},vertex,'f'),'Not linked: Island far walls: ERROR: in the fragment')
  assert.equal(unlinked(card({program:'Varyings do not match'}),{},vertex,'f'),'Not linked: Island far walls: Varyings do not match')
  assert.equal(unlinked(card({}),{},'other','f'),'Not linked: unnamed: ')
  // The renderer tells the page of each, and the page tells it on.
  const main=readFileSync(new URL('../src/main.js',import.meta.url),'utf8')
  assert.match(main,/opened\.renderer\.debug\.onShaderError=\(\.\.\.told\)=>\{const said=unlinked\(\.\.\.told\);console\.error\(said\);report\?\.error\(said\)\}/)
  // The same moment the renderer writes its own line at, and only there.
  const three=readFileSync(new URL('../node_modules/three/src/renderers/webgl/WebGLProgram.js',import.meta.url),'utf8')
  assert.match(three,/renderer\.debug\.onShaderError\( gl, program, glVertexShader, glFragmentShader \)/)
  assert.match(three,/'#define SHADER_NAME ' \+ parameters\.shaderName/)
})
