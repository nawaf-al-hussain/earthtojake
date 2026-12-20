import test from 'node:test'
import assert from 'node:assert/strict'
import {BoxGeometry,Group,Mesh,MeshBasicMaterial,Vector3} from 'three'
import {BESIDE,foremost,under,UNDER} from '../src/island/perf/order.js'

const box = (w = 10,h = 10,d = 10,options = {}) => new Mesh(new BoxGeometry(w,h,d),new MeshBasicMaterial(options))

test('the land goes after all that stands on it, the water last, both before the sky',() => {
  const [land,water] = ['land','water'].map(kind => under(box(),kind).renderOrder)
  assert.ok(0 < land && land < water && water < 1000)
  // Every mesh of a group; nothing at all where there was nothing to lay.
  const group = new Group().add(box(),box())
  under(group,'water')
  assert.deepEqual(group.children.map(o => o.renderOrder),[UNDER.water,UNDER.water])
  assert.equal(under(null,'land'),null)
})

test('what is transparent or has an order of its own keeps its place',() => {
  const glass = box(10,10,10,{transparent:true}), shade = box()
  shade.renderOrder = -1
  assert.equal(under(glass,'land').renderOrder,0)
  assert.equal(under(shade,'land').renderOrder,-1)
  const first = foremost([[glass,shade]])
  assert.equal(first.list.length,0)
})

test('a landmark goes first while the eye is at it, and only then',() => {
  const tower = box(20,100,20), near = box(20,100,20), group = new Group().add(near)
  tower.position.set(0,50,0)
  group.position.set(500,50,0)
  const first = foremost([[tower],[group]])
  const orders = (x,y,z) => { first(new Vector3(x,y,z)); return [tower.renderOrder,near.renderOrder] }
  assert.deepEqual(orders(0,102,0),[-1,0],'on its roof')
  assert.deepEqual(orders(10+BESIDE-.1,5,0),[-1,0],'beside its wall')
  assert.deepEqual(orders(10+BESIDE+.1,5,0),[0,0],'a step further off')
  assert.deepEqual(orders(500,102,0),[0,-1],'on another, in a group that stands elsewhere')
  assert.deepEqual(orders(250,5,0),[0,0],'between the two')
})

test('a landmark whose vertices have gone to the card is left alone',() => {
  const tower = box()
  tower.geometry.attributes.position.array = null
  assert.equal(foremost([[tower]]).list.length,0)
})

test('a landmark goes first as a whole, whichever of its meshes the eye is at',() => {
  const deck = box(20,10,20), foot = box(60,10,60), glass = box(20,10,20,{transparent:true})
  deck.position.set(0,300,0)
  glass.position.set(0,300,0)
  const first = foremost([[foot,deck,glass]])
  first(new Vector3(0,307,0))
  assert.deepEqual([foot,deck,glass].map(o => o.renderOrder),[-1,-1,0])
  first(new Vector3(0,150,0))
  assert.deepEqual([foot,deck,glass].map(o => o.renderOrder),[0,0,0])
})
