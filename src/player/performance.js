import {sin,cos,PI,sat,smooth,mix,rng} from './atelier.js'

// How much of the last release's momentum a chained cast carries into its
// gesture. The run builds and saturates: each link carries less new energy
// than the last, the fourth and beyond at full carry. Shared with the
// swing's timing tests.
export function chainBuild(links) {
  const ceiling = 1-Math.exp(-.38*4)
  return links ? (1-Math.exp(-.38*Math.min(links,4)))/ceiling : 0
}

// Pose families, in the same order as the launch and flight drawings below:
// reach, split stride, folded knees, turning across the body, broad float,
// and nine takes only a cast can offer: the speed line, the lazy hang, the
// plumb, the swan, the swallow, the helix, the sail, the compass, and the
// kite. Prefer economical shapes at rest and longer lines at a full sprint.
// The swing row is the pendulum's cast list, and it is re-tuned when the
// cast grows: the five originals and the speed line carry it — 23 of 31 —
// and the nine cast-only takes stay reachable as spices, one to three.
// (It was last tuned at seven takes and mechanically appended until the
// originals drew 45% and the accent-less lines 42%; round 15's rebalance.)
const emphasis = {
  stand: [6,1,3,2,6,0,0,0,0,0,0,0,0,0],
  stride:[4,7,3,3,4,0,0,0,0,0,0,0,0,0],
  run:   [5,8,4,5,3,0,0,0,0,0,0,0,0,0],
  bound: [4,8,6,5,2,0,0,0,0,0,0,0,0,0],
  edge:  [1,2,2,4,8,0,0,0,0,0,0,0,0,0],
  wall:  [3,5,3,4,2,0,0,0,0,0,0,0,0,0],
  swing: [4,4,4,4,4,3,2,1,1,1,1,1,1,1]
}

// In the offline capture and test builds, ?take=N pins a pose family so
// its take can be looked at on every solver without waiting for the draw
// to offer it. ?vary=F pins the seeded variation the same way, so a perch
// draws its gargoyle (below .5) or its rest (from .5) on demand.
const debug = (typeof __CAPTURE__!=='undefined' && __CAPTURE__) ||
  (typeof __TEST__!=='undefined' && __TEST__)
const pinned = (() => {
  if (!debug) return null
  const params = new URLSearchParams(globalThis.location?.search ?? '')
  const raw = params.get('take')
  if (raw == null || raw === '') return null
  const take = Number(raw)
  return Number.isInteger(take) && take>=0 && take<=13 ? take : null
})()
const pinnedVary = (() => {
  if (!debug) return null
  const vary = Number(new URLSearchParams(globalThis.location?.search ?? '').get('vary'))
  return vary>=0 && vary<=1 ? vary : null
})()

// The feel restoration (the owner's ladder verdict: swing-t2 is the last
// build whose swing, fall and dive read like the original game's): the draw
// rows default to that build's own — the five original takes at three and
// the two original cast takes at two, the exact row swing-t2 swung with —
// and the dive chooser to its seven-slot birth row. The fork's families
// stay in the code (the test builds pin them through ?take=N) and return to
// the draw one at a time on the owner's word. The debug builds may read
// ?ab=damaged to draw the shipped fourteen-slot rows again; production
// never reads the URL.
export const RESTORED_SWING=[3,3,3,3,3,2,2]
export const RESTORED_DIVE=[1,1,1.5,1,1,1,.8]
const SHIPPED_DIVE=[1.4,.8,1,1,.9,1.2,.7,1.3,.9,.4,.4,.4,1.2,1.2]
const abParams=()=>new URLSearchParams(globalThis.location?.search ?? '')
// The A/B pin for the original feel, in the same debug builds: ?ab=takes (or
// ?ab=original) draws the swing from the original game's row — the five
// original takes at even weight and nothing else. Kept for the older links;
// the restoration's row is the one the verdict asked for, so the pin now
// agrees with the default.
export const ORIGINAL_SWING=[4,4,4,4,4]
const abTakes=debug && /^(takes|original)$/.test(abParams().get('ab') ?? '')
const abDamaged=debug && abParams().get('ab')==='damaged'
export function swingRow(){ return abDamaged ? emphasis.swing : abTakes ? ORIGINAL_SWING : RESTORED_SWING }
export function diveRow(){ return abDamaged ? SHIPPED_DIVE : RESTORED_DIVE }

