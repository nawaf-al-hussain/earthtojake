import * as T from 'three'
import { V, Y, Z, PI, TAU, sin, cos, abs, max, min, mix, sat, smooth, curlAxis } from './atelier.js'

// A pop routine in the manner of an eighties stage show, drawn on the rig
// with the same pose() and leg.solve() the walk uses. G starts a dance and
// the arrows switch it (game/dances.js); any step, jump or swing ends it.
// Moves: brim-tip pose, glide in place, a spin, a toe stand, a kick and
// point, and a lean from the ankles. Every move is a set of numbers, so the
// moves cross-fade by mixing numbers before any bone is touched.

const Q = () => new T.Quaternion()
const aim = (pitch,yaw,roll) => Q().setFromEuler(new T.Euler(pitch,yaw,roll,'YXZ'))
const BEAT = .52
// Each glide carries the body back one stride: the shoe up on its toes
// stays put on the floor while the flat one slides back past it.
const FRONT = .13, BACK = -.2, GLIDE = (FRONT-BACK)/BEAT

// Same shoe geometry as roll() in movement.js: heel lift and toe bend set
// how high the ankle sits and how far it moves forward of the ball.
function shoe(pitch,bend) {
  const a=pitch, b=a-bend
  if(a<0) return {dz:.096*sin(a)-.050*(1-cos(a)), sole:.096*cos(a)-.050*sin(a)}
  let dz=.129*(1-cos(a))+.065*sin(a)+.044*(1-cos(b))+.031*sin(b)
  if(.045*sin(b)>.018*cos(b)) dz+=Math.hypot(.045,.018)-.045*cos(b)-.018*sin(b)
  const sole=.065*cos(a)+.129*sin(a)+.031*cos(b)+.044*sin(b)+max(0,.045*sin(b)-.018*cos(b))
  return {dz,sole}
}

const leg = (side,o={}) => ({x:side*.12, z:0, lift:0, yaw:side*.16, pitch:0, bend:0, knee:.17, ...o})
// twist turns the forearm and hand about the forearm (palm down to palm in);
// thumb, when given, sets the thumb's curl apart from the fist; shrug lifts
// the shoulder. roll turns the forearm and hand about the forearm's own line,
// as a wrist turns palm down to palm up, without moving the hand: twist
// turns about the bind pose's upright, which also swings the forearm.
// straight locks the hand in line with the forearm, as a fist that hits.
const arm = (o={}) => ({up:-.15, out:.33, cross:.17, elbow:.36, wrist:0, fist:.25, point:0, vee:0, twist:0, thumb:null, shrug:0, roll:0, straight:0, ...o})

function stand() {
  return {
    cx:0, cy:0, cz:-.02, hip:[.03,0,0], chest:[.03,0,0], neck:[.06,0,0], head:[.02,0,0],
    spin:0, lean:0, travel:0, legs:[leg(1),leg(-1)], arms:[arm(),arm()]
  }
}

// Fedora at the brow, chin down, the other arm long and away from the body.
function brim(u) {
  const s=stand(), settle=smooth(0,.4,u)
  s.cx=.03
  s.head=[.38*settle,-.12,.05]
  s.neck=[.15*settle,-.06,0]
  s.chest=[.06,-.1,.03]
  s.legs=[leg(1,{x:.15,yaw:.35}),leg(-1,{x:-.05,z:.05,pitch:.45,bend:.3,yaw:-.1,knee:-.1})]
  s.arms=[
    arm({up:-.25,out:.75,elbow:.42,wrist:.2,fist:.15}),
    // Elbow out at shoulder height, wrist at the right brow, fingers along the brim.
    arm({up:2.01,out:-.27,cross:-1.21,elbow:1.95,wrist:-.12,fist:.15})
  ]
  return s
}

