// A stand-in for Spider-Man's native pattern (player/spider/index.js), for
// the crowd's tests: the layout rig's bones, a small skinned mesh, the
// standard fields — the same shape crowd-pattern builds, with the hands as
// the web sockets. His recorded stances are retired with the clip rig: the
// crowd now draws him exactly like any other person, from the crowd's own
// stance bank.
import {pattern,names} from './crowd-pattern.mjs'
import {spiderSkin,figureFragmentOf} from '../src/player/spider/index.js'
import {Vector3} from 'three'

export function spiderPattern(vertices=64){
  const p=pattern(vertices)
  // The suit's own shader, as the pack ships it: the figure pipeline reads
  // its anchors (pigment, the skinning includes) and the pattern's
  // figureFragment adapts the fragment for the crowd.
  p.mesh.material=spiderSkin({sun:{value:new Vector3(.26,.225,-.94)},
    night:{value:0},lit:{value:1}},null)
  const hand=[names.indexOf('hand_l'),names.indexOf('hand_r')]
    .map(i=>[{point:new Vector3(),bone:p.bones[i],weight:1}])
  return {...p,exits:hand,kind:'spider',figureFragment:figureFragmentOf}
}
