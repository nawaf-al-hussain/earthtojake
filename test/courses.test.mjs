// Courses players make: the link that carries one, the maker's bench, the
// figure's flight, the city's checks on where orbs go, the start orb, and a
// run through one.
import test from 'node:test'
import assert from 'node:assert/strict'
import {Vector3,Scene} from 'three'

const stored=new Map()
globalThis.localStorage={getItem:k=>stored.get(k)??null,setItem:(k,v)=>stored.set(k,String(v)),removeItem:k=>stored.delete(k)}
globalThis.__SITE__={origin:'https://example.com',title:'swing city'}
const {encode,decode,fragment,linkCity,nameOf,MOST,RADIUS,SPACING,LONGEST,FEET}=await import('../src/game/courses/code.js')
const {layout,crowding,CLEAR}=await import('../src/game/courses/layout.js')
const {raceOf,floors,MARGIN}=await import('../src/game/courses/course.js')
const {flight,along,CRUISE,TOP,RISE,FALL}=await import('../src/game/courses/flight.js')
const {marks}=await import('../src/game/courses/marks.js')
const {inside,startOrb}=await import('../src/game/courses/start.js')
const {world,edgesOf,admit,INSET,TILE}=await import('../src/game/courses/place.js')
const {geometry}=await import('../src/game/motion/geometry.js')
const {createRoutes}=await import('../src/game/routes.js')
const loop=await import('../src/game/routes/course.js')
const island=await import('../src/game/routes/manhattan.js')

// A course spread along a line: orb i 60 m on from the last, rising and falling.
const line=(n,from={x:94,y:460,z:294})=>({city:'sunset',start:from,
  orbs:Array.from({length:n},(_,i)=>({x:from.x-40-60*i,y:Math.round(40+20*Math.sin(i)),z:from.z-30*(i%3)}))})

// The link's bytes, written here from the format's description alone, so a
// test can make what the game itself would never write.
const DIGITS='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
function pack(numbers,{city='s',format=1,spoil=false,extra=[]}={}){
  const bytes=[]
  for(const n of numbers){let z=n<0?-2*n-1:2*n;while(z>=128){bytes.push(z%128|128);z=Math.floor(z/128)}bytes.push(z)}
  bytes.push(...extra)
  let h=0x811c9dc5
  for(const b of bytes)h=Math.imul(h^b,16777619)>>>0
  bytes.push((h>>>24^h>>>8)&255^(spoil?1:0),(h>>>16^h)&255)
  let text=''
  for(let i=0;i<bytes.length;i+=3){
    const n=bytes[i]<<16|(bytes[i+1]??0)<<8|(bytes[i+2]??0)
    for(let k=0;k<Math.min(3,bytes.length-i)+1;k++)text+=DIGITS[n>>(18-6*k)&63]
  }
  return format+city+'.'+text
}

test('a course goes into a link and comes back the same',()=>{
  const made=line(8)
  const code=encode(made)
  assert.match(code,/^1s\.[A-Za-z0-9_-]+$/)
  const back=decode(code)
  assert.equal(back.city,'sunset')
  assert.deepEqual(back.start,made.start)
  assert.deepEqual(back.orbs,made.orbs)
  assert.equal(back.code,code)
  // Every point keeps its tenths of a metre.
  const fine=decode(encode({city:'manhattan',start:{x:.85,y:519.1,z:4.3},orbs:[{x:35.42,y:280.6,z:-43}]}))
  assert.deepEqual(fine.start,{x:.9,y:519.1,z:4.3})
  assert.deepEqual(fine.orbs,[{x:35.4,y:280.6,z:-43}])
  assert.equal(fine.city,'manhattan')
  // Far apart, across the island: still the same.
  const far={city:'manhattan',start:{x:-5800,y:-19.2,z:2600},orbs:[{x:15100,y:300,z:-2600},{x:-5800,y:-10,z:2600}]}
  assert.deepEqual(decode(encode(far)).orbs,far.orbs)
})