// The glide, in place: one shoe flat and sliding back, the other up on its
// toes and drawn forward. They trade on every beat.
function glide(u) {
  const s=stand()
  const n=Math.floor(u/BEAT), f=(u/BEAT)%1, e=smooth(0,1,f)
  const back=n%2 ? 1 : -1
  s.legs=[1,-1].map(side=>{
    const flat=side===back
    // Linear in time, matching the constant speed the motor gives the body.
    const z=flat ? mix(FRONT,BACK,f) : mix(BACK,FRONT,f)
    const pop=flat ? smooth(.9,1,f) : 1-smooth(.85,1,f)
    return leg(side,{x:side*.09, z, yaw:side*.06, pitch:mix(0,.95,pop), bend:mix(0,.75,pop),
      lift:flat ? 0 : .012*sin(PI*f), knee:side*(flat ? .05 : .3)})
  })
  s.travel=GLIDE
  s.cy=-.035-.012*sin(PI*f)
  s.hip=[.02,.05*back*(1-2*e),.02*sin(PI*f)]
  s.chest=[.12,-.03*back,0]
  s.neck=[.02,0,0]
  s.head=[-.05,.1*sin(u*1.3),.04*sin(PI*f)]
  // Shoulders roll with the glide, forearms bent and close.
  s.arms=[1,-1].map(side=>arm({up:.1+.12*side*back*(1-2*e), out:.42, elbow:1.05, cross:.3, wrist:.2, fist:.35}))
  return s
}

// A turn and a half on the ball of a shoe, arms tucked, and stop dead
// facing the other way, so the next glide carries her back where she came
// from. Once the turn is done the motor takes the half turn (see flip in
// dance()), and the drawing drops it at the same tick.
const SPIN=1
function spin(u) {
  const s=stand(), d=SPIN, turn=smooth(0,d,u)
  s.spin=u<d ? 3*PI*turn : 0
  const tight=smooth(0,.12,u)-smooth(d,d+.2,u)
  s.cy=.02*tight
  s.legs=[leg(1,{x:.04,pitch:.9*tight,bend:.6*tight,yaw:.05}),
    leg(-1,{x:-.06,z:-.05,lift:.06*tight,pitch:.7*tight,bend:.4*tight,knee:-.6*tight})]
  s.arms=[1,-1].map(()=>arm({up:mix(-.15,.5,tight),out:mix(.33,.2,tight),elbow:mix(.36,1.6,tight),cross:mix(.17,.5,tight),fist:.7}))
  s.head=[.05,0,0]
  return s
}

// Up on both toes, knees together, frozen.
function toes(u) {
  const s=stand(), rise=smooth(.05,.3,u)-smooth(1.55,1.8,u)
  s.legs=[1,-1].map(side=>leg(side,{x:side*.07, yaw:side*.05, pitch:1.25*rise, bend:1.15*rise, knee:-side*.25*rise}))
  s.cy=.01*rise
  s.chest=[.02,0,0]
  s.head=[-.08*rise,.25*rise,-.08*rise]
  s.arms=[1,-1].map(()=>arm({up:-.1,out:mix(.33,.62,rise),elbow:.5,fist:.4}))
  return s
}

// A sharp kick forward and out, then the right hand points to the sky.
function kick(u) {
  const s=stand()
  const k=smooth(.05,.18,u)-smooth(.32,.5,u)
  const p=smooth(.45,.65,u)
  s.cx=.04
  s.legs=[leg(1,{x:.12,yaw:.2,pitch:.15*k,bend:.1*k}),
    leg(-1,{x:-.17,z:mix(0,.42,k),lift:.38*k,pitch:-.3*k,yaw:-.25,knee:-.2})]
  s.hip=[mix(.03,-.12,k),-.1*k,.05*k]
  s.chest=[mix(.03,-.05,k)-.06*p,-.08*p,.06*p]
  s.head=[-.25*p,-.2*p,.05*p]
  s.arms=[
    arm({up:mix(-.15,.3,k),out:mix(.33,.9,max(k,p)),elbow:mix(.36,1.9,p),cross:mix(.17,.7,p),fist:.5}),
    arm({up:mix(mix(-.15,.6,k),2.7,p),out:mix(.33,.55,p),elbow:mix(.36,.44,p),cross:mix(.17,-.1,p),fist:.9,point:p})
  ]
  return s
}

// The famous lean: straight from the ankles, heels pinned.
function lean(u) {
  const s=stand(), l=smooth(.1,.7,u)-smooth(1.55,2.05,u)
  s.lean=.62*l
  s.legs=[1,-1].map(side=>leg(side,{x:side*.1,yaw:side*.04,knee:side*.02}))
  s.chest=[-.05*l,0,0]
  s.head=[-.12*l,0,0]
  s.arms=[1,-1].map(()=>arm({up:-.25,out:.3,elbow:.4,fist:.3}))
  return s
}

