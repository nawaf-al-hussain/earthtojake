// The big map: north up in both cities, pan and zoom that keep the ground
// under the pointer, the names that fit at each view, where every name
// stands and where it came from, and when the map opens and closes.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { project, unproject, matrix, fit, span, keep, zoom, pan, named, place, ranks, streets, measureBar,
  door, runs, onward, squares, CELL } from '../src/game/routes/plot.js'
import * as island from '../src/game/routes/places/manhattan.js'
import * as sunset from '../src/game/routes/places/sunset.js'
import * as manhattanCourse from '../src/game/routes/manhattan.js'
import * as loop from '../src/game/routes/course.js'

const view = (north,more={}) => ({x:0,z:0,s:.5,width:800,height:600,north,...more})
const near = (a,b,e=1e-6) => a.every((v,i)=>Math.abs(v-b[i]) < e)

test('north is up and east to its right, in each city',()=>{
  // Manhattan: up the island (+x) is up, the East River (+z) on the right.
  const m = view(manhattanCourse.north)
  assert.deepEqual(project(m,100,0),[400,250])
  assert.deepEqual(project(m,0,100),[450,300])
  // Sunset City: inland (+z) is up, and +x, where the race's West Side
  // runs, on the left.
  const s = view(loop.north)
  assert.deepEqual(project(s,0,100),[400,250])
  assert.deepEqual(project(s,100,0),[350,300])
  // Round the right way: north, then east, is clockwise on the screen.
  for (const north of [manhattanCourse.north,loop.north,[.6,.8]]) {
    const v = view(north), [ax,ay] = project(v,north[0],north[1]), [bx,by] = project(v,-north[1],north[0])
    assert(ay < 300 && Math.abs(ax-400) < 1e-9 && bx > 400 && Math.abs(by-300) < 1e-9,String(north))
  }
})

test('a point goes to the map and back, and the canvas transform agrees',()=>{
  for (const north of [[1,0],[0,1],[.6,.8],[-.28,.96]]) {
    const v = view(north,{x:123,z:-456,s:.37})
    for (const [x,z] of [[0,0],[500,-20],[-3000,2200]]) {
      const [px,py] = project(v,x,z)
      assert(near(unproject(v,px,py),[x,z],1e-6))
      const [a,b,c,d,e,f] = matrix(v)
      assert(near([a*x+c*z+e,b*x+d*z+f],[px,py],1e-6))
    }
  }
})

test('the whole city fits, and the map stays on it within its zoom',()=>{
  const box = [-5878,-2664,15162,2650]
  // Up the island, its 21 km length runs up the map.
  assert.deepEqual(span(box,[1,0]),[5314,21040])
  assert.deepEqual(span(box,[0,1]),[21040,5314])
  const s = fit(box,[1,0],390,700,12)
  assert(Math.abs(s-(700-24)/21040) < 1e-9)
  // Never past the closest, nor smaller than the whole, nor off the city:
  // its edge comes no further in than the map's (800 by 600, here 400 by
  // 300 m across at the closest).
  const v = keep(view([1,0],{x:99999,z:-99999,s:50}),box,[s,2])
  assert.deepEqual([v.x,v.z,v.s],[15162-150,-2664+200,2])
  assert.equal(keep(view([1,0],{s:1e-9}),box,[s,2]).s,s)
  // Zoomed out past the box one way, the box moves about but stays whole
  // on the map that way: here 16 km across for its 5.3.
  const out = keep(view([1,0],{x:9000,z:2000,s:.05}),box,[.01,2])
  assert.deepEqual([out.x,out.z],[9000,2000])
  assert.equal(keep(view([1,0],{x:9000,z:9000,s:.05}),box,[.01,2]).z,box[1]+8000)
  assert.equal(keep(view([1,0],{x:9000,z:-9000,s:.05}),box,[.01,2]).z,box[3]-8000)
  // Sunset City's north is +z, its east -x: dragged far east, its west
  // edge, x 1030, stops at the map's left edge, 20 km west of the middle.
  const wide = keep(view([0,1],{x:-30000,z:0,s:.02}),[-1000,-1300,1030,1800],[.01,2])
  assert.deepEqual([wide.x,wide.z],[1030-20000,0])
})

