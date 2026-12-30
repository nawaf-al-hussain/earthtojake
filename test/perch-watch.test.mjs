// Held on a perch she keeps watch; a wind-up on the flat does not.
import test from 'node:test'
import assert from 'node:assert/strict'
import {windup} from '../src/player/windup.js'

function hold(down,seconds){
  const step=windup(), seen=[]
  for(let i=0;i<seconds*60;i++){const p=step(1/60,i===0,true,false,1,down);seen.push({scan:p.scan,under:p.under})}
  return seen
}

test('a long perch looks to both sides and down, without a jump between',()=>{
  const seen=hold(true,30)
  assert(Math.max(...seen.map(s=>s.scan))>.9)
  assert(Math.min(...seen.map(s=>s.scan))<-.9)
  assert(Math.max(...seen.map(s=>s.under))>.9)
  for(let i=1;i<seen.length;i++)assert(Math.abs(seen[i].scan-seen[i-1].scan)<.06,'tick '+i)
})

test('she settles before she starts looking',()=>{
  assert(hold(true,2).every(s=>s.scan===0 && s.under===0))
})

test('a wind-up on the flat keeps its eyes ahead',()=>{
  assert(hold(false,20).every(s=>s.scan===0 && s.under===0))
})