// Every viewer keeps its own random sequence, so a cast draws from the one
// thing they all share instead: where the line is stuck. The anchor crosses
// the wire a few centimetres loose, so it is read on a coarse grid.
const GRID=4
// What happens off that line (a jump, a fall, a dive) draws from the same
// anchor, salted by its kind and how many of that kind have come since.
export function fromAnchor(anchor,salt=0) {
  const [x,y,z]=[anchor.x,anchor.y,anchor.z].map(v=>Math.round(v/GRID))
  let seed=Math.imul(x,73856093)^Math.imul(y,19349663)^Math.imul(z,83492791)
  seed^=Math.imul(salt,0x27d4eb2d)
  // stirred, so neighbouring anchors do not give neighbouring sequences
  seed=Math.imul(seed^(seed>>>16),0x45d9f3b)
  seed=Math.imul(seed^(seed>>>16),0x45d9f3b)
  return rng((seed^(seed>>>16))>>>0 || 1)
}

// Record the impulse once, while the grounded stride and its support foot
// are still known. A jump, its apex and its landing share the same choices.
export function repertoire() {
  let draw, previous, mode, since, count, grounded, pace, repeat, style, last, line
  const offLine=[0,0,0,0,0]
  const since_=kind=>line && fromAnchor(line,1+kind+offLine.length*offLine[kind]++)
  const beat = {}
  function choose(weights,shared) {
    // From a shared sequence the draw is over every family, and a repeat is
    // redrawn: two viewers with different histories still land together.
    if(shared) {
      const before=style, older=last, sum=weights.reduce((a,w)=>a+w,0)
      let pick=0
      for(let tries=0;tries<12;tries++) {
        let n=shared()*sum
        pick=0
        while(pick<weights.length-1 && (n-=weights[pick])>=0) pick++
        if(pick!==before && pick!==older && weights[pick]>0) break
      }
      last=before
      style=pinned!=null ? pinned : pick
      return style
    }
    let total=0
    const chances=weights.map((w,i)=>{
      const share=i===style || i===last ? 0 : w
      total+=share
      return share
    })
    let n=draw()*total
    last=style
    style=0
    while(style<weights.length-1 && (n-=chances[style])>=0) style++
    if(pinned!=null) style=pinned
    return style
  }
  return (t,dt,speed,reset,action,takeoff=0)=>{
    const next=action?.mode??'ground'
    const age=action?.age??0
    const hand=action?.hand||0
    if(reset || !draw) {
      draw=rng(771831)
      previous=1
      count=repeat=pace=since=0
      line=null
      grounded=-Infinity
      style=last=-1
      mode=null
      Object.assign(beat,{origin:'stand',foot:1,push:1,plant:0,touch:-1,style:0,hand:1,
        variation:pinnedVary!==null?pinnedVary:.5,
        count:0,rush:0,chain:0,age:0,speed:0,vy:0,fromWall:false,fromWater:false,links:0,dive:false})
    }
    const v=action?.velocity
    const horizontal=v ? Math.hypot(v.x,v.z) : speed
    const changed=mode!==next
    const fall=next==='air' && changed && mode!=='jump' && mode!=='swing'
    const jump=next==='jump' && changed
    const cast=next==='swing' && (changed || hand && hand!==beat.hand)
    const climb=next==='wall' && changed
    const hurdle=next==='vault' && changed && mode!=='wall'
    if(next!=='swing' && next!=='air') beat.links=0
    if(jump || fall || cast || climb || hurdle) {
      const groundJump=jump && (mode==='ground' || mode==='land')
      const running=!groundJump ? horizontal : mode==='ground' && pace>.45 && horizontal<=17.6 ?
        pace : Math.max(horizontal*.65,pace)
      const edge=fall && (v?.y??0)<2
      const origin=cast?'swing':hurdle?'vault':edge?'edge':climb||mode==='wall'?'wall':
        running>10.5?'bound':running>3.6?'run':running>.56?'stride':'stand'
      const follow=groundJump && t-grounded<.68 && count>0
      const chain=follow ? Math.min(3,beat.chain+1) : 0
      // A deliberate push has a loaded foot. With both feet settled, shift
      // the weight naturally, sometimes using the same side twice.
      const wallFoot=mode==='wall' ? beat.plant : 0
      // The line last cast is what every viewer saw; a new one starts the
      // counts again.
      const anchored=cast && action?.shared && action.anchor
      if(anchored) { line=action.anchor.clone(); offLine.fill(0) }
      const shared=anchored ? fromAnchor(line) :
        !cast && action?.shared ? since_(jump?0:fall?1:climb?2:3) : null
      // the variation is the first thing drawn off a line, so a history of
      // styles that differs cannot shift it
      const offered=shared && !cast ? shared() : null
      let foot=wallFoot || takeoff || (repeat || draw()<.63 ? -previous : previous)
      beat.plant=0
      if(!cast) beat.push=foot
      else if(!mode) beat.push=hand||foot
      if(cast && hand) foot=hand
      repeat=foot===previous ? repeat+1 : 0
      previous=foot
      since=t-age
      // The swing draws from the shipped row, or the original's five when the
      // ?ab pin asks; every other origin keeps its own row.
      const row=origin==='swing' && !hurdle ? swingRow() : emphasis[hurdle?'wall':origin]
      const shape=choose(row,shared)
      if(cast && (beat.origin==='release'||mode==='swing')) beat.links++
      Object.assign(beat,{
        origin,count:++count,chain,foot,touch:-foot,hand:hand||foot,
        speed:horizontal,vy:v?.y??11,style:shape,variation:shared ? (draw(),offered ?? shared()) : draw(),
        rush:smooth(0,15.5,running),fromWall:mode==='wall',fromWater:mode==='swim'
      })
    } else if(next==='air' && mode==='swing') {
      since=t-age
      beat.origin='release'
      beat.speed=horizontal
      beat.vy=v?.y??0
    } else if(next==='vault' && changed) {
      beat.origin='vault'
      beat.hand=hand||-beat.plant||beat.foot
    }
    if(next==='ground'||next==='land') {
      if(changed && mode!=='land') grounded=t
      pace=speed
    }
    // A fresh press of the dive asks for a shape of its own: every tap
    // redraws the plunge out of the families, never the one just drawn,
    // so working the button walks one fall through different dives. The
    // passively earned steep falls keep the shape their jump chose.
    // The row is the dive's cast list. Round 17 was its first retune since
    // birth (the line flavors leading, the generics at spices); the feel
    // restoration draws the birth row the verdict's build dove with, the
    // retuned row behind the ?ab=damaged pin until the owner asks it back.
    const diving=!!action?.dive && !action.anchor && !action.ascent
    if(diving && !beat.dive) {
      const shared=action.shared ? since_(4) : null
      const offered=shared && shared()
      style=choose(diveRow(),shared)
      Object.assign(beat,{style,variation:shared ? (draw(),offered) : draw(),dive:true})
    } else if(!diving && beat.dive) beat.dive=false
    beat.age=Math.max(0,t-since)
    mode=next
    return beat
  }
}

