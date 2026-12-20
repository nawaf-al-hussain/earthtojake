import test from 'node:test'
import assert from 'node:assert/strict'
import {gate} from '../src/gate.js'

const tick = () => new Promise(resolve => setTimeout(resolve))

test('a gate lets in what fits under its bound and holds back the rest, in the order asked',() => {
  const g = gate(10), passed = []
  for (const [name,cost] of [['a',4],['b',5],['c',3],['d',1]]) g.admit(cost,() => passed.push(name))
  assert.deepEqual(passed,['a','b'],'at once, while there is room')
  assert.equal(g.held,9)
  assert.equal(g.waiting,2,'d fits, but c asked first')
  g.done(4)
  assert.deepEqual(passed,['a','b','c','d'])
  assert.equal(g.held,9)
  assert.equal(g.waiting,0)
  g.done(5); g.done(3); g.done(1)
  assert.equal(g.held,0)
})

test('what costs more than the bound passes alone, once nothing is held',() => {
  const g = gate(10), passed = []
  g.admit(25,() => passed.push('large'))
  assert.deepEqual(passed,['large'],'nothing held: waiting would not make it smaller')
  g.admit(1,() => passed.push('small'))
  g.admit(30,() => passed.push('larger'))
  assert.deepEqual(passed,['large'])
  g.done(25)
  assert.deepEqual(passed,['large','small'])
  g.done(1)
  assert.deepEqual(passed,['large','small','larger'])
  assert.equal(g.held,30)
})

test('asked without a call to make, a gate answers with a promise',async () => {
  const g = gate(8), passed = []
  const first = g.admit(6).then(() => passed.push(1))
  const second = g.admit(6).then(() => passed.push(2))
  await first
  await tick()
  assert.deepEqual(passed,[1])
  g.done(6)
  await second
  assert.deepEqual(passed,[1,2])
})

test('giving back more than is held leaves nothing held, and nothing costs nothing',() => {
  const g = gate(4), passed = []
  g.admit(3,() => passed.push('a'))
  g.done(9)
  assert.equal(g.held,0)
  g.admit(4,() => passed.push('b'))
  g.admit(0,() => passed.push('c'))
  assert.deepEqual(passed,['a','b','c'])
})

test('a hold is given back once, whether it had been let in yet or not',() => {
  const g = gate(10), passed = []
  const a = g.hold(6,() => passed.push('a'))
  const b = g.hold(6,() => passed.push('b'))
  const c = g.hold(3,() => passed.push('c'))
  assert.deepEqual(passed,['a'])
  // Given up while it waits: it keeps its turn, and holds nothing once let in.
  b()
  assert.equal(g.held,6)
  assert.equal(g.waiting,2)
  a(); a()
  assert.deepEqual(passed,['a','b','c'],'what waited on it is still called')
  assert.equal(g.held,3,'a given back once, b as soon as it was let in')
  b()
  assert.equal(g.held,3)
  c()
  assert.equal(g.held,0)
  // Nothing need wait on it.
  const d = g.hold(4)
  assert.equal(g.held,4)
  d()
  assert.equal(g.held,0)
})

test('who keeps a queue of its own asks whether there is room, takes it at once, and is told when some comes back',() => {
  const g = gate(10), told = []
  const end = g.watch(() => told.push(g.held))
  assert.equal(g.room(10),true)
  g.take(6)
  assert.equal(g.room(4),true)
  assert.equal(g.room(5),false)
  g.take(9)
  assert.equal(g.held,15,'taken without asking, it is counted all the same')
  assert.equal(g.room(0),false)
  g.done(9)
  assert.deepEqual(told,[6])
  // Not ahead of one that waits in the gate's own queue.
  g.admit(8,() => {})
  assert.equal(g.room(1),false)
  g.done(6)
  assert.equal(g.held,8,'the one that waited is let in before the watcher is told')
  assert.deepEqual(told,[6,8])
  end()
  g.done(8)
  assert.deepEqual(told,[6,8],'told no more')
  assert.equal(g.room(25),true,'more than the bound, alone')
})

test('a gate inside another is counted in both, and waits for room in itself only',() => {
  const all = gate(10), part = gate(6,all), passed = [], told = []
  all.watch(() => told.push('all'))
  part.watch(() => told.push('part'))
  all.take(9)
  assert.equal(all.room(2),false)
  assert.equal(part.room(6),true,'the outer one has no say')
  part.admit(4,() => passed.push('a'))
  part.admit(3,() => passed.push('b'))
  assert.deepEqual(passed,['a'])
  assert.deepEqual([part.held,all.held],[4,13])
  all.done(9)
  assert.deepEqual([part.held,all.held],[4,4])
  all.take(1)
  assert.equal(all.room(5),true)
  assert.equal(all.room(6),false,'what the inner one holds stands in the way of the rest')
  all.done(1)
  assert.equal(all.room(60),true,'but one that passes alone waits only for what the outer one holds of its own')
  assert.deepEqual(told,['all','all'])
  part.done(4)
  assert.deepEqual(passed,['a','b'])
  assert.deepEqual([part.held,all.held],[3,3])
  assert.deepEqual(told,['all','all','all','part'],'both are told')
  part.done(50)
  assert.deepEqual([part.held,all.held],[0,0],'no more is given back to the outer one than the inner one held')
  all.take(2)
  part.take(5)
  all.done(50)
  assert.deepEqual([part.held,all.held],[5,5],'nor does the outer one give back what the inner one holds')
})