test('thirty orbs make a link of a few hundred characters',()=>{
  const near=encode(line(MOST))
  // At the farthest steps a city allows, every orb across the island and back.
  const far=encode({city:'manhattan',start:{x:0,y:519,z:0},orbs:Array.from({length:MOST},(_,i)=>({x:i%2?15000:-6000,y:i%2?500:-15,z:i%2?3000:-3000}))})
  console.log('30 orbs:',near.length,'characters along a street,',far.length,'at the farthest steps')
  assert(near.length < 260,near.length)
  assert(far.length < LONGEST,far.length)
})

test('the address names the course, and its city before anything loads',()=>{
  const code=encode(line(3))
  assert.equal(fragment('#c='+code),code)
  assert.equal(fragment('#c='+code+'&x=1'),code)
  assert.equal(fragment('#x=1'),null)
  assert.equal(fragment(''),null)
  assert.equal(linkCity('#c='+code),'sunset')
  assert.equal(linkCity('#c=1m.AAAA'),'manhattan')
  assert.equal(linkCity('#c=2m.AAAA'),null)
  assert.equal(linkCity('#c=1x.AAAA'),null)
  assert.equal(linkCity(undefined),null)
  // The same course is the same name, another course another.
  assert.equal(nameOf(code),nameOf(code))
  assert.notEqual(nameOf(code),nameOf(encode(line(4))))
})

test('a broken or hostile link is refused, never thrown on',()=>{
  const good=encode(line(5))
  const refused=[
    undefined,null,42,{},'', 'x', '1s.', '1s', '1s.@@@@', '1s.AAAA', '1s.A',
    good.replace('1s.','2s.'), good.replace('1s.','1q.'), good.replace('1s.','1S.'),
    good.slice(0,-1), good.slice(0,-4), good+'A', good+'AAAA', good.replace(/.$/,c=>c === 'A' ? 'B' : 'A'),
    good.replace('.','..'), good+'\n', ' '+good, good.replace(/[A-Z]/,'%'),
    // Characters past what a link may hold, whatever they say.
    '1s.'+'A'.repeat(LONGEST)
  ]
  for (const text of refused) assert.equal(decode(text),null,String(text).slice(0,40))
  // A good check over bad contents: no orbs, more than the most, a count
  // with too few orbs behind it, a number longer than any course needs,
  // and bytes left over.
  const s=[940,4600,2940]
  assert.equal(decode(pack([...s,0])),null)
  assert.equal(decode(pack([...s,MOST+1,...Array.from({length:3*(MOST+1)},()=>40)])),null)
  assert.equal(decode(pack([...s,1000000,1,1,1])),null)
  assert.equal(decode(pack([...s,3,1,1,1])),null)
  assert.equal(decode(pack([...s,1],{extra:[255,255,255,255,1,0,0]})),null)
  assert.equal(decode(pack([...s,1,40,40,40,7])),null)
  assert.ok(decode(pack([...s,1,40,40,40])))
  // A broken check, another format, another city.
  assert.equal(decode(pack([...s,1,40,40,40],{spoil:true})),null)
  assert.equal(decode(pack([...s,1,40,40,40],{format:2})),null)
  assert.equal(decode(pack([...s,1,40,40,40],{city:'q'})),null)
  // Far past any city, or under the ground, or over the sky.
  assert.equal(decode(pack([300000,4600,2940,1,0,0,0])),null)
  assert.equal(decode(pack([...s,1,300000,0,0])),null)
  assert.equal(decode(pack([...s,1,0,-6000,0])),null)
  assert.equal(decode(pack([...s,1,0,9000,0])),null)
  // Thousands of tries at random text: each refused or a course in bounds.
  let seed=7
  const random=()=>(seed=Math.imul(seed,48271)%2147483647)/2147483647
  for (let i=0;i<4000;i++){
    const text='1s.'+Array.from({length:4+Math.floor(random()*200)},()=>DIGITS[Math.floor(random()*64)]).join('')
    const course=decode(text)
    if (course) assert(course.orbs.length >= 1 && course.orbs.length <= MOST)
  }
})