// Five pairs of silhouettes. The first is on extension, the second just
// past the crest. The arms and legs travel between them on separate clocks.
// Each row holds the values for the corresponding solver in acrobat.js.
//   chest pitch, roll, twist, counterturn of hips, head turn
//   trailing leg, leading leg, reaching arm, following arm
const lines = [
  // A long push from the ball of one foot, eyes following a high reach.
  [
    [[ 4,  5,-11,16, 9],[-15, 8, 4, 17,32, 3],[ 66,13,17,102,15,-7],
      [158,34,11,18,.14, 11,-11],[-38,42, 9,37,.45, 10,-12]],
    [[18, 13,-16,11,-4],[ 15,18, 7, 67,24, 6],[ 91,24,23,115, 8,-8],
      [137,53,16,11,.03, 26, -9],[-36,77,13,16,.06, 21,-17]]
  ],
  // A runner's leap. One elbow drives, the back heel folds then whips out.
  [
    [[24, -6,-19,23, 6],[-28,10, 6, 61,27, 4],[ 96,12, 9,126, 4,-5],
      [ 65,39,13,83,.74, 18, 12],[-62,41,14,58,.64, 12, -9]],
    [[38, -9,-13,20, 1],[-15,18,14, 29,30, 8],[ 77,12,15, 73,12,-3],
      [ 64,53, 8,57,.43, 11, -4],[-37,41, 1,29,.17,  7,-19]]
  ],
  // Both heels draw up, at different heights. Let one open palm trail.
  [
    [[14,  5,  9, 6,-8],[ 11,11,10, 46,22, 6],[ 63,23,13,109, 9,-6],
      [ 97,54,19,51,.42,  3,  9],[ 18,38,10,44,.22,  4, -2]],
    [[42, 18, 23,-9,-9],[ 72,25,20,131, 9, 9],[108,16,11,135, 4,-8],
      [-32,47, 9,21,.11, 13, -8],[ 36,62,24,34,.17, 25,-21]]
  ],
  // A low shoulder cuts across the supporting leg, the far hand opens.
  [
    [[19,-15,-32,18,11],[ -9,12,12, 38,21, 6],[ 78,21,19,116, 8,-5],
      [ 53,23,34,64,.57,  6, -4],[-46,71, 3,25,.13, 12,-16]],
    [[28,-24,  6,32,22],[ 34, 9,13,108,14, 2],[ 85,29,18, 99, 9,-9],
      [ -9,51,13,38,.19, 15,-10],[102,68,19,12,.05, 21,-12]]
  ],
  // A moment of suspension, hands high and uneven, knees well apart.
  [
    [[ 8,  8, -9, 4, 4],[ -5,10, 5, 21,31, 5],[ 47,18,12, 85,21,-4],
      [117,54, 8,39,.11, 12, -8],[-38,64, 2,22,.13,  2, -4]],
    [[19, 14,-14,11, 4],[ 21,14,12, 83,24, 6],[ 70,23,20,104,12,-4],
      [ 21,86, 8,23,.05, 18,-13],[-35,97, 4,13,.09, 17,-15]]
  ],
  // The speed line: laid out along the course, both arms trailing back,
  // the legs streaming behind with the toes pointed.
  [
    [[26,-8, 4,-6,-10],[-30, 7,3,12,28, 3],[-14,10,5,10,24,-5],
      [-48,16, 8,20,.40, 10,-12],[-58,26, 6,14,.30, 12, -8]],
    [[38, 0, 2,-2, -6],[-20,10,4,22,26, 4],[ -6,12,6,16,22,-4],
      [-36,22, 7,24,.24, 11,-10],[-46,34, 6,20,.18, 10, -9]]
  ],
  // The lazy hang: loose knees, one arm resting low, the other shoulder
  // quiet, the chin wandering.
  [
    [[10, 6,-8, 8, 10],[ 34,12,6,48,20, 4],[ 52,16,8,62,14,-6],
      [ 22,30,10,34,.16,  8,  6],[-26,44, 8,28,.10, 12,-10]],
    [[18,10,-6,12,  8],[ 46,14,7,58,16, 5],[ 64,18,9,72,12,-6],
      [ 30,34,11,40,.14,  8,  4],[-18,50, 9,34,.10, 11, -9]]
  ],
  // The plumb: a straight hang under the line. Legs together and a touch
  // ahead of the fall, toes down, the free arm folded up behind the head,
  // the chest open and quiet — the composed one, almost still.
  [
    [[-4, 3,-5,-7, 9],[ -8, 4, 3,18,30, 3],[-12, 5,-2,14,28,-3],
      [-38,10, 6,74,.08, 14, -8],[126,18,-6,88,.12,-10,  6]],
    [[-1, 5,-3,-4, 6],[ -6, 5, 2,12,26, 2],[ -9, 6,-1,10,24,-2],
      [-30,12, 5,62,.08, 12, -6],[118,16,-5,80,.12, -9,  5]]
  ],
  // The swan: laid out on the back, chest arched to the sky, the legs
  // streaming long behind with the toes pointed, both arms swept out and a
  // little back, the chin lifted — the line holds the whole fall. On the
  // descent the chest starts down and the knees coil a touch for the
  // gather, the arms still holding the wide line.
  [
    [[-18, 4,-6,-22,-6, 30],[-24, 8, 3, 12,26, 3],[-30,10,-4, 14,28,-3],
      [-52,22, 6, 18,.08, 12,-10],[-58,30, 4, 22,.06, 12, -8]],
    [[ -8, 6,-4,-12,-6, 12],[-16, 8, 2, 24,22, 2],[-20,12,-2, 28,22,-2],
      [-44,20, 5, 24,.08, 11, -9],[-50,26, 3, 26,.06, 11, -7]]
  ],
  // The swallow: laid out face-down under the line — the front-arch
  // counterpart the swan's back arch has lacked. The chest is pressed
  // forward into a hollow, both arms thrown out ahead like wings with the
  // elbows soft, the legs streaming long together behind with the toes
  // pointed. The dive lies deeper into the course and the wings hold
  // their line while the legs trail a little lower.
  [
    [[28,-4, 6,-14,-10],[-26, 5, 2, 12,28, 2],[-34, 6,-2, 14,26,-2],
      [ 72,30, 8, 18,.07, 10, -8],[ 58,34, 6, 20,.06, 11, -7]],
    [[36,-2, 4,-10, -8],[-32, 4, 2, 16,24, 2],[-40, 5,-2, 18,22,-2],
      [ 64,26, 6, 22,.07, 10, -7],[ 50,30, 4, 24,.06, 11, -6]]
  ],
  // The helix: a quarter-turn wound about the line. The chest yawed round
  // toward the old hand with the hips countering, the head looking back
  // over the lead shoulder, the free arm thrown up the line across the
  // body with the elbow folded, the other resting low behind the hip, the
  // legs staggered one ahead of the other with a soft bend — the wound
  // one between the still arches. The dive unwinds: the twist relaxes,
  // the lead leg reaches long while the trail leg keeps its bend.
  [
    [[ 6, 4, 27,-13,-19,  8],[ -6,12,-8, 30,26,-5],[ 20,10,10, 32,27, 4],
      [ 58,26,-14, 44,.14, 12,  6],[-42,14,10, 26,.18, 10, -8]],
    [[10, 6, 31,-16,-22,  6],[ -2,10,-6, 26,27,-4],[ 24, 8, 8, 28,28, 2],
      [ 64,24,-16, 38,.12, 10,  4],[-46,12, 8, 22,.16,  9, -6]]
  ],
  // The sail: rolled square to the course — the side arch the two face-up
  // arches have lacked. The chest wound flat with the hips following
  // round, the shoulders stacked one over the other, the free arm pressed
  // low along the body, the legs streaming long together behind with the
  // toes pointed. The dive holds the roll a touch longer, the legs
  // keeping their line.
  [
    [[10, 2, 34, -8, -6],[-20, 6, 3, 14,28, 3],[-26, 8,-2, 16,26,-3],
      [-44,20, 6, 20,.09, 12, -8],[-50,26, 4, 24,.07, 11, -7]],
    [[16, 4, 28, -6, -4],[-24, 8, 2, 16,26, 3],[-30,10,-2, 18,24,-3],
      [-40,22, 5, 22,.08, 11, -7],[-46,28, 3, 26,.06, 10, -6]]
  ],
  // The compass: the legs split wide to both sides from the hips — the
  // sideways spread no flight family holds (every family's feet stay
  // within half a metre of each other). The two straight lines drawn
  // about the hips' hinge, the knees near straight, the toes pointed;
  // the chest lays square to the course like the face-up arches — no
  // roll and no wound twist — both arms pressed low along the body. The
  // dive keeps the split and lays the body a touch deeper into the fall.
  [
    [[16, -3, 2, -12, -6],[-16, 64, 4, 12, 30, 3],[-22, 58, -3, 16, 27, -3],
      [-46, 22, 8, 22, .08, 12, -8],[-52, 26, 6, 24, .07, 11, -7]],
    [[22, -2, 4, -10, -4],[-22, 66, 4, 10, 31, 3],[-28, 60, -3, 13, 28, -3],
      [-50, 24, 6, 24, .07, 11, -7],[-56, 28, 4, 26, .06, 10, -6]]
  ],
  // The kite: the free arm raised wide off the shoulder line — the one
  // hold that lifts the free wrist clear above it (measured across the
  // cast: every family's hold keeps its free wrist at or below the
  // shoulder line, the turning's reach the highest at 24°; the kite
  // opens past 29° and stays there through the sway). The elbows near
  // straight, the fingers loose; the chest lays square to the course
  // face-down like the swallow's hollow but wing up — no roll and no
  // wound twist — the legs streaming long together behind with the toes
  // pointed. The dive lays deeper into the course and the wide line
  // holds its breadth into the steep fall.
  [
    [[26, -3, 3, -10, -6],[-28, 6, 2, 10, 28, 2],[-34, 7, -2, 12, 26, -2],
      [6, 30, 2, 12, .07, 10, -7],[2, 30, -2, 14, .07, 11, -8]],
    [[34, -2, 3, -8, -4],[-32, 7, 3, 9, 26, 3],[-38, 8, -2, 11, 24, -3],
      [10, 30, 2, 10, .07, 10, -7],[6, 30, -2, 12, .07, 11, -8]]
  ]
]

