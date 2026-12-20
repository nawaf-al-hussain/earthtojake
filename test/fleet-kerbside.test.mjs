import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import * as T from 'three'
import {readPlan} from '../src/island/plan.js'
import {traffic} from '../src/island/traffic/routes.js'
import {fleet} from '../src/world/street/fleet.js'
import {optics} from '../src/world/street/light.js'
import {nearby} from '../src/world/street/nearby.js'

function random(seed) {
  let s = seed
  return () => (s = (s*16807)%2147483647)/2147483647
}
// A camera somewhere over (x, z), and what it sees.
function look(camera,x,z,r) {
  const yaw = r()*Math.PI*2, high = r() < .3 ? 40+r()*200 : 3+r()*8
  camera.position.set(x-8*Math.sin(yaw),high,z-8*Math.cos(yaw))
  camera.lookAt(x+60*Math.sin(yaw),3,z+60*Math.cos(yaw))
  camera.updateMatrixWorld()
  camera.matrixWorldInverse.copy(camera.matrixWorld).invert()
  return new T.Frustum().setFromProjectionMatrix(new T.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse))
}
// The cars a camera is handed where each is filed as a record of its own,
// {x, z, start, end}, as every parked car once was: those of each record
// within reach, in the order the grid gives them.
function byRecord(grid,viewer,frustum,reach) {
  const out = []
  for (const group of grid.visible(viewer,frustum)) for (const area of group) {
    if ((area.x-viewer.x)**2+(area.z-viewer.z)**2 > (reach+21)**2) continue
    for (let i = area.start; i < area.end; i++) out.push(i)
  }
  return out
}

test('the drawing grid hands back a number filed at a place where it handed back the record of it', () => {
  const r = random(23), records = nearby(338,28), numbers = nearby(338,28), places = []
  // Cars alone, far and wide and on both sides of zero, and among them a
  // row of several about one place, which stays a record in both.
  for (let i = 0; i < 20000; i++) {
    const x = (r()-.5)*5000, z = (r()-.5)*9000
    places.push([x,z])
    if (i%9 === 4) {
      const row = {x,z,start:100000+i,end:100003+i}
      records.add(row)
      numbers.add(row)
    } else {
      records.add({x,z,start:i,end:i+1})
      numbers.add(i,x,z)
    }
  }
  const camera = new T.PerspectiveCamera(44,390/844,.097,7800)
  let seen = 0
  for (let k = 0; k < 60; k++) {
    const [x,z] = places[Math.floor(r()*places.length)], frustum = look(camera,x,z,r)
    const old = records.visible(camera.position,frustum).map(group => group.map(item => item.end-item.start > 1 ? item : item.start))
    const now = numbers.visible(camera.position,frustum).map(group => [...group])
    assert.deepEqual(now,old)
    for (const group of now) seen += group.length
  }
  assert.ok(seen > 1000,'items seen: '+seen)
})

test('the fleet draws the same parked cars in the same order, each filed as its number', () => {
  const plan = readPlan(JSON.parse(readFileSync(new URL('../data/island/plan.json',import.meta.url),'utf8')))
  const parked = traffic(plan).parked, r = random(11)
  // Loading-dock trucks stay records, and share squares with the kerbs' cars.
  const trucks = [0,1,2,3,4].map(k => {
    const car = parked[Math.floor(r()*parked.length)]
    return {x:car.x+3+k,z:car.z-2,yaw:k}
  })
  const ticks = [], lights = optics(), quality = {crowd:1}
  fleet({scene:new T.Scene(),u:{time:{value:0}},quality,tick(fn) { ticks.push(fn) },material:() => new T.ShaderMaterial(),solid() {},
    parkedTrucks:trucks,
    mapTraffic:{cars:[],positions(out,t,meters,speed,motion,around,radius,active) { active.length = 0 },parked,lent:true}},[],lights)
  // The same cars as records, in the order the fleet files them: the
  // kerbs' cars from the first number, then the trucks after them all.
  const records = nearby(338,28)
  parked.forEach((car,i) => records.add({x:car.x,z:car.z,start:i,end:i+1}))
  trucks.forEach((truck,k) => records.add({x:truck.x,z:truck.z,start:parked.length+k,end:parked.length+k+1}))
  const camera = new T.PerspectiveCamera(44,390/844,.097,7800)
  let drawn = 0, docked = 0
  for (const crowd of [1,.5]) for (let k = 0; k < 40; k++) {
    // Now by a truck, now by any car.
    const at = k%8 === 0 ? trucks[k/8] : parked[Math.floor(r()*parked.length)], frustum = look(camera,at.x,at.z,r)
    quality.crowd = crowd
    for (const tick of ticks) tick(5+900*r(),1/60,camera,camera.position)
    const active = lights.traffic.active
    assert.deepEqual(active,byRecord(records,camera.position,frustum,317*crowd),'look '+k+' at crowd '+crowd)
    drawn += active.length
    docked += active.filter(i => i >= parked.length).length
  }
  assert.ok(drawn > 5000,'parked cars drawn: '+drawn)
  assert.ok(docked > 5,'trucks drawn: '+docked)
})
