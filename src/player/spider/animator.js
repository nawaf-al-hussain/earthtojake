// The Spider-Man animator: one AnimationMixer driven by the state machine
// (controller.js). Shared by the local player and every pooled remote
// character — the same decisions from the same action shape, wherever the
// action came from (motor.js or trace.js).
//
// The mixer plays prebuilt actions from the pack's clips; a changed decision
// crossfades, a loop paces its stride to the ground speed, a finished
// one-shot holds its last pose, and a paused action is left alone. Nothing
// here moves a character: the mixer only turns bones.
import {LoopOnce,LoopRepeat} from 'three'
import {spiderController} from './controller.js'

const ease=(a,b,k,dt)=>a+(b-a)*(1-Math.exp(-k*dt))

export function spiderAnimator({mixer,actions,available=null,pose=true}){
  const controller=spiderController({available,pose})
  let current=null
  // The mixer reports a one-shot's end once; the machine takes it from there.
  mixer.addEventListener('finished',()=>controller.finish())
  // The live decision, applied: start and crossfade clips, ease the pace of
  // the gait loops toward the ground speed, and hand the bones to the swing
  // bridge when the state is posed (a pose state starts no clip — the
  // current one fades out through the state's fade, and the bridge, whose
  // weight the player eases by the same fade, takes the bones over).
  function apply(d,dt){
    if(d.pose){
      if(d.changed&&current){
        current.fadeOut(d.fade||.2)
        current=null
      }
      return
    }
    if(d.changed&&d.clip){
      const next=actions.get(d.clip)
      if(next){
        next.enabled=true
        // The state's lead (the zip's launch) is a one-shot by role: it
        // plays through once and clamps, whatever the state's own loop
        // says — the loop is the clip the state resolves to afterwards.
        const repeats=d.loop&&!d.lead
        next.setLoop(repeats?LoopRepeat:LoopOnce)
        next.clampWhenFinished=!repeats
        next.timeScale=repeats?d.timeScale:1
        if(current&&current!==next){
          next.reset().play()
          next.crossFadeFrom(current,d.fade||.2,false)
        }else{
          // The first pose lands straight on the clip: a fade would show
          // the bind pose while nothing else is playing.
          next.reset().play()
        }
        current=next
      }
    }else if(current&&d.loop&&d.timeScale){
      // The stride follows the speed without snapping.
      current.timeScale=ease(current.timeScale,d.timeScale,8,dt||.016)
    }
  }
  // One pose step. `reset` starts the machine over (a character taken from
  // the pool, a respawn); `action` is the motor's or the trace's view.
  function update(dt,action,speed,reset=false){
    if(reset){
      controller.reset()
      mixer.stopAllAction()
      current=null
    }
    const d=controller.update(dt,action,speed)
    apply(d,dt)
    if(!action?.paused&&!d.hold)mixer.update(dt)
    return d
  }
  return {update,
    get state(){return controller.state},
    get clip(){return controller.clip},
    get playing(){return current},
    dispose(){mixer.stopAllAction();mixer.uncacheRoot(mixer.getRoot());current=null}}
}