test('zooming keeps the ground under the pointer, panning moves it with the pointer',()=>{
  for (const north of [[1,0],[0,1]]) {
    const v = view(north,{x:40,z:70,s:.3})
    const under = unproject(v,610,120)
    const z = zoom(v,2.5,610,120,[.01,2])
    assert(Math.abs(z.s-.75) < 1e-12)
    assert(near(unproject(z,610,120),under,1e-9))
    // The limits hold, and still about the pointer.
    const most = zoom(v,1000,610,120,[.01,2])
    assert.equal(most.s,2)
    assert(near(unproject(most,610,120),under,1e-9))
    const p = pan(v,100,100,160,40)
    assert(near(unproject(p,160,40),unproject(v,100,100),1e-9))
  }
})

// Names of a fixed size: 10 pixels a letter, 14 high.
const measure = label => [label.name.length*10,14]

test('the names show by rank as the map comes closer, and districts give way at street level',()=>{
  const labels = named([['Area',0,0,'area',1],['Big sight',0,-300,'sight',2],['Small sight',0,300,'sight',3]])
  const shown = s => place(labels,view([0,1],{s}),measure).map(p=>p.label.name)
  assert.deepEqual(shown(.05),['Area'])
  assert.deepEqual(shown(ranks[2]*1.5),['Area','Big sight'])
  assert.deepEqual(shown(ranks[3]*1.5).sort(),['Area','Big sight','Small sight'])
  // Each fades in over a third more zoom past its start.
  const fade = s => place(labels,view([0,1],{s}),measure).find(p=>p.label.name === 'Big sight')?.fade
  assert.equal(fade(ranks[2]*.99),undefined)
  assert(Math.abs(fade(ranks[2]*7/6)-.5) < 1e-9)
  assert.equal(fade(ranks[2]*2),1)
  // Down at the streets the districts fade, and are gone.
  assert(!shown(streets[1]).includes('Area'))
  const half = place(labels,view([0,1],{s:(streets[0]+streets[1])/2}),measure).find(p=>p.label.name === 'Area')
  assert(Math.abs(half.fade-.5) < 1e-9)
})

