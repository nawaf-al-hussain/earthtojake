import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
import {tally,describe,family,refusal,stages,families,devices,times,rates,cities,rated,starts,splits,earlies,steps,sinces,deeds,stills,busies,views,fixeds,settled,phases,spans,classes} from '../src/vitals.js'
import {budget,CLASSES} from '../src/budget.js'
import {vitals,sweep} from '../worker/vitals.js'
import {life,key,room,reaches,lasted,beat,recent,helds,bandOf} from '../src/alive.js'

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
  // Where the load's time went is tested on its own below.
  const report=tally({send:d=>{if(d.events[0][0]!=='took')sent.push(d)},device:'desktop',city:'manhattan',now:()=>4000})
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
    page([['split','view']]),page([['split','sideways 30']]),page([['split','manhattan view 30']]),page([['split','reach 12']]),
    page([['early','on']]),page([['early','maybe chosen']]),page([['early','on frame']]),page([['early','off frame 7']]),
    page([['early','on world 20']]),page([['early','manhattan on chosen']])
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

test('in Manhattan, how the squares were drawn goes out again with the rate, where chosen at random',async()=>{
  const {db,rows}=memory()
  for(const [city,how] of [['manhattan','view'],['manhattan','reach'],['manhattan','sideways'],['manhattan',null],['sunset','view']]){
    const sent=[]
    const report=tally({send:d=>sent.push(d),device:'phone',city})
    report.split(how)
    for(let i=0;i<16*(rated+1);i++)report.played(1/16)
    const want=[[['rate',city+' 15']]]
    if(splits.includes(how)&&city==='manhattan')want.push([['split',how+' 15']])
    want.push([['busy',city+' 15 0']])
    assert.deepEqual(sent.map(d=>d.events),want,city+' '+how)
    for(const d of sent)assert.equal((await vitals(post(d),db,now,1)).status,204)
  }
  assert.deepEqual(rows().filter(r=>r.kind==='split').map(r=>[r.device,r.detail,r.n]),
    [['phone','reach 15',1],['phone','view 15',1]])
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

test('in Manhattan, the early arm a page drew is counted as drawn, as chosen, at world and at the first frame with its time',async()=>{
  const {db,rows}=memory()
  for(const [city,how] of [['manhattan','on'],['manhattan','off'],['manhattan','sideways'],['manhattan',null],['sunset','on']]){
    const sent=[]
    let clock=0
    const report=tally({send:d=>sent.push(d),device:'phone',city,now:()=>clock})
    // Drawn before the page has a GPU: counted as drawn at once, with no
    // GPU family, and as chosen once it is known, under it.
    report.early(how)
    // Drawn once: a second draw changes nothing.
    if(earlies.includes(how))report.early(how==='on'?'off':'on')
    const counted=earlies.includes(how)&&city==='manhattan'
    assert.deepEqual(sent.map(d=>[d.gpu,d.events]),counted?[['none',[['early',how+' drawn']]]]:[],'only the draw before the GPU family is known')
    report.gpu({getExtension:()=>null,getParameter:()=>'Mali-G57'})
    report.stage('page')
    report.stage('scene')
    report.stage('world')
    clock=27000
    report.stage('frame')
    report.stage('frame')
    report.flush()
    const early=sent.filter(d=>d.events.some(e=>e[0]==='early'))
    assert.deepEqual(early.map(d=>d.events),counted?[[['early',how+' drawn']],[['early',how+' chosen']],[['early',how+' world']],[['early',how+' frame 40']]]:[],city+' '+how)
    if(counted)assert.ok(early.slice(1).every(d=>d.gpu!=='none'),'the later counts under the GPU family')
    // Each in a request of its own, beside the stages.
    for(const d of sent)assert.equal((await vitals(post(d),db,now,1)).status,204)
  }
  assert.deepEqual(rows().filter(r=>r.kind==='early').map(r=>[r.device,r.gpu,r.detail,r.n]),
    [['phone','mali','off chosen',1],['phone','none','off drawn',1],['phone','mali','off frame 40',1],['phone','mali','off world',1],
      ['phone','mali','on chosen',1],['phone','none','on drawn',1],['phone','mali','on frame 40',1],['phone','mali','on world',1]])
  // Nothing in them tells one page from another.
  for(const r of rows())assert.deepEqual(Object.keys(r),['day','device','gpu','kind','detail','n'])
})

test('an early arm drawn after the GPU family is known is counted at once',()=>{
  const sent=[]
  const report=tally({send:d=>sent.push(d),device:'tablet',city:'manhattan'})
  report.gpu(null)
  report.early('off')
  assert.deepEqual(sent.map(d=>d.events),[[['early','off drawn']],[['early','off chosen']]])
  const quiet=[]
  const blocked=tally({send:d=>quiet.push(d),device:'tablet',city:'manhattan',allowed:()=>false})
  blocked.gpu(null)
  blocked.early('on')
  blocked.stage('world')
  assert.deepEqual(quiet,[])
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
  assert.deepEqual(JSON.parse(store.getItem(key)),{city:'manhattan',stage:'start',at:1e12,t:1e12,n:0})
  wall+=3000
  page.stage('page')
  page.stage('nowhere')
  wall+=beat
  page.beat()
  assert.deepEqual(JSON.parse(store.getItem(key)),{city:'manhattan',stage:'page',at:1e12+3000,t:1e12+3000+beat,n:0})
  page.hid()
  assert.equal(store.getItem(key),null,'hidden: a page ended now is not counted')
  page.beat()
  page.stage('scene')
  assert.equal(store.getItem(key),null,'nor while it stays hidden')
  wall+=60000
  page.seen()
  assert.deepEqual(JSON.parse(store.getItem(key)),{city:'manhattan',stage:'scene',at:1e12+3000+beat,t:wall,n:0})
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
  assert.equal(second.died,'manhattan input 5')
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
  assert.equal(after.died,'manhattan input 5 crowd')
  after.stage('frame')
  assert.equal(JSON.parse(town.getItem(key)).c,undefined)
  wall+=1000
  assert.equal(enter().died,'manhattan frame 0 again')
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
  assert.equal(last.died,'manhattan input 0')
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
    assert.deepEqual(JSON.parse(store.getItem(key)),{city:'manhattan',stage:'world',at:1e12,t:wall,n:0,h:band})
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
  assert.equal(second.died,'manhattan input 5 h500')
  second.holds(()=>250*MB)
  second.stage('page')
  wall+=700
  const third=open()
  assert.equal(third.died,'manhattan page 0 h200 again')
  // With the crowd, the band comes before that word.
  store.setItem(room,'in')
  third.holds(()=>610*MB)
  third.stage('frame')
  assert.deepEqual(JSON.parse(store.getItem(key)),{city:'manhattan',stage:'frame',at:wall,t:wall,n:1,h:'600',c:1})
  wall+=100
  assert.equal(open().died,'manhattan frame 0 h600 crowd again')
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

test('the Worker counts a device\'s budget by class, and still takes the steps an older build sent',async()=>{
  const {db,rows}=memory()
  assert.deepEqual(classes,['full','light','phone','small','ipad','iphone'])
  // Every class, in each city, and a budget asked for by hand; and every
  // class with the steps an older build sent.
  const budgets=cities.flatMap(city=>[...classes.flatMap(kind=>['','-0','-1','-2'].map(step=>city+' '+kind+step)),city+' asked'])
  assert.equal(budgets.length,50)
  for(const label of budgets)assert.equal((await vitals(post(page([['budget',label]])),db,now,1)).status,204,label)
  assert.equal(rows().filter(r=>r.kind==='budget').length,50)
  assert.equal((await vitals(post(page([['budget','manhattan iphone-1']])),db,now,1)).status,204)
  assert.deepEqual(rows().filter(r=>r.detail==='manhattan iphone-1').map(r=>[r.device,r.gpu,r.kind,r.n]),[['phone','adreno','budget',2]])
  for(const bad of ['manhattan','iphone-1','iphone','manhattan iphone-3','manhattan iphone-','manhattan iphone-01','manhattan iphone 1',
    'manhattan watch-0','paris phone-0','manhattan asked-1','manhattan phone-1 asked','manhattan phone-0.75','manhattan 225','manhattan phone-1 b1'])
    assert.equal((await vitals(post(page([['budget',bad]])),db,now,1)).status,400,bad)
  // A page the browser ended: every label it took before, and each again
  // with the step an older build sent, after the band and before the crowd.
  const labels=new Set()
  for(const city of cities)for(const stage of reaches)for(const band of lasted)for(const held of ['',...helds.map(edge=>' h'+edge)])
    for(const step of ['',' b1',' b2'])for(const more of ['',' again',' crowd',' crowd again'])labels.add(city+' '+stage+' '+band+held+step+more)
  assert.equal(labels.size,3*5280)
  for(const label of labels)assert.equal((await vitals(post(page([['died',label]])),db,now,1)).status,204,label)
  for(const detail of ['manhattan input 5 b0','manhattan input 5 b3','manhattan input 5 b','manhattan input 5 b1 b2','manhattan input 5 b1 h500',
    'manhattan input 5 crowd b1','manhattan input 5 again b1','manhattan input b1','manhattan input 5 h500b1','manhattan input 5  b1','manhattan b1 input 5'])
    assert.equal((await vitals(post(page([['died',detail]])),db,now,1)).status,400,detail)
})

test('a page counts its device\'s budget once at its first frame, on its own',async()=>{
  const iphone={low:true,coarse:true,cores:6,gpu:'apple',screen:[390,844]}
  const run=(tell,etc={})=>{
    const sent=[]
    const report=tally({send:d=>sent.push(d),device:'phone',city:'manhattan',now:()=>3000,...etc})
    tell(report)
    report.gpu(null)
    for(const stage of ['page','scene','world','frame','frame','input'])report.stage(stage)
    return sent.filter(d=>d.events.some(e=>e[0]==='budget'))
  }
  assert.deepEqual(run(r=>r.budget(budget(iphone))),[{version:1,device:'phone',gpu:'none',events:[['budget','manhattan iphone']]}])
  assert.deepEqual(run(r=>r.budget(budget({cores:8})),{city:'sunset'}).map(d=>d.events[0][1]),['sunset full'])
  // Asked for by hand: only that.
  assert.deepEqual(run(r=>r.budget(budget({...iphone,ask:'150'}))).map(d=>d.events[0][1]),['manhattan asked'])
  // Told twice: the last word counts, once.
  assert.deepEqual(run(r=>{
    r.budget(budget({...iphone,gpu:''}))
    r.budget(budget(iphone))
  }).map(d=>d.events[0][1]),['manhattan iphone'])
  // Not told, told of nothing the page knows, not allowed, or in no city.
  assert.equal(run(()=>{}).length,0)
  for(const none of [null,undefined,{},{kind:'watch'},{kind:'Phone'}])
    assert.equal(run(r=>r.budget(none)).length,0,JSON.stringify(none))
  assert.equal(run(r=>r.budget(budget(iphone)),{allowed:()=>false}).length,0)
  assert.equal(run(r=>r.budget(budget(iphone)),{city:'paris'}).length,0)
  // The note that a page is alive carries no budget: an ended page is
  // counted as it was.
  const store=tab()
  const first=life({store,city:'manhattan',cities,wall:()=>1e12})
  first.stage('input')
  assert.equal('b' in JSON.parse(store.getItem(key)),false)
  // The page knows the classes the budget has, and the Worker counts every
  // label they make.
  assert.deepEqual(classes,Object.keys(CLASSES))
  const {db,rows}=memory()
  const devices={full:{},light:{low:true},phone:{low:true,coarse:true,memory:8},small:{low:true,coarse:true,memory:4},
    ipad:{...iphone,screen:[820,1180]},iphone}
  for(const city of cities)for(const [kind,device] of Object.entries(devices))for(const ask of [null,'200']){
    const means=budget({...device,ask})
    assert.equal(means.kind,kind)
    const [packet]=run(r=>r.budget(means),{city})
    assert.equal(packet.events[0][1],city+' '+(ask?'asked':kind))
    assert.equal((await vitals(post(packet),db,now,1)).status,204,packet.events[0][1])
  }
  assert.deepEqual(rows().filter(r=>r.kind==='budget').map(r=>r.detail).sort(),
    cities.flatMap(city=>[...classes.map(kind=>city+' '+kind),city+' asked']).sort())
})

test('the page tells the tally its budget once its card is known',()=>{
  const main=readFileSync(new URL('../src/main.js',import.meta.url),'utf8')
  assert.equal(main.match(/report\?\.budget\(/g)?.length,1)
  assert.match(main,/\n  report\?\.budget\(means\)\n/)
})
