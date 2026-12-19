// The camera assist: left alone, the view comes round by itself to sit
// behind the way the player is moving. These are the rules it turns by, kept
// apart from the lens so they can be read and checked on their own. Angles
// are radians, times seconds and speeds metres a second.
const {abs,min,max,PI}=Math
const clamp=(x,a,b)=>min(b,max(a,x))
const smooth=(x,a,b)=>{
  const t=clamp((x-a)/(b-a),0,1)
  return t*t*(3-2*t)
}
const mix=(a,b,t)=>a+(b-a)*t
const degrees=PI/180

// After a hand leaves the view, how long the view stays where the hand put
// it, and how long the follow then takes to come back in.
export const hold=.7,ease=1
// The follow's share of the view, from the seconds since a hand last moved it.
export const share=rest=>smooth(rest,hold,hold+ease)
// In the air the body comes round slowly to where the view points. While it
// still has to, the wait after a hand runs this much slower: a look round a
// corner is where the player means to fly, and is not taken back on the way.
export const patience=.25

// Off by less than `near` the view is left alone, so a wobble does not move
// it and it comes to rest; from `far` on it turns in earnest.
export const near=4*degrees,far=18*degrees
// The player coming back toward the view is let come: past `side` it turns
// less, and from `back` on it stays put. It never flips.
export const side=100*degrees,back=130*degrees
export const before=angle=>1-smooth(abs(angle),side,back)

// The fastest it turns, by how fast the player goes: on foot (and in the
// water) from a walk to a sprint, and in the air from a hop to a full swing.
export const foot=[.5,1.15],air=[1,1.4]
export const most=(speed,aerial)=>aerial
  ?mix(...air,smooth(speed,12,42)):mix(...foot,smooth(speed,2.5,15))
// How keenly it turns for each radian it is off, up to that. The stick is
// relative to the view, so held to one side the way the player goes turns
// with the view and the two never meet: an even arc, wide for a small push
// and no tighter than the fastest turn. `lean` is that push, 0 to 1.
export const keen=(fastest,lean)=>mix(1.7,.75*fastest,min(1,2*lean))
// How quickly a turn gets going, and how quickly it stops.
export const quicken=3,settle=6
// Too slow to have a way to go, the view is left as it is.
export const going=(speed,aerial)=>aerial?smooth(speed,4,12):smooth(speed,.6,2.4)

// On a wall the view only sees that the climb is in front of it: off by more
// than this it comes part of the way, slowly.
export const climb=[35*degrees,60*degrees],climbing=.45

// The turn wanted, in radians a second, for a view `error` off a way gone
// at this speed, and for one off the wall of a climb.
export const behind=(error,speed,aerial,lean=0)=>{
  const fastest=most(speed,aerial)
  return clamp(error*keen(fastest,lean),-fastest,fastest)*smooth(abs(error),near,far)*going(speed,aerial)
}
export const facing=error=>Math.sign(error)*climbing*smooth(abs(error),...climb)*before(error)

// A wall can stand where the view would be. Under `tight` of its usual
// distance the view is squeezed, from `roomy` on it is free. It does not
// turn to where it would be squeezed, and where it is, it looks in steps of
// `step` for the nearest free heading, no further off than `reach`.
export const tight=.7,roomy=.85,step=12*degrees,reach=108*degrees
export const toward=ahead=>smooth(ahead,tight,roomy)
// The speed it gets out of a squeeze at, and how quickly it gets there.
export const escape=2,hurry=12
// No steeper than this to see over a wall, nor than `over` with no side to
// turn to: never from straight above.
export const steep=60*degrees,over=68*degrees

// One tick of the turn: from the speed it has toward the one it wants.
export function pace(rate,want,dt,quick=quicken){
  const most=(rate*(want-rate)<0?settle:quick)*dt
  return rate+clamp(want-rate,-most,most)
}