test('a name that would cover one placed before it is left out, and none goes off the map or under a button',()=>{
  // Both rank 1 and 40 m apart: the first given wins. The second shows
  // again once the map comes close enough to part them.
  const labels = named([['First',0,0,'area',1],['Second',0,40,'area',1],['Far',0,2000,'area',1],
    ['Water',0,-80,'water',1],['Sight',400,0,'sight',2]])
  let names = place(labels,view([0,1],{s:.2}),measure).map(p=>p.label.name)
  assert(names.includes('First') && !names.includes('Second'))
  assert(!names.includes('Far'),'off the map')
  names = place(labels,view([0,1],{s:.8}),measure).map(p=>p.label.name)
  assert(names.includes('First') && names.includes('Second'))
  // A lower rank never pushes out a higher one, whatever the order given.
  const ranked = place(named([['Minor',0,0,'sight',3],['Major',0,0,'area',1]]),view([0,1],{s:.5}),measure)
  assert.deepEqual(ranked.map(p=>p.label.name),['Major'])
  // A sight's name stands to the right of its point, the rest centred on it.
  const at = place(labels,view([0,1],{s:.8}),measure)
  const sight = at.find(p=>p.label.name === 'Sight'), first = at.find(p=>p.label.name === 'First')
  assert.deepEqual(sight.box,[sight.x-6,sight.y-7,sight.x+9+50,sight.y+7])
  assert.deepEqual(first.box,[first.x-25,first.y-7,first.x+25,first.y+7])
  // A name that would stand under the player steps to the other side of its
  // dot, or below its point.
  const [sx,sy] = project(view([0,1],{s:.8}),400,0), [ax,ay] = project(view([0,1],{s:.8}),0,0)
  const aside = place(labels,view([0,1],{s:.8}),measure,{taken:[[sx+20,sy-13,sx+46,sy+13],[ax-13,ay-13,ax+13,ay+13]]})
  const moved = aside.find(p=>p.label.name === 'Sight'), below = aside.find(p=>p.label.name === 'First')
  assert.equal(moved.side,'left')
  assert.deepEqual(moved.box,[sx-9-50,sy-7,sx+6,sy+7])
  assert.equal(below.dy,26)
  // A sight the player stands on keeps its name, a little further off.
  const on = place(labels,view([0,1],{s:.8}),measure,{taken:[[sx-13,sy-13,sx+13,sy+13]],player:[sx,sy]})
    .find(p=>p.label.name === 'Sight')
  assert.deepEqual([on.side,on.gap,on.box],['right',20,[sx+17,sy-7,sx+71,sy+7]])
  // Standing a little to its right, the name starts further right still.
  const by = place(labels,view([0,1],{s:.8}),measure,{taken:[[sx-9,sy-13,sx+17,sy+13]],player:[sx+4,sy]})
    .find(p=>p.label.name === 'Sight')
  assert.deepEqual([by.side,by.gap],['right',24])
  // Boxes kept clear, such as the zoom buttons, take no name.
  assert.deepEqual(place(labels,view([0,1],{s:.8}),measure,{taken:[[0,0,800,600]]}),[])
  // No two placed boxes overlap.
  const boxes = place(named(island.places),view(manhattanCourse.north,{s:.05,width:390,height:700}),label=>[label.name.length*8,16])
    .map(p=>p.box)
  for (let i = 0; i < boxes.length; i++) for (let j = 0; j < i; j++) {
    const [a,b] = [boxes[i],boxes[j]]
    assert(!(a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1]),'overlap')
  }
})

test('the scale bar is a round length near its width',()=>{
  assert.equal(measureBar(.2),500)
  assert.equal(measureBar(.09),1000)
  assert.equal(measureBar(2),50)
  assert.equal(measureBar(.02),5000)
})

test('the map opens from play or the pause menu and closes back to where it came from',()=>{
  assert.deepEqual(door({}),{open:'play'})
  assert.deepEqual(door({paused:true,viewing:'menu'}),{open:'menu'})
  assert.deepEqual(door({showing:true,from:'play',paused:true,viewing:'atlas'}),{close:'play'})
  assert.deepEqual(door({showing:true,from:'menu',paused:true,viewing:'atlas'}),{close:'menu'})
  // From the Map page's View map, back to that page.
  assert.deepEqual(door({showing:true,from:'map',paused:true,viewing:'atlas'}),{close:'map'})
  // Not over the results card, the leaderboard or a panel, not between a
  // finish and its card, and not in a city with no map.
  for (const viewing of ['race','panel']) assert.equal(door({paused:true,viewing}),null)
  assert.equal(door({finished:true}),null)
  assert.equal(door({able:false}),null)
})

test('the water is drawn as few rectangles, and every building falls in one square in order',()=>{
  // Sunset City's river: one band across the whole city.
  const band = runs((x,z)=>z > -662 && z < -135,[-1000,-1300,1030,1800],4)
  assert.equal(band.length,4)
  // Cells of 4 m from z -1300, wet where their middles are.
  assert.deepEqual(Array.from(band),[-1000,-660,1032,-136])
  // The river runs on past the city at both ends, the 32-bit corners too.
  const city = [-1093.7,-1301.3,1030.2,1800.6]
  const river = onward(runs((x,z)=>z > -662 && z < -135,city,4),city)
  assert.equal(river.length,4)
  assert.deepEqual([river[0] < -9e4,river[1] > -700,river[2] > 9e4,river[3] < -100],[true,true,true,true])
  // A pond in the middle stays where it is.
  assert.deepEqual(Array.from(onward(new Float32Array([0,0,10,10]),city)),[0,0,10,10])
  // A pond and a channel beside it, and nothing past the edge.
  const pond = runs((x,z)=>Math.hypot(x,z) < 30 || x > 90,[-50,-50,100,50],5)
  for (let i = 0; i < pond.length; i += 4) assert(pond[i] >= -50 && pond[i+2] <= 100)
  assert(pond.length/4 < 25)
  const blocks = new Float32Array([0,0,5,5,0,10, 600,10,5,5,0,20, 10,20,5,5,0,30, 610,0,5,5,0,40])
  const g = squares(blocks,[0,0,1000,1000])
  assert.equal(g.cols,Math.ceil(1000/CELL))
  const first = 0, second = 2
  assert.deepEqual(Array.from(g.order.subarray(g.start[first],g.start[first+1])),[0,2])
  assert.deepEqual(Array.from(g.order.subarray(g.start[second],g.start[second+1])),[1,3])
  assert.equal(g.start.at(-1),4)
})

