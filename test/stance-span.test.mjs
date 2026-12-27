// The stance reads the body: the idle foot targets stop being the rook's
// absolute .128 metres and ride each pack's own hip-band measure
// (table.bulk, recorded at load beside pelvisY) — the slim rips narrow,
// the bulky Venom-class bodies widen, and every table without a measure
// stands exactly where it always stood.
import test from 'node:test'
import assert from 'node:assert/strict'

globalThis.__TEST__=true
globalThis.location={search:''}
const {Bone,Group,Vector2,Vector3,Vector4}=await import('three')
const {movement}=await import('../src/player/movement.js')
const {tree}=await import('../src/crowd/rig-layout.js')

const names=Object.keys(tree)

// A layout-tree rig settled four seconds into the ground idle; returns
// the rendered foot half-spread (|x(foot_l) − x(foot_r)|/2).
function own(bulk){
  const root=new Group(),frame=new Group()
  root.add(frame)
  const bones=names.map(name=>{const b=new Bone();b.name=name;return b})
  bones.forEach(b=>{
    const [parent,x,y,z]=tree[b.name]
    ;(parent?bones[names.indexOf(parent)]:frame).add(b)
    b.position.set(x,y,z)
  })
  root.updateMatrixWorld(true)
  const u=v=>({value:v})
  const uniforms={time:u(0),look:u(new Vector4()),motion:u(new Vector4()),
    recognition:u(new Vector3()),curlLag:u(new Vector3()),damp:u(new Vector2(-1e4,0))}
  const feet=[new Vector3(),new Vector3()],eyes=new Vector3()
  const table={bones,bind:bones.map(b=>b.matrixWorld.clone())}
  if(bulk!==undefined)table.bulk=bulk
  const animate=movement({table,root,uniforms,feet,eyes})
  const action={mode:'ground',move:null,velocity:new Vector3(),impact:0,hand:0,
    age:0,paused:false,dive:false,windup:false}
  for(let f=0;f<240;f++)animate(f/60,1/60,0,f===0,action)
  root.updateMatrixWorld(true)
  const at=name=>{
    const b=bones.find(x=>x.name===name)
    return new Vector3().setFromMatrixPosition(b.matrixWorld)
  }
  const l=at('foot_l'),r=at('foot_r')
  return Math.abs(l.x-r.x)/2
}

test('a table without a measure keeps the tuned stance exactly',()=>{
  const half=own(undefined)
  assert.ok(Math.abs(half-.128)<.004,'footHalf '+half)
})

test('a slim measure narrows the stand, a bulky one widens it',()=>{
  const none=own(undefined),slim=own(.15),bulky=own(.3)
  // gwen's measured .152 minus the anchor keeps the tuned look; .15 lands
  // a hair inside it.
  assert.ok(Math.abs(slim-.126)<.004,'slim '+slim)
  // .3 rides the ceiling (.24): the Venom-class bodies stand wider than
  // the tune ever let them.
  assert.ok(bulky>.2,'bulky '+bulky)
  assert.ok(bulky>none,'bulky '+bulky+' vs '+none)
  assert.ok(slim<none,'slim '+slim+' vs '+none)
})

test('a non-finite measure falls back to the tune',()=>{
  const half=own(Number.NaN)
  assert.ok(Math.abs(half-.128)<.004,'footHalf '+half)
})
