import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {trickle} from '../src/render/trickle.js'

const picture = name => {
  const t = new T.DataTexture(new Uint8Array(4),1,1)
  t.name = name
  t.needsUpdate = true
  return t
}

function box(material) {
  const g = new T.BoxGeometry()
  return new T.Mesh(g,material)
}

// A renderer that only records what it is asked for.
function recorder() {
  const log = {pictures:[],passes:[]}
  const renderer = {
    sortObjects:true,autoClear:true,target:'scene buffer',
    getRenderTarget() { return this.target },
    setRenderTarget(t) { this.target = t },
    initTexture: t => log.pictures.push(t.name),
    render(scene,camera) {
      assert.equal(this.target,null)
      assert.equal(this.sortObjects,false)
      assert.equal(this.autoClear,false)
      log.passes.push(scene.children.map(o => ({o,material:o.material,count:o.count,geometry:o.geometry,
        matrix:o.instanceMatrix,color:o.instanceColor,culled:o.frustumCulled,camera})))
    }
  }
  return {renderer,log}
}

test('the phone tier sends a scene without drawing any of it', async () => {
  const atlas = picture('atlas'), unread = picture('unread'), map = picture('map')
  const shader = new T.ShaderMaterial({
    uniforms:{atlas:{value:atlas},unread:{value:unread},sun:{value:new T.WebGLRenderTarget(1,1).texture}},
    vertexShader:'void main(){gl_Position=vec4(0.);}',
    fragmentShader:'uniform sampler2D atlas;uniform sampler2DShadow sun;void main(){gl_FragColor=texture2D(atlas,vec2(0.));}'
  })
  const scene = new T.Scene(), hidden = new T.Group()
  hidden.visible = false
  const a = box(shader), b = box(new T.MeshBasicMaterial({map})), c = box(shader)
  c.visible = false
  const many = new T.InstancedMesh(new T.BoxGeometry(),new T.MeshBasicMaterial({map:atlas}),3)
  many.instanceColor = new T.InstancedBufferAttribute(new Float32Array(9),3)
  scene.add(a,b,hidden,many)
  hidden.add(c)
  const {renderer,log} = recorder(), heard = []
  const batches = await trickle({renderer,scene},{bytes:Infinity,count:2},f => heard.push(f))
  assert.equal(batches,2)
  assert.deepEqual(heard,[.5,1])
  // Each picture once, with its first batch. None a shader does not name,
  // and no picture another pass renders into.
  assert.deepEqual(log.pictures,['atlas','map'])
  // Every mesh, shown or hidden, by a stand-in that draws no copies of it.
  const stands = log.passes.flat()
  assert.deepEqual(log.passes.map(p => p.length),[2,2])
  assert.deepEqual(stands.map(s => s.geometry),[a,b,c,many].map(o => o.geometry))
  for (const s of stands) {
    assert.equal(s.count,0)
    assert.equal(s.culled,false)
    assert.equal(s.material.map,null)
    assert.equal(s.material.colorWrite,false)
    assert.ok(s.camera.isPerspectiveCamera)
  }
  // A set of copies sends its own matrices and colours.
  const last = stands.at(-1)
  assert.equal(last.matrix,many.instanceMatrix)
  assert.equal(last.color,many.instanceColor)
  assert.equal(stands[0].color,null)
  // The scene itself is left as it was, and so is the renderer.
  assert.deepEqual([a,b,c,hidden,many].map(o => o.visible),[true,true,false,false,true])
  assert.deepEqual([a,b,c,many].map(o => o.frustumCulled),[true,true,true,true])
  assert.equal(renderer.target,'scene buffer')
  assert.equal(renderer.sortObjects,true)
  assert.equal(renderer.autoClear,true)
  // Nothing of the stand-ins is left in the scene.
  let objects = 0
  scene.traverse(() => objects++)
  assert.equal(objects,6)
})

test('a batch closes at its byte budget', async () => {
  const scene = new T.Scene()
  for (let i = 0; i < 5; i++) scene.add(box(new T.MeshBasicMaterial()))
  const {renderer,log} = recorder()
  // Each box: positions, normals, uvs and its index. Two fit a batch.
  assert.equal(await trickle({renderer,scene},{bytes:2*(24*8*4+36*2),count:200}),3)
  assert.deepEqual(log.passes.map(p => p.length),[2,2,1])
})