// Hands clasped behind the head, elbows high, the hips rocking from side to
// side on every beat. The leg the weight leaves pops its knee in; the chest
// and head lean against the hips. depth deepens the dip, roll adds a slow
// head roll over two bars.
const SWAY = .5
function rock(u,depth=0,roll=0) {
  const s=stand(), b=u/SWAY
  const shift=sin(PI*b), bounce=abs(cos(PI*b))
  const dip=.02+depth*.03
  s.cx=.075*shift
  s.cy=-.045-dip*(1-bounce)-depth*.02
  s.legs=[1,-1].map(side=>{
    const free=sat(-side*shift)
    // Feet close, a hand's width inside the hips: the knees can then meet.
    return leg(side,{x:side*.075, yaw:side*.1, pitch:.55*free, bend:.4*free, knee:-side*.4*free+.08})
  })
  s.hip=[.06+.03*depth,.12*shift,-.24*shift]
  s.chest=[.03,-.08*shift,.16*shift]
  s.neck=[.04,0,.06*shift]
  s.head=[.03+.05*roll*sin(PI*b/4),.1*shift+.1*roll*cos(PI*b/4),.14*shift]
  // Elbows wide and level with the head, hands clasped behind it.
  s.arms=[1,-1].map(()=>arm({up:.91,out:3.39,cross:1.76,elbow:-1.18,wrist:-.31,fist:.1}))
  return s
}
const sway=u=>rock(u)
const dipSway=u=>rock(u,1,1)

// A finger gun, held like a target pistol: the body turned side-on and
// upright, legs straight, the arm one straight line from the shoulder at
// its height, the head turned square to the target, the free hand at the
// hip. Index out, thumb up; three shots kick the hand up a little.
const SHOTS=[.75,1.15,1.55]
function fingerGun(u) {
  const s=stand()
  const raise=smooth(.1,.45,u)-smooth(2.05,2.45,u)
  const kick=SHOTS.reduce((a,t)=>max(a,u>=t ? Math.exp(-(u-t)*14) : 0),0)*raise
  const turn=1.15*raise
  // Feet a shoulder apart, both turned with the body.
  s.legs=[leg(1,{x:mix(.12,.13,raise),z:mix(0,-.05,raise),yaw:.16+turn*.75}),
    leg(-1,{x:mix(-.12,-.11,raise),z:mix(0,.05,raise),yaw:-.16+turn*.6})]
  // Weight sunk into the back hip, the shoulders counter-tilted, and each
  // shot knocking the whole frame back a touch.
  s.cx=-.045*raise
  s.cy=-.018*raise-.012*kick
  s.hip=[.03,turn*.85,.11*raise]
  s.chest=[.03-.09*kick,turn,-.08*raise]
  // The head comes back round to face down the arm, level.
  s.neck=[.04,turn*.55,0]
  s.head=[.02-.09*kick,.12*raise,-.13*raise]
  // Shoulder, elbow and wrist on one level line toward the target, the hand on its edge.
  const aim={up:1.68,out:1.31,cross:.11,elbow:-.05,wrist:.47,twist:.63}
  s.arms=[
    arm({up:mix(-.15,-.3,raise),out:mix(.33,.22,raise),elbow:mix(.36,.55,raise),cross:.1,fist:.45}),
    arm({up:mix(-.15,aim.up,raise)+.15*kick,out:mix(.33,aim.out,raise),cross:mix(.17,aim.cross,raise),
      elbow:mix(.36,aim.elbow,raise)+.08*kick,wrist:mix(0,aim.wrist,raise)+.25*kick,fist:mix(.25,1,raise),point:raise,
      twist:aim.twist*raise,thumb:mix(.075,-.2,raise)})
  ]
  return s
}