test('the link never holds more than the most orbs, nor none',()=>{
  assert.equal(encode(line(MOST+1)),null)
  assert.equal(encode({...line(1),orbs:[]}),null)
  assert.equal(encode({...line(1),city:'atlantis'}),null)
  assert.equal(encode({...line(2),orbs:[{x:30000,y:0,z:0}]}),null)
  assert.equal(decode(encode(line(MOST))).orbs.length,MOST)
})

test('the bench takes a start first, then orbs in order, and gives back only the last',()=>{
  let changes=0
  const bench=layout({},()=>changes++)
  // Nothing goes before the start, and the start is an orb like the rest:
  // only the city's own checks stand in its way (place.js).
  assert.equal(bench.start,null)
  assert.equal(bench.refuse({x:100,y:20,z:0}),null)
  assert.equal(bench.add({x:100,y:20,z:0}),-1)
  assert.equal(changes,0)
  assert.equal(bench.begin({x:.04,y:40.02,z:0}),true)
  assert.deepEqual(bench.start,{x:0,y:40,z:0},'to the decimetre, as an orb')
  assert.equal(bench.begin({x:50,y:0,z:0}),false,'one start')
  const at=i=>({x:100+60*i,y:20.44,z:0})
  for (let i=0;i<6;i++) assert.equal(bench.add(at(i)),i)
  assert.deepEqual(bench.orbs.map(o=>o.x),[100,160,220,280,340,400])
  assert.deepEqual(bench.orbs[0],{x:100,y:20.4,z:0},'to the decimetre, as the link holds it')
  // Too near another, or the start: refused, and nothing changes. The
  // start keeps the orbs' own spacing.
  const before=changes
  assert.equal(bench.add({x:101,y:25,z:10}),-1)
  assert.deepEqual(bench.refuse({x:101,y:25,z:10}),{why:'near',orb:0})
  assert.deepEqual(bench.refuse({x:0,y:40,z:SPACING-1}),{why:'start'})
  assert.equal(bench.refuse({x:0,y:40,z:-SPACING-1}),null)
  assert.equal(changes,before)
  // Delete last: the last orb each time, then the start, then nothing.
  assert.equal(bench.drop(),'orb')
  assert.deepEqual(bench.orbs.map(o=>o.x),[100,160,220,280,340])
  for (let i=0;i<5;i++) assert.equal(bench.drop(),'orb')
  assert.equal(bench.count,0)
  assert.equal(bench.drop(),'start')
  assert.equal(bench.start,null)
  assert.equal(bench.drop(),null)
  // Start over: back to nothing at all.
  bench.begin({x:0,y:40,z:0})
  bench.add(at(0))
  const cleared=changes
  assert.equal(bench.clear(),true)
  assert.equal(changes,cleared+1)
  assert.equal(bench.start,null)
  assert.equal(bench.count,0)
  assert.equal(bench.clear(),false,'nothing to clear')
  // Orbs kept without a start come back as nothing.
  assert.equal(layout({orbs:[at(0)]}).count,0)
})

test('the bench holds the most orbs and no more',()=>{
  const bench=layout({start:{x:0,y:0,z:0}})
  for (let i=0;i<MOST;i++) assert.equal(bench.add({x:50+40*i,y:20,z:0}),i)
  assert(bench.full)
  assert.equal(bench.add({x:-500,y:20,z:0}),-1)
  assert.deepEqual(bench.refuse({x:-500,y:20,z:0}),{why:'full'})
  // Nor does a saved course past the most come back with more.
  assert.equal(layout({start:{x:0,y:0,z:0},orbs:Array.from({length:40},(_,i)=>({x:40*i,y:0,z:0}))}).count,MOST)
  assert.equal(crowding([{x:0,y:0,z:0}],{x:SPACING-1,y:0,z:0}),0)
  assert.equal(crowding([{x:0,y:0,z:0}],{x:SPACING+1,y:0,z:0}),-1)
})

