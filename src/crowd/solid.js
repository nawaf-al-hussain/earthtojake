// The others' bodies, as the player meets them, and how near a light
// figure may stand before it thins away. Pure, for the tests: no page, no
// crowd — the crowd (index.js) brings the live numbers each frame.
//
// THE PUSH. The fork's own, from the days its ghosts were solid: a body a
// shade over half a metre across, a window a shade under two metres tall —
// so players on different floors pass through each other — and no push
// past half a metre in one frame. Only the player is pushed; the others
// stand where the room says they stand, and moving them would desync it.
// The dead centre of a body pushes along +x, as there is no normal to read
// there.
export const RADIUS=.62, WINDOW=1.9, CAP=.45

// Pushes `p` ({x,y,z}, the player's feet) out of a body standing at `x,z`,
// along the horizontal normal, and says whether it did.
export function pushOut(p,x,z){
  const dx=p.x-x,dz=p.z-z
  const d=Math.hypot(dx,dz)
  if(d>=RADIUS)return false
  let nx=dx/d,nz=dz/d
  if(!isFinite(nx)||d<.05){nx=1;nz=0}
  const push=Math.min(RADIUS-d,CAP)
  p.x+=nx*push;p.z+=nz*push
  return true
}

// THE FADE. How far shown a light figure stands that is `d` from the
// camera and `to` from the player, when the room's figures reach `far`
// and its lines `farLine`, and `hold` is how much of them is their line
// (a swinging figure is kept past the figures' reach by it).
//
// Ghost (views.ghost, the room's own way): a figure thins from
// CLEAR_CAMERA of the camera and CLEAR_PLAYER of the player — near enough
// to touch, it is a screen of dots gone almost all the way out. A full
// character is never asked here; it stands solid until the camera is all
// but inside it.
//
// Otherwise (the fork's way): no one thins for coming near. Only the
// room's far edge fades a figure, as it always did, and the camera
// clears its own view — a figure the lens is about to enter thins from
// INSIDE out to CLEAR_NEAR, so a screen of dots is never all the screen.
export const CLEAR_CAMERA=[1.6,4.5], CLEAR_PLAYER=[1.2,3.2], INSIDE=.7, CLEAR_NEAR=[INSIDE,1.35]

export const smooth=(a,b,x)=>{const t=Math.min(1,Math.max(0,(x-a)/(b-a)));return t*t*(3-2*t)}

export function fadeOf(d,to,far,farLine,hold,ghost){
  const edge=1-smooth(far*.85,far,d)+hold*(smooth(far*.85,far,d)-smooth(farLine*.85,farLine,d))
  if(!ghost)return edge*smooth(CLEAR_NEAR[0],CLEAR_NEAR[1],d)
  return edge*smooth(CLEAR_CAMERA[0],CLEAR_CAMERA[1],d)*smooth(CLEAR_PLAYER[0],CLEAR_PLAYER[1],to)
}