// Arm poses found by fitting the joints to targets; the same numbers on
// both arms give mirror images (side flips them), so a turned body needs
// its own numbers for the left guard.
const POSES = {
  // Palm to the front, fingers up, the forearm upright beside the head and the
  // elbow a little below the shoulder.
  waveUp:{up:4.22,out:1.8,cross:.69,elbow:-1.37,wrist:.9,twist:-2.69,fist:.05},
  // One unit of wave: the hand swings sideways about a still elbow.
  waveSwing:{up:-.34,out:-.16,cross:.18,elbow:.29,wrist:-.11,twist:-.05},
  // Shoulders shrugged up as arms do overhead, elbows out above the ears,
  // wrists high for the two lobes, the fingers bent down to meet over the
  // crown for the dip between them.
  heart:{up:2.5,out:.01,cross:-1.32,elbow:2.02,wrist:2,twist:1.82,fist:.35,point:.65,thumb:.65,shrug:.45},
  // Fists straight on the forearm, knuckles up in the guard and palm down at
  // the end of a punch; the rolls on one arm stay close so the blend between
  // guard and punch turns the fist the short way.
  guard:{up:.6,out:1.07,cross:1.5,elbow:1.7,wrist:.02,twist:-1.87,fist:1,straight:1,roll:1.26},
  guardL:{up:1.02,out:.11,cross:.07,elbow:2.82,wrist:-.09,twist:1.83,fist:1,straight:1,roll:2.71},
  punchR:{up:2.92,out:1.47,cross:1.52,elbow:-.87,wrist:.39,twist:.23,fist:1,straight:1,roll:1.81},
  punchL:{up:2.86,out:1.37,cross:1.2,elbow:.51,wrist:.45,twist:1.05,fist:1,straight:1,roll:3.29}
}

// A wave hello: the right arm up beside the head, the forearm swinging
// side to side from the elbow, the weight shifting onto the right leg.
function wave(u) {
  const s=stand(), up=smooth(.05,.35,u)-smooth(2.2,2.5,u)
  const swing=sin(TAU*u/.55)*smooth(.25,.45,u)*up
  const bob=sin(TAU*u/.55)*up
  s.cx=-.055*up+.014*swing
  s.cy=-.014*up*(1-bob*bob)
  s.legs=[leg(1,{x:.14,yaw:.2,pitch:.25*up,bend:.2*up,knee:-.1}),leg(-1,{x:-.11})]
  s.hip=[.03,-.14*up,.13*up+.025*swing]
  s.chest=[.02-.05*up,.12*up,-.1*up-.02*swing]
  s.head=[.02-.07*up,.12*up,.2*up+.05*swing]
  const A=POSES.waveUp, W=POSES.waveSwing
  s.arms=[arm({out:.33+.3*up,elbow:.36+.25*up}),
    arm({up:mix(-.15,A.up,up)+W.up*swing,out:mix(.33,A.out,up)+W.out*swing,cross:mix(.17,A.cross,up)+W.cross*swing,
      elbow:mix(.36,A.elbow,up)+W.elbow*swing,wrist:A.wrist*up+W.wrist*swing,twist:A.twist*up+W.twist*swing,fist:mix(.25,A.fist,up)})]
  return s
}

// Both arms up and round over the head, fingertips meeting in a heart; the
// body rocks gently from side to side under it, head tilting with a smile.
function heart(u) {
  const s=stand(), up=smooth(.05,.45,u)-smooth(2.85,3.2,u)
  const rock=sin(PI*u/.8)*up
  s.cx=.03*rock
  s.legs=[1,-1].map(side=>leg(side,{x:side*.1,yaw:side*.12,pitch:.25*sat(-side*rock),bend:.2*sat(-side*rock)}))
  s.hip=[.03,0,-.06*rock]
  s.chest=[.02-.04*up,0,.05*rock]
  s.head=[.02-.06*up,.05*rock,.14*rock]
  const A=POSES.heart
  s.arms=[1,-1].map(()=>arm({...A,up:mix(-.15,A.up,up),out:mix(.33,A.out,up),cross:mix(.17,A.cross,up),
    elbow:mix(.36,A.elbow,up),wrist:A.wrist*up,twist:A.twist*up,fist:mix(.25,A.fist,up),
    point:A.point*up,thumb:mix(.075,A.thumb,up),shrug:A.shrug*up}))
  return s
}

// An arm eased from rest into a fitted pose.
const into=(A,w,o={})=>arm({up:mix(-.15,A.up,w),out:mix(.33,A.out,w),cross:mix(.17,A.cross,w),
  elbow:mix(.36,A.elbow,w),wrist:A.wrist*w,twist:A.twist*w,...o})