// Fold the forearms and push the last toe through just before the arm swing.
// A foot slipping clear of a ledge instead has to catch the body's weight.
const press=[
  [18,-3,-8,8,2],[-8,6,4,12,32,3],[34,10,8,59,12,-5],
  [15,19,9,74,.51,6,2],[-32,24,9,52,.4,14,-7]
]
// Coming out of a crawl, finish the stroke with one palm. The other
// shoulder rises first, just ahead of the tucked knee breaking the surface.
const emerge=[
  [27,12,-19,8,8],[-16,14,5,36,32,5],[72,17,12,108,16,-6],
  [83,44,23,37,.18,17,-4],[23,64,16,24,.04,16,-11]
]
const stumble=[
  [23,8,-8,6,7],[-15,9,4,21,25,5],[24,14,6,48,10,-4],
  [26,43,7,34,.12,12,-6],[-21,60,6,25,.18,12,-6]
]
const catchBalance=[
  [19,15,-12,8,13],[6,11,6,32,21,4],[38,16,16,68,8,-5],
  [82,73,14,41,.09,15,3],[-17,98,9,27,.14,11,-14]
]
const runOff=[
  [30,18,-24,10,9],[-14,18,10,57,23,6],[71,18,13,116,6,-7],
  [63,78,11,31,.09,11,-12],[-42,54,12,39,.14,8,-17]
]