// The island's own data, read as the game reads it.
const data = path => new URL('../data/island/'+path,import.meta.url)
const index = JSON.parse(readFileSync(data('index.json')))
const { decodeBase } = await import('../src/island/format.js')
const raw = readFileSync(data(index.files.base))
const unzipped = gunzipSync(raw)
const base = decodeBase(unzipped.buffer.slice(unzipped.byteOffset,unzipped.byteOffset+unzipped.byteLength))
const inside = (r,x,z) => {
  let c = false
  for (let i = 0, n = r.length, j = n-2; i < n; j = i, i += 2) {
    const [xi,zi,xj,zj] = [r[i],r[i+1],r[j],r[j+1]]
    if ((zi > z) !== (zj > z) && x < (xj-xi)*(z-zi)/(zj-zi)+xi) c = !c
  }
  return c
}
const land = base.filter(s=>s.kind === 0).flatMap(s=>s.rings)
const onLand = (x,z) => land.reduce((c,r)=>c !== inside(r,x,z),false)
const parks = base.filter(s=>s.kind === 1)

test('Manhattan names stand where the island data puts them',async ()=>{
  const { landmarks } = await import('../src/island/landmarks/index.js')
  const { STATUE } = await import('../src/island/water/liberty.js')
  const { BROOKLYN } = await import('../src/island/water/index.js')
  const { frame } = await import('../tools/island/project.mjs')
  const labels = named(island.places)
  const at = name => { const l = labels.find(l=>l.name === name); assert(l,name); return [l.x,l.z] }
  // The landmarks the island builds: at their own entry's point.
  const built = {'Empire State Building':'empire','Chrysler Building':'chrysler','Times Square':'times',
    'Grand Central':'grand','Rockefeller Center':'rockefeller','Flatiron Building':'madison','Hudson Yards':'hudson',
    'The High Line':'highline-5','One World Trade Center':'one-wtc','Woolworth Building':'woolworth',
    '432 Park Avenue':'park432','Wall Street':'wall-40'}
  for (const [name,id] of Object.entries(built)) {
    const entry = landmarks.find(l=>l.id === id)
    assert(entry,id)
    assert(Math.hypot(at(name)[0]-entry.at[0],at(name)[1]-entry.at[1]) < 1.5,name)
  }
  assert(near(at('Statue of Liberty'),STATUE.at,1))
  // The bridges at the middle of their river spans, from the modules that lay them.
  const [tx,tz] = BROOKLYN.manhattanTower, [dx,dz] = BROOKLYN.towardBrooklyn
  assert(near(at('Brooklyn Bridge'),[tx+243*dx,tz+243*dz],1.5))
  for (const name of ['Brooklyn Bridge','Manhattan Bridge','Williamsburg Bridge','Queensboro Bridge'])
    assert(!onLand(...at(name)),name+' is over the water')
  // Each bridge's deck crosses the island's shore.
  for (const [x0,z0,x1,z1] of island.ways) assert(onLand(x0,z0) !== onLand(x1,z1),'a deck that does not leave the island')
  // The parks: at the middle of a park in the island's land file.
  for (const l of labels.filter(l=>l.kind === 'park'))
    assert(parks.some(p=>inside(p.rings[0],l.x,l.z)),l.name+' is not in a park')
  // The neighbourhoods on the island, the water off it.
  for (const l of labels.filter(l=>l.kind === 'area')) assert(onLand(l.x,l.z),l.name+' is not on the island')
  for (const l of labels.filter(l=>l.kind === 'water')) assert(!onLand(l.x,l.z),l.name+' is not on the water')
  // Each neighbourhood falls in the stretch of the island the data names
  // around it (index.json's bands, south to north).
  const bandOf = x => index.bands.filter(b=>b.from === null || x >= b.from).at(-1).name
  const expected = {'Financial District':'Financial District','Tribeca':'Tribeca, SoHo and Chinatown',
    'SoHo':'Tribeca, SoHo and Chinatown','Chinatown':'Tribeca, SoHo and Chinatown','Midtown':'Midtown',
    'Harlem':'Harlem','Washington Heights':'Washington Heights and Inwood','Inwood':'Washington Heights and Inwood'}
  for (const [name,band] of Object.entries(expected)) assert.equal(bandOf(at(name)[0]),band,name)
  // A neighbourhood's published point, taken into the frame as the tools do.
  const f = index.frame, toFrame = frame(f.origin[0],f.origin[1],f.bearing*Math.PI/180,f.shift)
  assert(near(at('Midtown'),toFrame(-73.9840,40.7549),1))
  assert(near(at('Harlem'),toFrame(-73.9465,40.8116),1))
})