// A big stretch: both arms up over the head, up onto the toes, arched back,
// then leaning long to one side and the other before it all drops loose.
const REACH=[{up:.01,out:3.22,cross:1.8,elbow:.45,wrist:-1.53,twist:.22},
  {up:3.21,out:-.03,cross:.61,elbow:-.51,wrist:.68,twist:-.69}]
function stretch(u) {
  const s=stand(), up=smooth(.05,.7,u)-smooth(3,3.55,u)
  const side=(smooth(1.1,1.6,u)-smooth(1.8,2.3,u))-(smooth(2,2.5,u)-smooth(2.7,3.1,u))
  const toes=smooth(.4,.8,u)-smooth(1,1.4,u)
  s.cx=-.05*side
  s.cy=.012*toes-.02*abs(side)
  s.legs=[1,-1].map(k=>leg(k,{x:k*.13,pitch:.5*toes,bend:.4*toes}))
  s.hip=[.03-.08*up,0,-.1*side]
  s.chest=[.03-.24*up+.14*abs(side),0,.3*side]
  s.neck=[.06-.1*up,0,.08*side]
  s.head=[.02-.2*up,0,.12*side]
  s.arms=REACH.map(A=>into(A,up,{fist:mix(.25,.08,up)}))
  return s
}

// Checking the shooter: the left forearm comes up level, the right hand taps
// the wrist twice, then the left arm snaps out long to try a line, and drops.
const WRIST={up:-.41,out:.83,cross:1.33,elbow:1.88,twist:-.8,wrist:0}
const TAP={up:.18,out:.41,cross:.95,elbow:1.77,twist:-.32,wrist:-.05}
const AIM={up:1.45,out:.3,cross:.2,elbow:.08,twist:0,wrist:-.35}
function webcheck(u) {
  const s=stand(), raise=smooth(.05,.5,u)-smooth(1.7,1.95,u)
  const shot=smooth(1.72,1.92,u)-smooth(2.55,3,u)
  const tap=max(0,sin(TAU*(u-.75)/.34))*(u>.75 && u<1.43 ? 1 : 0)
  const hands=sat(raise), out=sat(shot)
  s.cx=-.025*hands+.02*out
  s.legs=[leg(1,{x:.14+.03*out,z:.1*out,yaw:.2}),leg(-1,{x:-.13,z:-.06*out})]
  s.hip=[.03,-.1*out,.05*hands]
  s.chest=[.05+.05*hands-.04*out,.08*hands-.22*out,0]
  s.neck=[.06+.16*hands-.04*out,.12*hands,0]
  s.head=[.02+.3*hands-.05*out,.2*hands+.1*out,.06*hands]
  const left=into(blend(WRIST,AIM,out/max(.001,hands+out)),sat(hands+out),{fist:mix(.25,.1,out)})
  const right=into(TAP,hands,{fist:mix(.25,.55,hands),point:hands})
  right.elbow-=.16*tap
  s.arms=[left,right]
  return s
}

// Shaking it out: two big arm circles, two bounces at the knees, and the head
// rolled once round with the arms hanging loose.
function limber(u) {
  const s=stand(), env=sat(smooth(0,.3,u)-smooth(2.95,3.4,u))
  const turning=smooth(.15,.45,u)*(1-smooth(1.35,1.6,u)), round=TAU*sat((u-.2)/1.3)*2
  const spring=smooth(1.5,1.65,u)*(1-smooth(2.25,2.4,u)), beat=sin(PI*(u-1.55)/.38)
  const hop=abs(beat)*spring
  const roll=smooth(2.35,3.1,u), turn=sin(PI*roll), neck=TAU*roll
  s.cy=-.11*hop
  s.chest=[-.1*turning*sin(round),0,0]
  s.neck=[.2*turn*cos(neck),0,.24*turn*sin(neck)]
  s.head=[.02+.26*turn*cos(neck),0,.3*turn*sin(neck)]
  s.arms=s.arms.map(()=>arm({up:-.15+turning*(1.35-1.25*cos(round))+.25*hop,
    out:.33+turning*.75*(1-cos(round))*.5+.3*hop+.1*env,
    elbow:.36+.25*env-.3*turning,wrist:.45*sin(TAU*u/.2)*spring,fist:.1}))
  return s
}

