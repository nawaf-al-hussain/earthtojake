import { mix, sat, sin, smooth } from './atelier.js'

// The web wings, as poses. The motor holds its own truth — action.gliding
// says the wing bears the fall and action.glide how much fuel is left —
// and acrobat.js eases a weight from it and calls step() with the state
// the pose needs (the bank of the turn, the landing brace) and draw()
// through overlay() like any other air family. Side +1 is the left arm
// or leg, as the rest of the solvers read it.
//
// The shape: arms abducted wide and near taut, the web stretched from the
// underside of each arm down to the hip, chest pitched into the wind by
// the travel speed, head up and eyes on the path ahead, legs trailing
// soft. The whole figure banks into the turn. As the fuel runs out the
// arms droop inward and the elbows soften — the wing sags. As the ground
// comes up (the motor's own landing brace) the arms sweep forward and the
// legs swing under the hips, handing the body to the landing styles.
export function glide({spine,pelvis,leg,arm,pitch,yaw,roll}) {
  let bank=0, brake=0, fuel=1, clock=0, wobble=0
  // Called every tick while the acrobat owns the body, whatever the draw
  // weight — so the breath keeps its pace through holds and blends.
  function step(t,dt,reset,action,v,inBank,inBrake) {
    bank=inBank
    brake=inBrake
    fuel=sat(action.glide??1)
    clock=reset ? 0 : clock+dt
    // A slow wing-breath, each body a little out of step with the others
    // (beat.variation seeds it through the action age below).
    wobble=Math.sin(clock*2.1+((action.age??0)*3.7)%(Math.PI*2))
  }
  function draw(beat,v) {
    const run=Math.hypot(v.x,v.z)
    const speed=smooth(3,26,run)
    const sag=1-fuel
    const h=beat.hand||1
    // The fall itself is in the shape: the chest noses into a fast sink
    // and lifts again as the ground asks for the flare. The path, not a
    // held glide, decides the pitch.
    const fall=smooth(2,26,-v.y)
    const lean=13+17*speed-4*sag+21*fall-9*brake
    const tilt=-27*bank+h*(2+3*wobble*.22)
    const base=roll(tilt).multiply(pitch(lean))
    const hip=base.clone().multiply(yaw(h*(3+2*wobble*.3)-5*bank))
    const back=base.clone().multiply(pitch(2+3*sag+5*fall)).multiply(yaw(h*-4-6*bank))
    // The head keeps the horizon ahead of the dive: it lifts against the
    // nose-down chest and settles forward with the flare.
    const head=roll(tilt*.44).multiply(pitch(lean*.3-9-6*sag-17*fall+6*brake)).multiply(yaw(11*bank))
    pelvis.set(-h*.02,.942-.03*sag+.014*sin(clock*1.13)-.05*fall*(1-brake),.052+.02*speed)
    spine(hip,back,head)

    // The turn lives in the legs too: the inner knee draws up under the
    // bank while the outer leg trails long, a fast sink streams them
    // back under the chest, and both swing ahead for the landing.
    const inside=Math.abs(bank)
    const trailLift=-7+3*wobble-5*sag+56*brake-9*fall*(1-brake)-14*inside
    const trailKnee=15+5*wobble+14*sag+27*brake+16*inside+10*fall
    const reachLift=9-4*speed+34*brake+11*fall*(1-brake)-8*inside
    const reachKnee=23+12*sag+31*brake+9*inside+14*fall
    leg(h,base,trailLift,6+2*bank,5,trailKnee,24-8*brake,4)
    leg(-h,base,reachLift-3*bank,9-3*bank,8,reachKnee,19,6)

    // The arms carry the web: abducted to just past the horizontal (the
    // Carla bind hangs the arms low, so the roll reads level near 88),
    // elbows nearly straight, the whole span banking, and the hands
    // sweeping back a touch as the dive steepens. Out of fuel the arms
    // fall inward and the elbows soften; landing, both sweep ahead of
    // the chest, hands open.
    const spread=88-4*wobble-14*sag-36*brake+7*bank*h-6*fall
    const raise=7+3*wobble-9*sag+5*fall
    const taut=11+7*sag+24*brake+3*wobble
    const ahead=-7+3*sag+36*brake-12*fall
    arm(h,raise+h*4*bank,spread,ahead,taut,.06,9,-7)
    arm(-h,raise-h*4*bank,spread,ahead+2,taut+2,.08,7,-9)

    return {
      aimX:.34*bank-.05*h,
      aimY:.24-.18*brake+.05*sag-.22*fall,
      furrow:-.24-.12*speed-.14*fall,
      drag:-.5*bank+.3*speed+.2*fall,
      jolt:.72-.3*brake-.15*fall
    }
  }
  return {step,draw}
}
