// Contact poses measured on the deployed rig: the stand-in skeleton is a
// T-pose with other leg lengths, and it can pass a knee that is under the roof.
import test from 'node:test'
import assert from 'node:assert/strict'
import {figure,air,V} from './real-rig.js'

async function perched(vary,sample=null){
  const m=await figure(vary)
  const zip={mode:'swing',move:'point',anchor:V(0,1,3),hand:1,velocity:V(0,0,8)}
  for(let i=0;i<20;i++)m.step(air({...zip,age:i*m.dt,moveAge:i*m.dt}))
  let i=0
  const rest=n=>{for(let k=0;k<n;k++)m.step(air({mode:'ground',velocity:V(0,0,0),clearance:0,age:(i++)*m.dt,sample}))}
  rest(150)
  return {...m,rest}
}
const palm=m=>(m.at('hand_r').y+m.at('middle_01_r').y)/2

test('both perch shapes keep the knees off the deck, through the breath',async()=>{
  for(const vary of [.1,.9]){
    const m=await perched(vary)
    for(let n=0;n<40;n++){
      m.rest(9)
      for(const k of ['_l','_r'])assert(m.at('lowerleg'+k).y>.18,'knee height '+m.at('lowerleg'+k).y)
    }
  }
})

test('the watch keeps its palm on the roof, and not down a drop',async()=>{
  const flat=await perched(.1)
  for(let n=0;n<40;n++){flat.rest(9);assert(palm(flat)>.02&&palm(flat)<.09,'palm height '+palm(flat))}
  const raised=await perched(.1,(x,z)=>({y:z>.15 ? .08 : 0}))
  assert(Math.abs(palm(raised)-palm(await perched(.1))-.08)<.03)
  const ledge=await perched(.1,(x,z)=>({y:z>.15 ? -20 : 0}))
  assert(Math.abs(palm(ledge)-palm(await perched(.1)))<.03)
})

test('the landing roll rides the deck',async()=>{
  const m=await figure()
  for(let i=0;i<40;i++)m.step(air({velocity:V(0,-36,10),clearance:8,touchdown:.2,age:i*m.dt}),10)
  for(let i=0;i<30;i++){
    m.step(air({mode:'land',velocity:V(0,0,10),impact:36,clearance:0,age:i*m.dt}),10)
    for(const name of ['head','spine_03','hip'])assert(m.at(name).y>.05,name+' under the deck at '+i)
  }
})
