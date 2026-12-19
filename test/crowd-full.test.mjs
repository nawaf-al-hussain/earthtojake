import test from 'node:test'
import assert from 'node:assert/strict'
import {choose} from '../src/crowd/choose.js'
import {tiers,FULL_LOW,FULL_ENTER,LOW_STEP,SHOWN} from '../src/crowd/index.js'

const other=(d,extra={})=>({d,a:1,full:false,ready:true,...extra})

test('the nearest few within reach are drawn full', () => {
  const list=[2,5,9,14,30,60,90].map(d=>other(d))
  assert.deepEqual(choose(list,3,50),[0,1,2])
  assert.deepEqual(choose(list,12,50),[0,1,2,3,4])
  assert.deepEqual(choose(list,0,50),[])
  assert.deepEqual(choose(list,4,0),[])
})

test('only those faded in and whose person is ready', () => {
  const list=[other(2,{a:.3}),other(4,{ready:false}),other(6),other(8)]
  assert.deepEqual(choose(list,2,50),[2,3])
})

test('one already full keeps its place against a slightly nearer newcomer', () => {
  // Rank 3 with a budget of 3: inside the slack, so it stays and the
  // newcomer at 7 m waits.
  const list=[other(2,{full:true}),other(4,{full:true}),other(7),other(7.5,{full:true})]
  assert.deepEqual(choose(list,3,50),[0,1,3])
  // Far past the cut, it gives way.
  const crowded=[...Array(6)].map((_,i)=>other(1+i)).concat([other(20,{full:true})])
  assert.deepEqual(choose(crowded,3,50),[0,1,2])
})

test('a full one stays a little past the reach, a new one does not', () => {
  assert.deepEqual(choose([other(52,{full:true})],2,50),[0])
  assert.deepEqual(choose([other(52)],2,50),[])
  assert.deepEqual(choose([other(60,{full:true})],2,50),[])
})

test('when the budget drops, the farthest full ones go first', () => {
  const list=[2,4,6,8].map(d=>other(d,{full:true}))
  assert.deepEqual(choose(list,2,50),[0,1])
})

test('only the first count of the list are read', () => {
  const list=[other(2),other(3),other(4)]
  assert.deepEqual(choose(list,3,50,{count:2}),[0,1])
})

test('at most a few become full in one frame, the rest on the next', () => {
  const list=[...Array(12)].map((_,i)=>other(2+i))
  const into=[]
  assert.equal(choose(list,12,50,{enter:2,into}),into)
  assert.deepEqual(into,[0,1])
  // Frame by frame, as the ones already full stay.
  let frames=0
  while(into.length<12&&frames<20){
    for(const i of into)list[i].full=true
    choose(list,12,50,{enter:2,into})
    frames++
  }
  assert.equal(into.length,12)
  assert.equal(frames,5)
  // Those already full are not held back by it.
  for(const o of list)o.full=true
  assert.equal(choose(list,12,50,{enter:0}).length,12)
  assert.ok(FULL_ENTER>=1&&FULL_ENTER<=2)
})

test('two others either side of the cut do not swap back and forth', () => {
  // Ten fixed near ones, and two wandering about the twelfth place.
  const fixed=[...Array(10)].map((_,i)=>other(2+i))
  const a=other(20),b=other(20)
  let flips=0,was=null
  for(let frame=0;frame<600;frame++){
    a.d=20+Math.sin(frame*.31)*1.5
    b.d=20+Math.cos(frame*.27)*1.5
    const c=other(22+Math.sin(frame*.19))
    const list=[...fixed,a,b,c].sort((x,y)=>x.d-y.d)
    const chosen=new Set(choose(list,11,50,{enter:2}).map(i=>list[i]))
    for(const o of list)o.full=chosen.has(o)
    const now=[a.full,b.full,c.full].join()
    if(was!==null&&now!==was)flips++
    was=now
  }
  assert.ok(flips<=1,'flips: '+flips)
})

test('the same list is written each frame, with nothing made', () => {
  const list=[2,5,9].map(d=>other(d))
  const into=[]
  for(let i=0;i<3;i++)assert.equal(choose(list,2,50,{into}),into)
  assert.deepEqual(into,[0,1])
})

test('each budget step draws no more full characters than the one before', () => {
  for(let i=1;i<tiers.length;i++)assert.ok(tiers[i].full<=tiers[i-1].full)
  assert.equal(tiers.at(-1).full,0)
  assert.ok(FULL_LOW>=0&&FULL_LOW<=tiers[0].full)
})

test('the first steps give up characters and keep the room; a small device starts where it can hold them', () => {
  // As many as are ever shown are drawn while characters are given up.
  const kept=tiers.filter(t=>t.figures>=SHOWN)
  for(const t of tiers)assert.ok(t.figures<=SHOWN)
  assert.ok(kept.length>=4)
  assert.ok(kept.at(-1).full<=tiers[0].full/3)
  for(let i=1;i<tiers.length;i++){
    const a=tiers[i-1],b=tiers[i]
    assert.ok(b.figures<=a.figures&&b.lines<=a.lines&&b.reach<=a.reach&&b.swing<=a.swing)
    assert.ok(b.figures<a.figures||b.full<a.full,'step '+i+' draws less')
  }
  // A small device begins at a step that draws fewer lines, and never
  // draws more characters than its own number.
  assert.ok(tiers[LOW_STEP].figures>0&&tiers[LOW_STEP].figures<=SHOWN)
  assert.ok(tiers[LOW_STEP].lines>0&&tiers[LOW_STEP].lines<tiers[0].lines)
  assert.ok(FULL_LOW<=tiers[LOW_STEP].full)
})
