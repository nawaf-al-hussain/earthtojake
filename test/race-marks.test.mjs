import test from 'node:test'
import assert from 'node:assert/strict'
import {Scene} from 'three'

// The build names the site; the share module reads it as it loads.
globalThis.__SITE__={origin:'https://example.com',title:'swingverse'}
const {createRoutes}=await import('../src/game/routes.js')

// The checkpoints stand in the scene from the start, hidden, so the first
// frame of play has no program of theirs left to build.
test('the race checkpoints are made with the race, hidden', () => {
  const scene=new Scene()
  const routes=createRoutes({shapes:[],waterAt:()=>false,scene})
  const marks=[]
  scene.traverse(o => { if (o.isMesh) marks.push(o) })
  assert.ok(marks.length > 0)
  assert.ok(marks.every(o => !o.visible))
  // Hidden, they stay as they were made.
  routes.draw(null,{hide:true})
  const after=[]
  scene.traverse(o => { if (o.isMesh) after.push(o) })
  assert.deepEqual(after,marks)
})

test('a race without a scene makes no checkpoints until drawn', () => {
  assert.doesNotThrow(() => createRoutes({shapes:[],waterAt:()=>false}))
})