// A small city: one tower, its street and a river, in the old city's frame.
const tower={x:0,y:30.8,z:0,w:40,h:100,d:40,tag:'building'}
function city(){
  const ctx={shapes:[tower],crossing:true,borough:true,expanded:true}
  const geo=geometry(ctx,new Vector3())
  return world(ctx,{geo,cast:geo.cast})
}

test('the city keeps orbs in the open air, inside its edges and over its streets',()=>{
  const here=city()
  assert.equal(here.orb({x:0,y:30,z:0}),'solid','inside the tower')
  assert.equal(here.orb({x:0,y:81.5,z:0}),'low','on its roof')
  assert.equal(here.orb({x:0,y:90,z:0}),null,'over its roof')
  assert.equal(here.orb({x:60,y:-18.6,z:0}),'low','on the street')
  // Where a player stands, an orb goes round the middle of their body,
  // wherever the decimetre it is kept to falls.
  for (const off of [-.05,0,.05]) {
    assert.equal(here.orb({x:60,y:-19.2+FEET+off,z:0}),null,'round a player on the street')
    assert.equal(here.orb({x:0,y:80.8+FEET+off,z:0}),null,'round a player on a roof')
  }
  assert.equal(here.orb({x:60,y:-5,z:0}),null,'over the street')
  assert.equal(here.orb({x:60,y:-19,z:-400}),'low','in the river')
  assert.equal(here.orb({x:60,y:-12,z:-400}),null,'over the river')
  assert.equal(here.orb({x:60,y:600,z:0}),'high')
  assert.equal(here.orb({x:5000,y:40,z:0}),'edge')
  assert.equal(here.orb({x:940,y:40,z:0}),'edge','within the inset')
  assert.equal(here.orb({x:900,y:40,z:0}),null)
  // The inland quarter, past the far edge, is in; beside it is not.
  assert.equal(here.orb({x:0,y:40,z:1500}),null)
  assert.equal(here.orb({x:940,y:40,z:1500}),'edge')
  // What is under a point: a roof, the street, or the river.
  assert.equal(here.under(5,120,5).y,80.8)
  assert.deepEqual(here.under(60,30,0),{y:-19.2,water:false})
  assert.equal(here.under(60,30,-400).water,true)
})

test('the figure flies where the view looks, and a held boost builds and fades',()=>{
  const step=(f,hands,yaw,pitch,seconds)=>{for(let t=0;t<seconds;t+=1/60)f.step(1/60,hands,yaw,pitch);return f.velocity}
  // Level and straight ahead: along -z at cruise.
  const f=flight()
  let v=step(f,{y:1},0,0,2)
  assert(Math.abs(v.z+CRUISE)<.5 && Math.abs(v.x)<1e-6 && Math.abs(v.y)<1e-6)
  // Looking down, forward goes down as well: no fixed height.
  f.reset()
  v=step(f,{y:1},0,.6,2)
  assert(v.y<-.5*CRUISE && Math.abs(v.length()-CRUISE)<.5)
  // Back goes the other way; the sides stay level whatever the pitch.
  f.reset()
  v=step(f,{x:1},Math.PI/2,.9,2)
  assert(Math.abs(v.z+CRUISE)<.5 && Math.abs(v.y)<1e-6,'turned a quarter left, right is -z')
  f.reset()
  v=step(f,{y:-1,z:1},0,0,2)
  assert(v.z>0 && v.y>0 && Math.abs(v.length()-CRUISE)<.5,'two at once no faster than one')
  // A boost ramps up rather than jumping, reaches the top, and eases off.
  f.reset()
  step(f,{y:1},0,0,1)
  const speeds=[]
  for(let t=0;t<RISE+1;t+=.25)speeds.push(step(f,{y:1,boost:true},0,0,.25).length())
  assert(speeds[0]<2*CRUISE,'no jump in speed')
  for(let i=1;i<speeds.length;i++)assert(speeds[i]>=speeds[i-1]-1e-9)
  assert(Math.abs(speeds.at(-1)-TOP)<TOP*.03)
  const fading=[]
  for(let t=0;t<FALL+1;t+=.1)fading.push(step(f,{y:1},0,0,.1).length())
  for(let i=1;i<fading.length;i++)assert(fading[i]<=fading[i-1]+1e-9)
  assert(fading[1]>CRUISE*2,'eases out')
  assert(Math.abs(fading.at(-1)-CRUISE)<1)
  // Let go, it stops in a few seconds.
  v=step(f,{},0,0,3)
  assert.equal(v.length(),0)
  // The way a view looks.
  const d=along(0,0)
  assert.deepEqual([d.x,d.y,d.z].map(n=>Math.round(n*1e6)/1e6),[-0,-0,-1])
  assert(along(.3,Math.PI/2-1e-9).y<-.999)
})

