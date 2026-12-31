// Two viewers of one player draw the same swing from the same anchor, however
// different their histories.
import test from 'node:test'
import assert from 'node:assert/strict'
import {repertoire} from '../src/player/performance.js'
import {Vector3} from 'three'

const air={shared:true,mode:'air',age:0,velocity:new Vector3(0,-8,30),anchor:null,hand:0,move:null,clearance:50,dive:false}

function viewers(casts=60, loose=0) {
  const local=repertoire(), late=repertoire(); let t=0
  const step=(r,over,reset)=>r(t,1/60,30,reset,{...air,...over},0)
  step(local,{},true); step(late,{},true)
  const seen=[]
  for (let c=0;c<casts;c++) {
    const anchor=new Vector3(c*23.4+1.3, 41+(c%5)*7.1, c*-17.9+2.2), hand=c%2?1:-1
    const off=anchor.clone().addScalar(loose)
    for (let i=0;i<20;i++) {
      t+=1/60
      const a=step(local,{mode:'swing',anchor,hand,age:i/60})
      const b=c>2 ? step(late,{mode:'swing',anchor:off,hand,age:i/60}) : null
      if (i===10 && b) seen.push([a.style,a.variation,b.style,b.variation])
    }
    for (let i=0;i<10;i++) { t+=1/60; step(local,{}); if (c>2) step(late,{}) }
  }
  return seen
}

test('a viewer who arrives late sees the same swings', () => {
  const seen=viewers()
  const same=seen.filter(([a,va,b,vb])=>a===b && va===vb).length
  assert(same/seen.length>.95, `${same} of ${seen.length}`)
})

test('a few centimetres of wire rounding rarely matter', () => {
  const seen=viewers(200,.03)
  const same=seen.filter(([a,,b])=>a===b).length
  assert(same/seen.length>.9, `${same} of ${seen.length}`)
})

test('the families still vary and do not repeat back to back', () => {
  const styles=viewers(80).map(s=>s[0])
  assert(new Set(styles).size>=5, 'variety under the restored seven-slot row')
  assert(styles.every((s,i)=>!i || s!==styles[i-1]), 'no repeats')
})

test('jumps, falls and dives after a shared cast draw alike for both viewers',()=>{
  const old=repertoire(), late=repertoire(); let t=0
  const both=(over,reset)=>{ t+=1/60; return [old(t,1/60,8,reset,{...air,...over},0),late(t,1/60,8,reset,{...air,...over},0)].map(b=>({...b})) }
  old(t,1/60,8,true,{...air},0); late(t,1/60,8,true,{...air},0)
  // one of them has a long history the other never saw
  for(let i=0;i<9;i++){
    for(const mode of ['ground','jump','air','wall']){ t+=1/60; old(t,1/60,8,false,{...air,mode,velocity:new Vector3(0,4,8)},0) }
  }
  both({mode:'ground'})
  const picks=[]
  const see=([a,b])=>picks.push([[a.style,a.variation],[b.style,b.variation]])
  for(let c=0;c<20;c++){
    both({mode:'swing',hand:1,anchor:new Vector3(c*31.7,50,c*-23.3)})
    both({mode:'ground'}); see(both({mode:'jump',velocity:new Vector3(0,10,8)}))
    see(both({mode:'air',dive:true})); both({mode:'air'}); see(both({mode:'air',dive:true}))
    both({mode:'ground'}); see(both({mode:'air',velocity:new Vector3(0,0,8)}))
    both({mode:'ground'}); see(both({mode:'wall'}))
  }
  const apart=picks.filter(([a,b])=>a[0]!==b[0]||a[1]!==b[1]).length
  assert.equal(apart,0,apart+' of '+picks.length+' drawn apart')
  assert(new Set(picks.map(p=>p[0][1])).size>picks.length*.9,'still varied')
})