// A peace sign to whoever is looking: hip popped, head tipped, one heel up.
const PEACE={up:.31,out:.88,cross:.4,elbow:1.98,wrist:.59,twist:-1.71}
function peace(u) {
  const s=stand(), up=smooth(.08,.4,u)-smooth(2.1,2.5,u)
  const pop=up*(1+.25*Math.exp(-max(0,u-.4)*6)*sin((u-.4)*22))
  s.cx=.06*pop
  s.cy=-.022*up
  s.legs=[leg(1,{x:.11}),leg(-1,{x:-.12,z:-.04*up,pitch:.6*up,bend:.45*up,knee:.45*up})]
  s.hip=[.03,-.12*up,-.15*pop]
  s.chest=[0,.1*up,.13*up]
  s.head=[.02-.05*up,.08*up,-.22*pop]
  s.arms=[arm({up:mix(-.15,-.35,up),out:mix(.33,.7,up),elbow:mix(.36,1.1,up),cross:.2,fist:.5}),
    into(PEACE,up,{fist:mix(.25,1,up),point:up,vee:up,thumb:mix(.075,.8,up)})]
  return s
}

// Taking a bow: a foot slides back, one hand folds to the chest, the other
// arm sweeps out wide, and she dips from the hips with her eyes still up.
const HEARTSIDE={up:3.67,out:3.63,cross:-1.47,elbow:-1.55,wrist:.31,twist:.09}
const SWEEP={up:1.81,out:3.26,cross:1.36,elbow:1.23,wrist:-.13,twist:-.09}
function bow(u) {
  const s=stand(), arms=smooth(.05,.55,u)-smooth(2.35,2.9,u)
  const dip=smooth(.45,1.15,u)-smooth(1.9,2.6,u)
  s.cy=-.085*dip
  s.cz=-.07*dip
  s.legs=[leg(1,{x:.1,knee:.3*dip}),leg(-1,{x:-.1,z:-.2*arms,pitch:.55*arms,bend:.35*arms,yaw:-.35})]
  s.hip=[.03+.42*dip,.1*arms,0]
  s.chest=[.03+.78*dip,.16*arms,-.05*dip]
  s.neck=[.06+.3*dip,0,0]
  s.head=[.02+.12*dip,.1*arms,.08*arms]
  s.arms=[into(SWEEP,arms,{fist:mix(.25,.06,arms)}),into(HEARTSIDE,arms,{fist:mix(.25,.12,arms)})]
  return s
}

// Boxing: a bouncing guard, left foot forward, fists at the chin. A jab
// with the left, again, then a straight right that turns the hips through;
// a breath of guard, then jab and right again.
const JABS=[.6,1.05,2.25], CROSSES=[1.45,2.6]
const hit=(u,t)=>smooth(t,t+.08,u)-smooth(t+.14,t+.32,u)
function box(u) {
  const s=stand()
  const jab=JABS.reduce((a,t)=>max(a,hit(u,t)),0)
  const cross=CROSSES.reduce((a,t)=>max(a,hit(u,t)),0)
  const bounce=abs(sin(PI*u/.32))
  const turn=-.38-.12*jab+.6*cross
  s.cy=-.06+.022*bounce
  s.cz=-.02+.04*jab+.05*cross
  s.legs=[leg(1,{x:.13,z:.13,yaw:.25,pitch:.1+.15*cross,bend:.1,knee:.25}),
    leg(-1,{x:-.13,z:-.12,yaw:-.45+.35*cross,pitch:.25+.4*cross,bend:.2+.3*cross,knee:.3})]
  s.hip=[.06,turn*.7,0]
  s.chest=[.12+.04*cross,turn,0]
  s.neck=[.1,turn*.5,0]
  s.head=[.12,-turn*.3,0]
  s.arms=[blend(arm(POSES.guardL),arm(POSES.punchL),jab),blend(arm(POSES.guard),arm(POSES.punchR),cross)]
  return s
}