test('the start orb is gold, and not drawn while the figure is inside it, in the maker or a race',()=>{
  const scene=new Scene(),ctx={scene,u:{time:{value:0}}}
  const drawn=marks(ctx)
  const start={x:0,y:40,z:0}
  const aimed=()=>scene.children.find(o=>o.name === 'Course aim')
  const orb=()=>scene.children.find(o=>o.name === 'Course start')
  // Inside: the body's middle, a metre over its feet, within the radius.
  drawn.draw({orbs:[],start,next:null,body:{x:0,y:39,z:0}})
  assert.equal(orb().visible,false)
  assert(inside(start,{x:RADIUS-1,y:39,z:0}) && !inside(start,{x:RADIUS+.1,y:39,z:0}))
  assert(!inside(start,{x:0,y:40+RADIUS-1,z:0}),'above it, out')
  // Outside: there, at its size, gold.
  drawn.draw({orbs:[],start,next:null,body:{x:0,y:39,z:-RADIUS-2}})
  assert.equal(orb().visible,true)
  assert.equal(orb().scale.x,RADIUS)
  const {hot}=orb().material.uniforms
  assert(hot.value.x > hot.value.z*3,'gold')
  // The next one, to be the start, is gold too where it can go.
  drawn.draw({orbs:[],start:null,next:{kind:'start',point:{x:0,y:40,z:-50},ok:true},body:{x:0,y:39,z:0}})
  const aim=scene.children.find(o=>o.name === 'Course aim')
  assert(aim.visible && aim.material.uniforms.hot.value.x > aim.material.uniforms.hot.value.z*3)
  assert.equal(orb().visible,false,'no start yet')
  // Nothing is drawn for the next while the one just placed is too near.
  drawn.draw({orbs:[],start,next:{kind:'orb',point:{x:0,y:40,z:3},ok:false,soon:true},body:{x:0,y:39,z:3}})
  assert.equal(aimed().visible,false)
  drawn.hide()
  assert(scene.children.every(o=>!o.visible))
  // The race's own, the same: hidden from inside, gold from outside, and
  // gone with the race.
  const race=new Scene(),own=startOrb({scene:race,u:{time:{value:0}}})
  own.show(start,{x:0,y:39,z:0})
  assert.equal(own.mesh.visible,false)
  own.show(start,{x:0,y:39,z:RADIUS+5})
  assert(own.mesh.visible && own.mesh.material.uniforms.hot.value.x > own.mesh.material.uniforms.hot.value.z*3)
  own.show(null)
  assert.equal(own.mesh.visible,false)
  own.dispose()
  assert.equal(race.children.length,0)
})

