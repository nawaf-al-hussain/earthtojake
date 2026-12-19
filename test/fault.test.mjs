import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,readdirSync} from 'node:fs'
import {looker,byQuarter,quarters} from '../src/render/fault.js'
import {steps,tally} from '../src/vitals.js'

// A context as an iPad's browser runs it: failed work marks the connection
// when it ends, and the page hears of it, a turn later, only once a new
// drawing buffer is made.
function ipad(heard){
  const gl={space:'srgb',made:0,failing:false,marked:false,lost:false,errors:[],
    finish(){if(this.failing)this.marked=true},
    getError(){return this.errors.shift()??0},
    isContextLost(){return this.lost},
    buffer(){this.made++;if(this.marked&&!this.lost){this.lost=true;setTimeout(heard,0)}},
    get drawingBufferColorSpace(){return this.space},
    set drawingBufferColorSpace(s){if(s!==this.space){this.space=s;this.buffer()}}}
  return gl
}
// A load that names its steps as they begin, in the order given; the size
// changes as two of them do.
const resized=new Set(['drawn','picture'])
async function load(fails,{memory=false,own='srgb',late=0,order=steps,long=1000}={}){
  let clock=0
  const sent=[],report=tally({send:d=>sent.push(d),device:'tablet',city:'sunset',now:()=>clock})
  const gl=ipad(()=>{clock+=late;report.lost()}),sizes=[]
  gl.space=own
  const step=looker(gl,report)
  report.begin(order[0])
  for(const [k,name] of order.slice(0,-1).entries()){
    clock+=long
    if(name===fails){gl.failing=true;if(memory)gl.errors.push(1285)}
    const next=order[k+1],alive=!gl.lost
    await step(next,resized.has(next)?()=>{sizes.push(next);gl.buffer()}:null)
    if(next==='picture'&&alive)assert.equal(gl.space,own,'the page\'s own colour space again')
    if(gl.lost)await new Promise(r=>setTimeout(r,2))
  }
  return {gl,sizes,rows:sent.flatMap(d=>d.events).filter(e=>e[0]==='loss').map(e=>e[1]).filter(d=>d.startsWith('at '))}
}

test('a loss is counted under the step whose work failed, whichever it is',async()=>{
  for(const step of steps.slice(0,-1))for(const own of ['srgb','display-p3'])for(const long of [1000,5]){
    const {rows,sizes}=await load(step,{own,long})
    assert.deepEqual(rows,['at '+step+' sunset'],step)
    assert.deepEqual(sizes,['drawn','picture'],'the sizes change as they would')
  }
})

test('the steps can run in another order, or only some of them, and keep their names',async()=>{
  const early=['made','programs','sent 25','sent 100','player','baked','drawn','picture']
  for(const step of early.slice(0,-1))assert.deepEqual((await load(step,{order:early})).rows,['at '+step+' sunset'],step)
})

test('a card with no memory left is counted once under its step, beside the loss',async()=>{
  assert.deepEqual((await load('sent 75',{memory:true})).rows,['at sent 75 sunset memory','at sent 75 sunset'])
})

test('a load with nothing wrong counts nothing, and makes a buffer a look and one more where the size changes',async()=>{
  const {rows,gl}=await load(null)
  assert.deepEqual(rows,[])
  assert(gl.made<=steps.length-1+resized.size,'made '+gl.made)
})

test('a browser without the colour space is not looked at; a lost one is left alone',async()=>{
  assert.equal(looker({},{}),null)
  assert.equal(looker(null,{}),null)
  const gl=ipad(()=>{}),step=looker(gl,{look(){throw new Error('look')},memory(){throw new Error('memory')},begin(){throw new Error('begin')}})
  gl.lost=true
  let resized=0
  await step('baked')
  await step('drawn',()=>resized++)
  assert.equal(resized,1,'its own change of size all the same')
  assert.equal(gl.made,0)
})

test('a city sent in batches begins a step each quarter',async()=>{
  for(const [batches,expected] of [[37,quarters.slice(1)],[4,quarters.slice(1)],[2,['sent 75']],[1,['sent 100']]]){
    const seen=[],each=byQuarter(async s=>seen.push(s))
    // The last share is all of it: the next step is the load's to name.
    for(let k=1;k<=batches;k++)if(k<batches||batches===1)await each(k/batches)
    assert.deepEqual(seen,expected,batches+' batches')
    await each(1)
    assert(seen.length<=3)
  }
})

test('what names a step has a name of its own on the stage, there on every device',()=>{
  const root=new URL('../src/',import.meta.url),read=f=>readFileSync(new URL(f,root),'utf8')
  const name=read('main.js').match(/await ctx\.(\w+)\('picture'/)?.[1]
  assert(name)
  const sets=readdirSync(root,{recursive:true}).filter(f=>f.endsWith('.js')&&new RegExp('\\bctx\\.'+name+'\\s*=[^=]').test(read(f)))
  assert.deepEqual(sets,['main.js'],'set where the browser is one to look at, and nowhere else')
  assert.match(read('main.js'),/looker\(opened\.renderer\.getContext\(\),report\)/,'told to the count itself, which the tests above use')
  assert.match(read('render/index.js'),new RegExp('\\n    async '+name+'\\(name,remake\\)'),'made with the stage')
  for(const f of ['main.js','world.js','island/index.js'])for(const [,used] of read(f).matchAll(/await ctx\.(\w+)\('(?:sent 25|baked|player|programs|drawn|turned|picture)'/g))assert.equal(used,name,f)
})


test('the load names only steps that are counted, and each of them once a city',()=>{
  const read=f=>readFileSync(new URL('../src/'+f,import.meta.url),'utf8'),named=f=>[...read(f).matchAll(/ctx\.step\('([^']+)'/g)].map(m=>m[1])
  for(const city of ['world.js','island/index.js'])
    assert.deepEqual(['made',...named(city),...quarters.slice(1),...named('main.js')].sort(),[...steps].sort(),city)
})
