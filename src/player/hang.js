import {sin,mix,smooth} from './atelier.js'

// The top of the arc between two lines. The body opens out of the release,
// holds one clear shape while it is weightless, then gathers and sends the
// next hand up for the line on the way down. Each shape below is a pair of
// drawings, at the crest and on the descent, in the acrobat's own terms:
//   lean, cant, hip turn, rib fold, rib twist, chin
//   trailing leg and leading leg: lift, open, turn, knee, toe, bank
//   near arm and far arm: lift, open, cross, bend, grip, twist, wrist
const shapes=[
  // Arch. Chest to the sky, the old hand thrown high and the other left
  // low behind, one knee driven high and out.
  [[[-16,13,12,-13,-15,-10],[-27,13,6,31,34,5],[68,24,46,112,10,-7],
     [152,38,8,22,.03,16,-17],[-48,58,4,24,.05,11,-13]],
   [[9,7,7,6,-9,10],[-12,12,6,44,29,5],[50,20,30,90,14,-6],
     [104,46,8,24,.06,14,-14],[-36,52,5,24,.08,10,-12]]],
  // Hurdle. A long split in the line of travel, opposite elbow driving.
  [[[21,-6,-13,7,-21,-4],[-47,9,5,71,31,4],[86,11,10,24,6,-5],
     [74,27,16,41,.31,14,-6],[-56,42,7,27,.22,9,-13]],
   [[30,-4,-8,9,-12,8],[-24,11,6,52,28,4],[66,14,12,57,11,-6],
     [48,34,13,36,.22,13,-9],[-42,46,6,26,.16,9,-13]]],
  // Float. Leaning back on the air, one leg long and the other knee up and
  // out, the old hand high on the diagonal and the other low.
  [[[-9,-14,8,14,10,-17],[22,14,10,24,17,4],[80,30,40,96,7,-6],
     [30,128,5,13,.04,13,-19],[-30,38,3,17,.06,9,-15]],
   [[6,-8,6,12,7,2],[20,13,8,36,22,4],[60,24,24,84,10,-6],
     [16,92,7,19,.07,12,-15],[-23,44,5,21,.09,9,-13]]],
  // Star. A cartwheel of limbs, cocked over toward the old hand.
  [[[4,23,-9,-4,13,-6],[-9,44,8,12,27,6],[21,48,12,31,19,-7],
     [38,112,3,9,.02,18,-12],[-17,96,3,12,.03,12,-15]],
   [[14,12,-5,4,8,6],[-11,21,7,36,26,5],[42,22,12,72,13,-6],
     [22,81,6,18,.05,15,-13],[-24,74,4,19,.07,10,-13]]],
  // Reach. Laid out for the far line already at the crest — the free hand
  // thrown long ahead, the old hand trailing low behind, the legs staggered
  // wide like a stride taken through the sky, and on the fall the reach
  // only lengthens.
  [[[12,-9,14,10,-14,7],[-38,10,8,38,24,6],[62,16,12,52,12,-8],
     [-52,14,10,30,.07,12,-10],[148,30,12,20,.05,10,-12]],
   [[22,-6,10,14,-10,3],[-30,12,6,46,22,5],[54,14,10,66,10,-7],
     [-44,16,8,40,.08,10,-9],[136,26,10,26,.06,9,-11]]],
  // Coil. Both knees gathered up and folded, the chest folding over them,
  // the near hand holding the lead knee and the far hand already reaching
  // for the line — the compact one between two lines. On the fall the
  // chest lifts and the knees start to uncoil, the reach opening out of
  // the gather.
  [[[10,-6,8,22,-8,34],[64,6,6,92,22,4],[46,18,-4,74,16,-3],
     [22,20,18,72,.5,9,2],[96,12,10,34,.1,12,-8]],
   [[16,2,4,10,-6,12],[40,10,4,58,18,3],[30,14,-6,48,14,-4],
     [8,16,12,44,.3,10,0],[120,20,8,30,.08,12,-10]]],
  // Pike. Folded at the hips at the crest — the legs long and together
  // ahead with the toes pointed, the chest folding down over them, the
  // near hand swept back long behind and the far hand reaching down the
  // shins. On the fall the chest lifts out of the fold a touch, the legs
  // hold their long line, and the reach is already forward when the send
  // takes it up for the line.
  [[[8,-6,6,30,-8,22],[52,8,4,10,30,3],[58,6,-4,12,28,-3],
     [-46,12,6,16,.05,10,-9],[96,6,8,20,.06,12,-8]],
   [[12,-4,8,18,-6,10],[44,8,4,14,26,3],[50,6,-4,16,24,-3],
     [-38,14,6,18,.06,10,-8],[112,10,8,18,.07,12,-8]]],
  // Needle. One clean line pointed at the far anchor: both arms thrown
  // ahead together with the elbows nearly straight, the legs long and
  // together streaming behind with the toes pointed, the body laid into
  // the course. On the fall the chin lifts, the near hand rises early to
  // send and the far hand is already on its way up for the line.
  [[[14,-4,-4,8,0,4],[-42,6,2,10,32,3],[-36,8,0,8,33,2],
     [126,10,4,10,.05,12,-8],[118,8,6,8,.05,10,-10]],
   [[18,-2,-2,6,0,12],[-40,6,2,8,33,3],[-34,8,0,8,33,2],
     [132,12,2,8,.04,10,-6],[112,10,6,10,.05,10,-9]]],
  // Hammock. Laid back into the air at the crest — the chest open to the
  // sky behind the course, both hands up along the old line's direction
  // like holding its edge, the knees softly drawn one above the other,
  // the chin lifted back. On the fall the body opens out of the hammock,
  // the legs lengthen into the send and the far hand is already reaching
  // for the line.
  [[[-30,8,-6,-10,-8,16],[-38,14,4,34,30,4],[-24,10,2,26,26,-2],
     [118,20,10,18,.12,10,-6],[64,26,8,26,.08,12,-8]],
   [[-14,6,-4,-6,-6,10],[-24,10,4,26,26,2],[-16,8,2,20,24,-2],
     [104,18,8,16,.10,10,-6],[92,22,6,20,.08,12,-8]]],
  // Scroll. Wound a quarter-turn about the old line's axis at the crest —
  // the twist the crest has never held (its next-wound shape carries less
  // than two-thirds of this). The chest yawed round toward the old hand
  // with the hips countering, the near hand thrown across up the old line
  // with the elbow folded, the far hand resting low behind the hip, the
  // legs long together with soft knees, the head looking back over the
  // lead shoulder. On the fall the wound body unwinds square into the
  // send and the far hand reaches for the line.
  [[[12,5,-12,-4,36,-16],[-28,12,6,24,28,4],[16,10,-4,20,26,-2],
     [88,16,24,58,.3,10,-6],[-42,12,8,26,.16,10,-8]],
   [[18,3,-6,-2,14,-8],[-34,8,4,14,30,3],[22,8,-2,12,28,-2],
     [96,20,10,40,.14,10,-8],[-36,14,6,22,.12,10,-9]]],
  // Drop. The compose before the fall: both hands up along the old
  // line's direction, the body gathered straight down under them — the
  // chest square to the course with no wound twist, the legs hanging
  // together with soft knees and the toes pointed, the chin already down
  // the fall. On the descent the chest squares into the send, the near
  // hand rises early for the next line and the far hand follows, the
  // legs staying under the hips.
  [[[-18,4,-4,6,2,12],[46,7,3,18,30,3],[54,6,-3,22,28,-3],
     [128,14,6,16,.10,10,-6],[96,12,4,20,.08,12,-8]],
   [[-8,3,-2,2,0,6],[40,8,3,14,28,3],[48,7,-3,18,26,-3],
     [136,16,8,14,.12,10,-6],[108,14,6,18,.08,12,-8]]]
]
export const hangShapes=shapes.length