test('a link is raced only where its city can hold it',()=>{
  const within=edgesOf({crossing:true,borough:true,expanded:true})
  const rules={spacing:SPACING,clear:CLEAR}
  assert.equal(admit(decode(encode(line(8))),within,rules),null)
  assert.equal(admit({start:{x:94,y:460,z:294},orbs:[{x:5000,y:40,z:0}]},within,rules),'edge')
  assert.equal(admit({start:{x:5000,y:0,z:0},orbs:[{x:0,y:40,z:0}]},within,rules),'edge')
  assert.equal(admit({start:{x:0,y:0,z:0},orbs:[{x:300,y:-40,z:0}]},within,rules),'height')
  assert.equal(admit({start:{x:0,y:0,z:0},orbs:[{x:300,y:40,z:0},{x:310,y:40,z:0}]},within,rules),'near')
  assert.equal(admit({start:{x:0,y:0,z:0},orbs:[{x:10,y:0,z:0}]},within,rules),'start')
  assert.equal(admit({start:{x:0,y:0,z:0},orbs:[{x:CLEAR+.5,y:0,z:0}]},within,rules),null)
  assert.equal(admit({start:{x:0,y:-21,z:0},orbs:[{x:100,y:0,z:0}]},within,rules),'height','under the street')
  assert.equal(admit({start:{x:0,y:600,z:0},orbs:[{x:100,y:0,z:0}]},within,rules),'height')
  // The island's edges, as it sets them.
  const island=edgesOf({crossing:true,edges:[['x',-6378,1],['x',15662,-1],['z',-3364,1],['z',3350,-1]]})
  assert(island(15000,0,INSET) && !island(16000,0,INSET))
})

test('a link holds the start orb by the feet under its middle, so a start can be round a player standing',()=>{
  // Its feet on a roof.
  const old=pack([940,4600,2940,1,-400,-4200,-500])
  const course=decode(old)
  assert.deepEqual(course.start,{x:94,y:460+FEET,z:294})
  assert.deepEqual(course.orbs,[{x:54,y:40,z:244}])
  assert.equal(encode(course),old,'read and written again, the same link')
  // A start orb anywhere in the air goes and comes back the same, and any
  // change to it changes the link.
  const made={city:'sunset',start:{x:94,y:300,z:294},orbs:[{x:40,y:60,z:250}]}
  assert.deepEqual(decode(encode(made)).start,made.start)
  assert.notEqual(encode({...made,start:{...made.start,y:301}}),encode(made))
  // Still raced: the start orb round a player standing on the street, and
  // one on the highest roof.
  const within=edgesOf({crossing:true,borough:true,expanded:true})
  const rules={spacing:SPACING,clear:CLEAR}
  for (const y of [-19.2,550]) {
    const ground=decode(encode({city:'sunset',start:{x:60,y:y+FEET,z:0},orbs:[{x:60,y:40,z:-24}]}))
    assert.equal(admit(ground,within,rules),null,'from '+y)
  }
  // A published course's floors count from the start orb's edge.
  const {fastest}=floors({start:{x:0,y:40,z:0},orbs:[{x:0,y:40,z:-232}]})
  assert.equal(fastest[0],Math.floor(100*(232-2*RADIUS-2*MARGIN)/200))
})

test('the cities\' courses keep their start on the summit roof, the clock from the same moment',()=>{
  // The rule before the start was an orb: within the roof's edge on the
  // ground plan and not dropped 8 m below it.
  for (const own of [loop,island]) {
    const {start}=own
    const before=p=>Math.hypot(p.x-start.x,p.z-start.z) < start.r && p.y > start.y-8
    let seed=7,started=0
    const random=()=>(seed=Math.imul(seed,48271)%2147483647)/2147483647
    for (let run=0;run<200;run++) {
      const routes=createRoutes({shapes:[],waterAt:()=>false},own)
      const position=new Vector3(start.x,start.y,start.z),motor={position,velocity:new Vector3(),action:{mode:'ground'}}
      const v=new Vector3((random()-.5)*14,(random()-.3)*12,(random()-.5)*14)
      let t=0,left=-1,clock=-1
      for (let i=0;i<400 && clock < 0;i++) {
        position.addScaledVector(v,1/60)
        v.y-=9.8/60
        if (random() < .02) v.y=Math.abs(v.y)+random()*9
        routes.step(t+=1/60,1/60,motor,{})
        if (left < 0 && i > 0 && !before(position)) left=i
        if (routes.state === 'run') clock=i
      }
      assert.equal(clock,left,'run '+run)
      if (clock > 0) started++
    }
    assert(started > 150,'most runs leave the roof: '+started)
  }
})