export function freeFlight({spine,pelvis,leg,arm,pitch,yaw,roll,prepare}) {
  const pose=press.map(row=>row.slice())
  const [torso,back,knee,reach,sweep]=pose
  const face={}
  return (beat,v,bank,brake,action,t)=>{
    const {variation:z,style,age,origin,rush,foot:h}=beat
    const edge=origin==='edge'
    const released=origin==='release'
    const still=origin==='stand'
    const offWall=origin==='wall'
    const speed=Math.hypot(v.x,v.z)
    const airSpeed=smooth(2,17,speed)
    const fast=edge ? mix(airSpeed,rush,.72) : airSpeed
    const speedUp=.024*rush+.006*beat.chain
    const [extend,hang]=lines[style]
    const y=beat.vy
    // Use velocity, rather than a single clip length, to find the apex.
    // This lets a boosted leap hang while a short hop starts to fold early.
    const rising=smooth(Math.max(2.1,y*.63),-Math.max(1.6,y*.24),v.y)
    const drop=smooth(1,-18,v.y)
    const fall=smooth(-3,-25,v.y)
    const wind=sin(t*2.7+z*5)
    const side=bank+.26*Math.tanh(v.x/4)
    const rebound=Math.min(1,beat.chain*.6)
    const stretch=1-.42*smooth(10,3,y)*(edge||released?0:1)
    const settle=brake*(1-.9*smooth(0,5,v.y))
    // A long drop is met with the knees already giving and the chest over them.
    const gather=settle*smooth(22,42,-v.y)*smooth(.2,.06,action.touchdown??Infinity)
    const open=1-settle
    const pace=age+speedUp
    const duration=.164+.061*z+(style===1?-.026:0)
    const tilt=(z-.5)*2
    const phase=(age+.17*z)*3.7
    for(let r=0;r<5;r++){
      const initial=(edge?stumble:beat.fromWater?emerge:press)[r]
      const A=(edge?catchBalance:extend)[r]
      const B=hang[r]
      const row=pose[r]
      // A high reach has much farther to travel than a pumping elbow.
      // Let it continue past toe-off while keeping the initial leg drive.
      const delay=r===1?.047:r===3?.009+.055*smooth(80,156,A[0]):r===4?.036:0
      const drive=released?1:smooth(.007,duration+delay,pace)
      const travel=edge?smooth(.16,.61+delay,age):
        released?smooth(.02,.34+delay,age):
        rising*smooth(.135,.37+delay,pace)
      const f=drive*(released||edge ? 1 : stretch)
      for(let k=0;k<row.length;k++){
        const line=edge ? mix(A[k],runOff[r][k],rush) : A[k]
        row[k]=mix(initial[k],mix(line,B[k],travel),f)
      }
    }

    // The head finds a landing before the hips rotate down. A long fall
    // stretches the silhouette into a glide instead of holding the apex.
    const anticipation=smooth(4,-4,v.y)
    const balance=fast*fall
    const lean=mix(mix(torso[0]+6*fast-(still?6:0)+4*rebound,
      33+42*fast,fall),18+4*rush,settle)+17*gather
    const banked=(torso[1]+tilt*5+wind*4*drop)*open
    const cant=h*banked-side*21*open
    const turn=torso[2]+6*tilt-7*rebound-4*rush
    const hinge=mix(5+6*fast+3*tilt,45+15*fast,fall)
    const base=roll(cant*.63-3*h*open).multiply(pitch(hinge*open))
    const hip=base.clone().multiply(yaw(h*(torso[3]+4*tilt+4*rush)*open))
    const chest=roll(cant).multiply(pitch(lean)).multiply(yaw(turn*h*open+11*side))
    const head=roll(.38*cant).multiply(pitch(mix(Math.max(lean-51,
      .4*lean-22+19*anticipation),12,settle))).multiply(yaw(15*side+h*torso[4]*open))
    const lift=sin(PI*sat(pace/.39))
    pelvis.set(-h*(.032+.021*tilt)*open,
      mix(.899+.03*lift+.022*wind*drop,.84-.025*smooth(0,1.28,speed),settle)-.21*gather,
      mix(-.064*fast-.096*balance,-.054,settle)-.05*gather)
    spine(hip,chest,head)

    const heel=sin(PI*sat((pace-.128)/.41))
    back[0]=mix(back[0]-9*rush+tilt*5,4+5*wind-8*tilt,fall)
    back[1]+=6*drop
    back[3]=mix(back[3]+7*tilt+(style===2?2:12)*heel,29+9*wind+11*tilt,fall)
    knee[0]=mix(knee[0]+(still?-10:0)+6*tilt+5*heel,46+7*wind+18*tilt,fall)
    knee[1]+=2*tilt+4*balance
    knee[3]=mix(knee[3]+8*tilt,((style===12||style===13)?26:91)-8*wind+16*tilt,fall)
    if(offWall) {
      back[1]+=9*lift
      knee[0]+=13*lift
      knee[3]+=8*lift
    }
    if(edge){
      // A late step still searches for the ground. A runner carries the
      // scissor of the stride into the drop, even as speeds converge.
      const search=(1-rush)*open*(1-fall)
      back[0]-=16*rush*open
      back[3]*=1-.39*search
      knee[0]*=1-.53*search
      knee[3]*=1-.47*search
      const peel=beat.fromWall ? smooth(.58,.14,age)*open : 0
      reach[0]+=46*peel
      sweep[1]-=21*peel
      reach[1]-=19*peel
    }
    leg(h,base,...back)
    leg(-h,base,...knee)
    if(settle>0) prepare(hip,speed,beat.touch,settle)

    // Wrists lag the upper arms; the fingers fan just past the apex.
    const air=drop*(.205+.795*fall)
    const drive=style===1
    const high=style===3
    reach[0]=mix(mix(reach[0]+8*tilt,-27+17*wind+27*tilt,air),-54+15*tilt,settle)
    sweep[0]=mix(mix(sweep[0]-4*tilt-8*rush,-42-13*wind-15*tilt,air),drive?24:-17-16*tilt,settle)
    reach[1]=mix(mix(reach[1]+5*tilt,78+5*wind-8*tilt,air),41+11*tilt,settle)
    sweep[1]=mix(mix(sweep[1]-6*tilt,71-5*wind+6*tilt,air),high?69:44-15*tilt,settle)
    reach[3]=mix(reach[3],21+7*tilt,drop)
    sweep[3]=mix(mix(sweep[3],24-9*tilt,drop),drive?61:33,settle)
    reach[4]*=1-.69*anticipation
    sweep[4]*=1-.61*anticipation
    reach[6]+=8*sin(phase-.7)
    sweep[6]+=9*cos(phase+.16)
    arm(h,...reach)
    arm(-h,...sweep)
    face.aimX=.28*side+.016*torso[4]*h
    face.aimY=(edge?-.16:.23)-.47*anticipation
    face.furrow=-.31*lift-.19*fast-.34*settle+.11*tilt
    face.drag=.29*h*(wind+lift)+.23*side
    face.jolt=.53*drop-.93*lift
    return face
  }
}
