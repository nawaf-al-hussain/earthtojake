// The twist chains map onto the layout's own twist joints: every twist
// bone the skin actually WEIGHS stops folding into its limb bone, so the
// layout's upperarm_twist/lowerarm_twist carry the twist skin and the
// twist drivers (the retarget path's ForeTwist transfer, any future clip
// bank) move real mesh. Contract: weighted presence decides — the
// exporter names Arm1 on rips it weighs nothing on (the two reduced rigs'
// twist IS their shoulder joint, and a fold standing there is the shipped
// behavior) — the side suffix rides the source's L/R, and an unweighted
// or absent twist name maps nothing.
import test from 'node:test'
import assert from 'node:assert/strict'
import {twistJointMap} from '../scripts/lib/su-twist.mjs'

const hands=(...names)=>new Set(names)

test('a weighted twist maps onto its own layout joint, per side',()=>{
  const got=twistJointMap(hands('Clown001LArm1','Clown001LArm1_twist',
    'Clown001LArm2','Clown001LArm2_twist'),'L')
  assert.deepEqual(got,{
    Clown001LArm1_twist:'upperarm_twist_l',
    Clown001LArm2_twist:'lowerarm_twist_l'})
  const r=twistJointMap(hands('Clown001RArm1_twist','Clown001RArm2_twist'),'R')
  assert.deepEqual(r,{
    Clown001RArm1_twist:'upperarm_twist_r',
    Clown001RArm2_twist:'lowerarm_twist_r'})
})

test('the family split maps: the twist-only upper arm still maps (the twist carries the whole skin)',()=>{
  // 56 of 100 sources weigh the whole upper arm on the twist — Arm1 named,
  // zero-weight. The twist maps (under the shipped path the rendering is
  // the rigid child's, measured identical; what changes is that the skin
  // follows twist drivers as it followed the source's own bones).
  const got=twistJointMap(hands('Clown001LArm1_twist','Clown001LArm2','Clown001LArm2_twist'),'L')
  assert.deepEqual(got,{
    Clown001LArm1_twist:'upperarm_twist_l',
    Clown001LArm2_twist:'lowerarm_twist_l'})
})

test('a twist bone the skin never weighs maps nothing — the fold stands',()=>{
  // spidermanhomecoming/spidervenom: Arm1_twist named but unweighted —
  // their twist IS the weighted shoulder joint and the fold puts that
  // skin on the limb, exactly as shipped.
  const got=twistJointMap(hands('Clown001LArm2','Clown001LArm2_twist'),'L')
  assert.deepEqual(got,{Clown001LArm2_twist:'lowerarm_twist_l'})
})

test('no twist bones at all maps nothing (spiderham)',()=>{
  assert.deepEqual(twistJointMap(hands('Clown001LArm1','Clown001LArm2'),'L'),{})
  assert.deepEqual(twistJointMap(new Set(),'R'),{})
})

test('the lower-arm split survives alone when only the forearm twist is weighted',()=>{
  // Little Venom: Arm1 weighted, no twist bones on the upper arm, but a
  // weighted forearm twist — only the lower entry maps.
  const got=twistJointMap(hands('Clown001LArm1','Clown001LArm2','Clown001LArm2_twist'),'L')
  assert.deepEqual(got,{Clown001LArm2_twist:'lowerarm_twist_l'})
})
