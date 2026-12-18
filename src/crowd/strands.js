// The lines of the nearest others, drawn as the game draws the player's
// own (game/fiber.js): the same spools, the same marks at a cast, a catch
// and a landing, the same brush. They share one drawing surface of their
// own, sent to the GPU once a frame however many lines it holds, and its
// shaders are the player's, so nothing is compiled for it.
import {Vector3} from 'three'
import {spool} from '../game/fiber.js'
import {createNib} from '../game/fiber/nib.js'
import {createMarks} from '../game/fiber/marks.js'

// Points a frame one character can ask for at most: two lines at their
// fullest, the marks and the trails. The fork drew every ghost's line at
// the player's own count, and that is what made them read as webs; the
// room's own quarters (FINE, below) are what left the others' lines thin.
const EACH=340
// The share of a line's samples drawn, by how much of the character is
// (actors.js). The nearest draw all of them, as the player's own does, and
// those well on their way still draw most: a web thins with its holder far
// more slowly than the room once drew it.
const FINE=[1,.75,.45,.3]
// A line this many seconds into what its holder is doing was cast before.
const HELD=.25

// `most` is how many characters can hold a line at once.
export function strands(ctx,most){
  const nib=createNib(ctx,Math.min(32000,most*EACH+400))
  nib.mesh.name='Crowd lines'
  // The marks of each character aim the brush at its own face, to keep a
  // trail out of the player's eyes. No one here is looked at that closely:
  // their aim goes nowhere, and the brush is aimed past everyone.
  const quiet={begin:nib.begin,point:nib.point,end:nib.end,face:new Vector3()}
  const ahead=new Vector3()

  // The lines of one character: `tint` is the colour of theirs.
  function make(){
    const dye={tint:[1,1,1]}
    const marks=createMarks(quiet)
    const reels=[spool(nib,marks,1,dye),spool(nib,marks,-1,dye)]
    const motor={action:null,position:null}
    let fresh=true
    function reset(){
      for(const reel of reels)reel.reset()
      marks.reset()
      fresh=true
    }
    // As the game steps the player's (createFiber): `body` gives the
    // wrists, feet and eyes, `at` where the character stands.
    function step(t,dt,body,at,action,yaw,tint,glow,fine){
      // Someone first drawn well into a swing already holds their line:
      // it is not cast again for the one who has just looked.
      if(fresh){
        fresh=false
        const i=action.hand===1?0:1
        if(action.hand&&action.anchor&&action.age>HELD)reels[i].hold(t,body.wrists[i],action.anchor,action,yaw)
      }
      if(dt<=0)return
      dye.tint=tint
      for(let i=0;i<2;i++){
        const anchor=action.hand===(i?-1:1)?action.anchor:null
        reels[i].step(t,dt,body.wrists[i],anchor,action,yaw,ctx.u,glow,fine)
      }
      motor.action=action;motor.position=at
      marks.step(t,dt,motor,body)
    }
    return {step,reset}
  }
  return {make,mesh:nib.mesh,fine:FINE,
    // Before the frame's lines: where the camera looks.
    begin(camera){
      camera.getWorldDirection(ahead)
      nib.face.copy(camera.position).addScaledVector(ahead,1e4)
    },
    flush:nib.flush,
    dispose(){nib.mesh.removeFromParent();nib.mesh.geometry.dispose();nib.mesh.material.dispose()}}
}
