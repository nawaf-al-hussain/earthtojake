// The digit chains map onto the finger chains: the SU rips' fifteen
// weighted digit joints per hand stop folding into a rigid mitt, ordered
// off their own bind positions (the exporter's numbering is not trusted),
// so the procedural idle curl moves real mesh. Contract (the 2027-01-02
// partial-chain round): the ordering rule reproduces the measured family
// pattern, the r-side names carry their own suffix, a PARTIAL chain set
// maps what exists depth-preservingly (spidervenom's four chains with the
// distal phalanx absent used to throw the working fingers away with the
// broken one — four rips rode whole-hand mitts for no gain), and only a
// side that cannot order a thumb plus one long chain folds entirely.
import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {digitFingerMap,FINGERS} from '../scripts/lib/su-digits.mjs'

// The measured family pattern (Agent Venom, hand_l — the probe numbers
// the builder logs): the thumb nearest the palm, the four long chains
// fanning palmar-most first along file-Z.
const PATTERN={
  palm:[0.589,1.154,0],
  '01':[[0.594,1.136,0.052],[0.598,1.099,0.099],[0.6,1.087,0.114]],
  '21':[[0.672,1.117,0.082],[0.708,1.088,0.12],[0.713,1.067,0.132]],
  '31':[[0.688,1.104,0.036],[0.724,1.063,0.06],[0.729,1.035,0.075]],
  '41':[[0.686,1.097,0.022],[0.722,1.056,0.046],[0.726,1.035,0.057]],
  '51':[[0.681,1.079,-0.014],[0.7,1.038,0],[0.699,1.019,0.007]],
}
const v=a=>new T.Vector3(...a)
function bindP(entries,side='L'){
  const out={['Clown001'+side+'ArmPalm']:v(entries.palm)}
  for(const [g,chain] of Object.entries(entries))
    if(g!=='palm')chain.forEach((p,i)=>{out['Clown001'+side+'ArmDigit'+String(+g+i).padStart(2,'0')]=v(p)})
  return out
}

test('the measured family pattern orders thumb nearest, the long chains palmar-most first',()=>{
  const got=digitFingerMap(bindP(PATTERN),'L')
  assert.ok(got,'the full chain set maps')
  assert.deepEqual(got.groups,['01','21','31','41','51'])
  assert.equal(got.partial,false)
  assert.equal(got.map['Clown001LArmDigit01'],'thumb_01_l')
  assert.equal(got.map['Clown001LArmDigit02'],'thumb_02_l')
  assert.equal(got.map['Clown001LArmDigit03'],'thumb_03_l')
  assert.equal(got.map['Clown001LArmDigit21'],'index_01_l')
  assert.equal(got.map['Clown001LArmDigit31'],'middle_01_l')
  assert.equal(got.map['Clown001LArmDigit41'],'ring_01_l')
  assert.equal(got.map['Clown001LArmDigit51'],'pinky_01_l')
  assert.equal(got.map['Clown001LArmDigit53'],'pinky_03_l')
})

test('the right hand carries its own suffix and the same order',()=>{
  const got=digitFingerMap(bindP(PATTERN,'R'),'R')
  assert.ok(got)
  assert.equal(got.map['Clown001RArmDigit01'],'thumb_01_r')
  assert.equal(got.map['Clown001RArmDigit22'],'index_02_r')
  assert.equal(got.map['Clown001RArmDigit51'],'pinky_01_r')
})

test('the exporter numbering is not trusted: shuffled group digits still order by position',()=>{
  // A source that numbers its groups so the nearest chain is '51': the
  // position rule, not the first number, must decide the thumb.
  const entries={palm:PATTERN.palm,
    '01':PATTERN['51'],'21':PATTERN['41'],'31':PATTERN['31'],'41':PATTERN['21'],'51':PATTERN['01']}
  const got=digitFingerMap(bindP(entries),'L')
  assert.ok(got)
  assert.equal(got.map['Clown001LArmDigit51'],'thumb_01_l')
  assert.equal(got.map['Clown001LArmDigit41'],'index_01_l')
  assert.equal(got.map['Clown001LArmDigit21'],'ring_01_l')
  assert.equal(got.map['Clown001LArmDigit01'],'pinky_01_l')
})

test('a partial chain set maps what exists, depth-preservingly',()=>{
  // The spidervenom shape: four chains, every distal phalanx absent.
  const entries=JSON.parse(JSON.stringify(PATTERN))
  delete entries['41']
  for(const g of ['01','21','31','51'])entries[g]=entries[g].slice(0,2)
  const got=digitFingerMap(bindP(entries),'L')
  assert.ok(got,'three usable chains still map')
  assert.equal(got.partial,true)
  assert.deepEqual(got.groups,['01','21','31','51'])
  assert.equal(got.map['Clown001LArmDigit01'],'thumb_01_l')
  assert.equal(got.map['Clown001LArmDigit02'],'thumb_02_l')
  assert.equal(got.map['Clown001LArmDigit21'],'index_01_l')
  assert.equal(got.map['Clown001LArmDigit22'],'index_02_l')
  assert.equal(got.map['Clown001LArmDigit31'],'middle_01_l')
  assert.equal(got.map['Clown001LArmDigit51'],'ring_01_l')
  // The fourth chain's mass rides the hand explicitly, never the head
  // catch-all an unknown name would win.
  assert.equal(got.map['Clown001LArmDigit41'],undefined,'the absent joint has no entry')
})

test('a lone chain cannot order a hand and folds entirely',()=>{
  // The thumb alone: nothing to order the long chains against.
  const entries=JSON.parse(JSON.stringify(PATTERN))
  for(const g of ['21','31','41','51'])delete entries[g]
  const got=digitFingerMap(bindP(entries),'L')
  assert.equal(got,null)
})

test('a missing palm folds entirely',()=>{
  const bp=bindP(PATTERN)
  delete bp['Clown001LArmPalm']
  assert.equal(digitFingerMap(bp,'L'),null)
})