// The dances, in the order the arrows go through them, each a loop of moves with their lengths.
// Every glide is followed by a turn, so the next glide comes back the way
// the last one went. Each dance loops until the player moves.
export const DANCES=[
  {id:'moonwalk', label:'Moonwalk', steps:[[brim,1.6],[glide,BEAT*8],[spin,1.3],[toes,1.9],[kick,1.5],[lean,2.2],[glide,BEAT*8],[spin,1.3]]},
  {id:'sway', label:'Hip sway', steps:[[sway,SWAY*16],[dipSway,SWAY*16]]},
  {id:'gun', label:'Finger gun', steps:[[fingerGun,2.8]]},
  {id:'wave', label:'Wave', steps:[[wave,2.7]]},
  {id:'heart', label:'Heart', steps:[[heart,3.4]]},
  {id:'box', label:'Boxing', steps:[[box,3.2]]},
  {id:'stretch', label:'Big stretch', steps:[[stretch,3.6]]},
  {id:'peace', label:'Peace sign', steps:[[peace,2.6]]},
  {id:'bow', label:'Take a bow', steps:[[bow,3]]},
  {id:'webcheck', label:'Web check', steps:[[webcheck,3.1]]},
  {id:'limber', label:'Shake it out', steps:[[limber,3.4]]}
].map(d=>({...d, length:d.steps.reduce((a,[,t])=>a+t,0)}))
const FADE=.22

function blend(a,b,w) {
  if(w<=0) return a
  if(w>=1) return b
  if(typeof a==='number') return mix(a,b,w)
  if(a==null || b==null) return w<.5 ? a : b
  if(Array.isArray(a)) return a.map((x,i)=>blend(x,b[i],w))
  const o={}
  for(const k in a) o[k]=blend(a[k],b[k],w)
  return o
}

// The pose at time t, and which move it is in: key counts every move
// played since the dance began, so each spin can be told apart.
function sample({steps:routine,length},t) {
  const cycle=Math.floor(t/length)
  let time=t-cycle*length
  for(let i=0;i<routine.length;i++) {
    const [move,d]=routine[i]
    if(time<d || i===routine.length-1) {
      let spec=move(time)
      if(time>d-FADE) {
        const [nextMove]=routine[(i+1)%routine.length]
        spec=blend(spec,nextMove(0),smooth(d-FADE,d,time))
      }
      return {spec,move,u:time,key:cycle*routine.length+i}
    }
    time-=d
  }
}