test('Sunset City names are the game\'s own and stand where the city puts them',()=>{
  const labels = named(sunset.places)
  const at = name => { const l = labels.find(l=>l.name === name); assert(l,name); return [l.x,l.z] }
  // The summit is the race's start; the bridge's middle lies on its deck.
  assert.deepEqual(at('The Summit'),[loop.start.x,loop.start.z])
  const [x0,z0,x1,z1] = sunset.ways[0]
  const [bx,bz] = at('The Bridge'), t = ((bx-x0)*(x1-x0)+(bz-z0)*(z1-z0))/((x1-x0)**2+(z1-z0)**2)
  assert(t > 0 && t < 1 && Math.hypot(x0+t*(x1-x0)-bx,z0+t*(z1-z0)-bz) < 2)
  // The river's name on the river, the far bank across it, the rest on the near side.
  const wet = (x,z) => z > -662 && z < -135
  assert(wet(...at('The River')) && wet(...at('Air Tram')) && wet(...at('The Bridge')))
  assert(at('The Far Bank')[1] < -662)
  for (const name of ['Downtown','The Heights','The Mills','West Side','Raised Park','Clock Tower'])
    assert(at(name)[1] > -135,name)
  // The race's legs give the districts the HUD shows.
  for (const leg of ['Downtown','West Side']) assert(loop.legs.some(l=>l.name === leg),leg)
  assert(loop.legs.some(l=>l.name === 'The Bridge'))
  // The signs painted in the city.
  const signs = ['src/world/rail/station/paint.js','src/world/rail/yard/paint.js']
    .map(f=>readFileSync(new URL('../'+f,import.meta.url),'utf8')).join('\n')
  for (const name of ['Bell Slip','Kiln Gardens']) assert(signs.includes(name),name)
  assert(signs.includes('WEST SLIP'))
  // The README's words.
  const readme = readFileSync(new URL('../README.md',import.meta.url),'utf8')
  for (const words of ['summit','far bank','air tram','mooring masts','waterfront','river','bridge'])
    assert(readme.includes(words),words)
})

test('the names are few and small',()=>{
  for (const city of [island,sunset]) {
    assert(city.places.length <= 60)
    for (const [name,x,z,kind,rank] of city.places) {
      assert(typeof name === 'string' && name.length <= 24,name)
      assert(Number.isFinite(x) && Number.isFinite(z))
      assert(['area','water','park','sight','line'].includes(kind),name)
      assert([1,2,3].includes(rank),name)
    }
  }
  for (const file of ['manhattan','sunset'])
    assert(readFileSync(new URL('../src/game/routes/places/'+file+'.js',import.meta.url)).length < 5000)
})