test('a run through a player course takes its orbs in order, timed and kept apart',()=>{
  const made=decode(encode(line(6)))
  const own=raceOf(made,loop)
  assert.equal(own.rings.length,6)
  assert(own.rings.every(r=>r[3] === RADIUS && r[4] === 'sphere'))
  assert.deepEqual(own.start,{...made.start,r:RADIUS,orb:true})
  const routes=createRoutes({shapes:[],waterAt:()=>false},own)
  const position=new Vector3(),motor={position,velocity:new Vector3(),action:{mode:'air'}}
  let t=0
  const at=(x,y,z,dt=1/60)=>{position.set(x,y,z);routes.step(t+=dt,dt,motor,{})}
  const through=([x,y,z,r])=>{at(x-r-6,y-1,z,.5);at(x,y-1,z,.2);at(x+r+6,y-1,z,.2)}
  const news=()=>{const all=[];for(let n;(n=routes.poll());)all.push(n);return all}
  const {start}=made
  at(start.x,start.y,start.z)
  at(start.x,start.y,start.z)
  assert.equal(routes.state,'ready')
  // Inside the orb, the clock waits: on its floor, or high in it.
  at(start.x,start.y-RADIUS+.5,start.z)
  at(start.x+RADIUS-2,start.y,start.z)
  assert.equal(routes.state,'ready')
  // The body's middle out of it, and the clock runs.
  at(start.x-RADIUS-1,start.y-1,start.z)
  assert.equal(routes.state,'run')
  // Out of order: the third orb, then the second, count for nothing.
  through(own.rings[2])
  through(own.rings[1])
  assert.equal(routes.mark,0)
  // In order, each counts once, and the last ends the run.
  const passed=[]
  for (const ring of own.rings) {
    through(ring)
    passed.push(routes.mark)
  }
  assert.deepEqual(passed,[1,2,3,4,5,6])
  assert.equal(routes.state,'done')
  const heard=news().filter(n=>n.type === 'pass').map(n=>n.index)
  assert.deepEqual(heard,[0,1,2,3,4,5])
  assert.equal(routes.result.splits.length,6)
  assert(routes.result.splits.every((s,i,a)=>s > (a[i-1] ?? 0)))
  // Kept under the course's own key, never the city's.
  assert.equal(routes.result.version,'made-'+nameOf(made.code))
  assert(stored.has('rook-race-made-'+nameOf(made.code)))
  assert(!stored.has('rook-race-'+loop.version))
})

test('a test run starts without the city\'s title card, and a course let go of goes quietly',()=>{
  const made=decode(encode(line(3)))
  const ctx={shapes:[],waterAt:()=>false}
  assert.equal(createRoutes(ctx,raceOf(made,loop)).titled,true)
  const trial=createRoutes(ctx,raceOf(made,loop,{label:'Test run',titled:false}))
  assert.equal(trial.titled,false)
  // Never drawn, it has nothing on the page to take away.
  trial.dispose()
  trial.dispose()
})

test('the page reads a link\'s city as the link writes it, and drops the link for the other city',async()=>{
  const map=await import('../src/map.js')
  const format=await import('../src/island/format.js')
  assert.equal(TILE,format.TILE)
  for (const city of ['sunset','manhattan']) {
    const code=encode({...line(3),city})
    assert.equal(map.linkedMap('#c='+code),city)
    assert.equal(map.linkedMap('#c='+code),linkCity('#c='+code))
    // The link's city wins over the one kept in the browser.
    stored.set('swing-map',city === 'sunset' ? 'manhattan' : 'sunset')
    assert.equal(map.chosenMap('','#c='+code),city)
  }
  assert.equal(map.linkedMap('#x'),null)
  assert.equal(map.linkedMap('#c=9m.AAAA'),null)
  stored.set('swing-map','sunset')
  assert.equal(map.chosenMap('','#c=9m.AAAA'),'sunset')
  // Choosing the other city leaves the course behind: it is this city's.
  assert.equal(map.cityAddress('manhattan','https://example.com/?ref=1#c='+encode(line(2))),'https://example.com/?ref=1')
  assert.equal(map.cityAddress('manhattan','https://example.com/#x'),'https://example.com/#x')
  stored.clear()
})