export function dance(rig) {
  const {joints,legs,pose}=rig
  const bones=Object.values(joints)
  const saved=bones.map(j=>j.b.quaternion.clone())
  const savedHip=V()
  let weight=0, clock=0, on=false, travel=0, pending=0, flipped=-1, taken=false
  let current=DANCES[0], from=null, last=null

  function apply(s) {
    const yaw=q => aim(0,s.spin,0).multiply(q)
    // Pivot the lean about the line between the heels.
    const pivot=V(0,0,-.05)
    const tilt=Q().setFromAxisAngle(V(1,0,0),s.lean)
    const place=p => p.sub(pivot).applyQuaternion(tilt).add(pivot).applyAxisAngle(Y,s.spin)
    const R=q => yaw(tilt.clone().multiply(q))

    // The pelvis rides the pack's own standing height — the same measured
    // pelvisY the gait consumes (movement() sets rig.pelvis from the
    // load-time measure, spider/index.js) — with the default rig's .923
    // where a table carries none. The move deltas (cy, the dips) stay
    // absolute: they were tuned in metres against the default rig.
    const center=place(V(s.cx,(rig.pelvis??.923)+s.cy,s.cz))
    const hip=R(aim(...s.hip))
    joints.hip.b.position.copy(center)
    pose('hip',hip)
    for(const [i,l] of legs.entries()) {
      const L=s.legs[i], {dz,sole}=shoe(L.pitch,L.bend)
      const heel=V(L.x+sin(L.yaw)*dz, sole+L.lift, L.z+cos(L.yaw)*dz)
      // Heels stay on the floor through the lean: only the body above tilts.
      const end=heel.applyAxisAngle(Y,s.spin)
      const start=l.socket.clone().applyQuaternion(hip).add(center)
      // The knee's direction is given in the body's frame: turn it with the spin,
      // or halfway round the knees would point sideways, then backwards.
      l.solve(start,end,s.spin+L.yaw,L.pitch,L.bend,L.knee+s.spin)
    }
    const chest=R(aim(...s.chest))
    const mid=w=>R(aim(...s.hip.map((h,i)=>mix(h,s.chest[i],w))))
    pose('spine_01',mid(.4))
    pose('spine_02',mid(.75))
    pose('spine_03',chest)
    pose('neck',R(aim(...s.neck)))
    pose('head',R(aim(...s.head)))
    for(const [i,l] of legs.entries()) {
      const side=l.side, key=side>0 ? '_l' : '_r', A=s.arms[i]
      const point=(fwd,spread,cross)=>chest.clone().multiply(aim(-fwd,-side*cross,side*(spread-PI*.25)))
      pose('shoulder'+key,chest.clone().multiply(aim(0,-side*.048,side*(A.shrug-.038))))
      pose('upperarm'+key,point(A.up,A.out,A.cross))
      const turn=(q,a)=>a ? q.multiply(Q().setFromAxisAngle(Y,side*a)) : q
      const fore=turn(point(A.up+A.elbow-.436,A.out-.14,A.cross),A.twist*.6)
      const hand=turn(point(A.up+A.elbow+A.wrist-.436,A.out-.2,A.cross+.095),A.twist)
      if(A.straight) hand.slerp(fore,A.straight)
      if(A.roll) {
        const line=joints['hand'+key].p.clone().sub(joints['lowerarm'+key].p).normalize().applyQuaternion(fore)
        const roll=Q().setFromAxisAngle(line,side*A.roll)
        fore.premultiply(roll)
        hand.premultiply(roll)
      }
      pose('lowerarm'+key,fore)
      pose('hand'+key,hand)
      for(const digit of ['index','middle','ring','pinky','thumb']) {
        const amount=digit==='index' ? mix(A.fist,.04,A.point) : digit==='middle' ? mix(A.fist,.04,A.vee) : digit==='thumb' ? A.thumb ?? A.fist*.3 : A.fist
        for(let k=1;k<=3;k++) {
          const {b,local}=joints[digit+'_0'+k+key]
          b.quaternion.copy(local).multiply(Q().setFromAxisAngle(curlAxis(joints,key),amount*[0,.52,1.15,.639][k]))
        }
      }
    }
  }

  // After the walk has posed the figure: keep that pose, draw the dance,
  // then mix the two by the fade weight, joint by joint.
  function update(dt,grounded,speed,reset) {
    if(reset || !grounded || speed>GLIDE+1.5) on=false
    weight=reset ? 0 : sat(weight+(on ? dt : -dt)/.35)
    if(!on) pending=0
    update.turned=taken
    taken=false
    if(weight<=0) {clock=travel=0; flipped=-1; return false}
    clock+=dt
    bones.forEach((j,i)=>saved[i].copy(j.b.quaternion))
    savedHip.copy(joints.hip.b.position)
    let {spec}=sample(current,clock)
    // A new dance picked mid-dance starts from the pose she was in.
    if(from && clock<.3) spec=blend(from,spec,smooth(0,.3,clock))
    else from=null
    last=spec
    // One tick before a spin finishes, ask the motor for the half turn so
    // the root and the drawing change together on the next tick.
    const next=sample(current,clock+max(dt,1/60))
    if(on && next.move===spin && next.u>=SPIN && flipped!==next.key) {
      flipped=next.key
      pending=PI
    }
    apply(spec)
    const w=smooth(0,1,weight)
    travel=on ? spec.travel*w : 0
    if(w<1) {
      bones.forEach((j,i)=>j.b.quaternion.copy(saved[i].slerp(j.b.quaternion,w)))
      joints.hip.b.position.lerpVectors(savedHip,joints.hip.b.position,w)
    }
    return true
  }
  update.toggle=()=>{on=!on; return on}
  // Start a dance by id from the top, or stop with none.
  update.play=id=>{
    const dance=DANCES.find(d=>d.id===id)
    if(!dance) {on=false; return}
    from=on && weight>0 ? last : null
    current=dance
    clock=0
    flipped=-1
    pending=0
    on=true
  }
  Object.defineProperty(update,'current',{get:()=>on ? current.id : null})
  // The half turn owed to the motor's heading, taken once.
  update.flip=()=>{const a=pending; pending=0; taken=a!==0; return a}
  update.turned=false
  Object.defineProperty(update,'active',{get:()=>on})
  // Backward speed, m/s, for the motor to carry the body during the glide.
  Object.defineProperty(update,'travel',{get:()=>travel})
  return update
}