// A turn about the spine keeps the limbs close to the axis. The pencil is
// upright for a twist and laid along the course for a roll.
const spinShape=[[5,9,6,7,-8,-4],[-7,5,3,13,38,3],[47,9,6,96,27,-4],
  [41,13,43,116,.52,9,4],[36,16,38,109,.47,12,6]]
// A flip goes round a ball: knees to the chest, chin down, the hands on
// the shins.
const tuckShape=[[24,4,4,34,-4,50],[112,13,4,134,22,3],[104,16,6,128,26,-4],
  [62,22,34,78,.62,10,2],[56,24,30,84,.58,12,4]]

export function hang({spine,pelvis,leg,arm,pitch,yaw,roll}) {
  const pose=shapes[0][0].map(row=>row.slice())
  const [torso,back,front,near,far]=pose
  const face={}

  // Wait for the release to finish its follow-through. Give way to a long
  // fall, a dive and the ground.
  function weight(beat,v,action) {
    const room=smooth(2.5,7,action.clearance??0)*smooth(.24,.5,action.touchdown??Infinity)
    return smooth(.16,.4,beat.age)*smooth(-25,-15,v.y)*room
  }

  function draw(beat,v,bank,shape) {
    const h=beat.hand
    const z=beat.variation*2-1
    const [crest,fall]=shapes[shape%shapes.length]
    // Settle into the crest a little early and keep it past the top.
    const drop=smooth(-1.5,-13,v.y)
    const breath=sin(2.3*beat.age+3*beat.variation)
    for(let r=0;r<5;r++) for(let k=0;k<pose[r].length;k++)
      pose[r][k]=mix(crest[r][k],fall[r][k],drop)
    // The next hand goes up for the line as the fall begins. The eyes
    // have already left for the far side of the street.
    const send=smooth(-3,-12,v.y)
    // A held shape still lives. The limbs run a little past it and come
    // back, then the legs keep a slow scissor with the arms against them.
    const since=Math.max(0,beat.age-.3)
    const settle=Math.exp(-5*since)*sin(8*since)
    const walk=sin(5*beat.age+6*beat.variation)
    const trail=sin(5*beat.age+6*beat.variation-1.2)
    const live=1-.6*send
    // Seen from behind, a shape square to the course is a cross. She comes
    // round toward the old hand all the way up, three-quarters on at the
    // top, and unwinds into the reach. The faster and flatter the flight,
    // the further she lies into it, with the legs and arms left behind.
    const risen=1-v.y/Math.max(12,beat.vy)
    const round=h*(12+40*smooth(.15,.95,risen))*(1-send)
    const lay=smooth(30,75,Math.hypot(v.x,v.z))*(.45+.55*smooth(30,12,beat.vy))
    const lean=torso[0]+4*z+2*breath+2.5*walk*live+34*lay
    const cant=h*(torso[1]+3*z+9*(1-send))-21*bank
    const base=yaw(round).multiply(roll(cant)).multiply(pitch(lean))
    const hip=base.clone().multiply(yaw(h*torso[2]))
    const chest=base.clone().multiply(pitch(torso[3])).multiply(yaw(h*(torso[4]+16*send)+13*bank))
    const head=roll(.4*cant).multiply(pitch(.45*lean+torso[5]+9*send))
      .multiply(yaw(-h*(9+13*send)+17*bank))
    pelvis.set(-h*.03,.905+.014*breath,-.05-.03*drop)
    spine(hip,chest,head)
    back[0]+=3*breath+(11*walk+12*settle)*live-14*lay
    back[3]=Math.max(4,back[3]+(14*trail+10*settle)*live)
    front[0]-=(9*walk+9*settle)*live
    front[3]=Math.max(4,front[3]-5*breath-12*trail*live)
    leg(h,base,...back)
    leg(-h,base,...front)
    near[0]+=(8*trail-10*settle)*live-18*lay
    near[3]=Math.max(4,near[3]+6*walk*live)
    near[6]+=6*breath
    far[0]-=(8*trail+8*settle)*live+18*lay
    far[1]+=4*walk*live
    far[6]-=5*breath
    // The old hand was the near one. The far hand takes the next line.
    far[0]=mix(far[0],128+9*z,send)
    far[1]=mix(far[1],33,send)
    far[2]=mix(far[2],15,send)
    far[3]=mix(far[3],27,send)
    far[4]=mix(far[4],.16,send)
    near[0]=mix(near[0],-36,.6*send)
    near[1]=mix(near[1],48,.6*send)
    arm(h,...near)
    arm(-h,...far)
    face.aimX=.33*bank-.25*h*send
    face.aimY=mix(.3,-.12,drop)+.2*send
    face.furrow=-.12-.2*send
    face.drag=.3*h*breath
    face.jolt=mix(-.5,.4,drop)
    return face
  }

  // Draw the limbs in for the fast part of a turn and let them out again
  // into the shape that follows. `tuck` gathers them into a ball instead.
  function spin(beat,bank,level,tuck=0) {
    const h=beat.hand
    const [t,a,b,l,r]=spinShape
    const [tt,ta,tb,tl,tr]=tuckShape
    const ball=(from,k,to)=>from.map((x,i)=>mix(x,to[i],k))
    // A roll keeps the line of the release: laid back, shoes first.
    const lean=mix(mix(t[0],-63,level),tt[0],tuck)
    const base=roll(h*mix(t[1],tt[1],tuck)-14*bank).multiply(pitch(lean))
    pelvis.set(0,.93,-.03-.06*level)
    spine(base.clone().multiply(yaw(h*mix(t[2],tt[2],tuck))),
      base.clone().multiply(pitch(mix(t[3],tt[3],tuck))).multiply(yaw(h*mix(t[4],tt[4],tuck))),
      roll(-9*bank).multiply(pitch(mix(mix(t[5],-38,level),tt[5],tuck))))
    leg(h,base,...ball(a,tuck,ta))
    leg(-h,base,...ball([mix(b[0],8,level),b[1],b[2],mix(b[3],29,level),b[4],b[5]],tuck,tb))
    // One fist leads a roll. Both elbows fold across the ribs in a twist.
    arm(h,...ball([mix(l[0],158,level),mix(l[1],12,level),mix(l[2],17,level),mix(l[3],14,level),l[4],l[5],l[6]],tuck,tl))
    arm(-h,...ball(r,tuck,tr))
    face.aimX=.3*bank
    face.aimY=mix(.1,-.3,tuck)
    face.furrow=-.4
    face.drag=.6*h
    face.jolt=.2
    return face
  }
  return {weight,draw,spin}
}
