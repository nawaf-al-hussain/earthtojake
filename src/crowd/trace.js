// What is known of one other player: the last few states heard, each at the
// local time it stands for, and from them where the player was and what
// they were doing at any moment between.
//
// Updates come RATE times a second, but what a player does changes at an
// instant: a line is caught, the ground is met. Each state says how long
// the player has been at what they are doing, so the instant is known to a
// sixtieth of a second however far apart the updates are. Between two
// states the earlier one holds until that instant and the later one from it
// on; and where the instant is one at which the velocity jumps (a landing,
// a jump), the path is drawn to it and away from it rather than smoothly
// through it.
//
// A player who has paused (wire.js) is held where and as they stopped:
// nothing carries on past that update, not even the time at what they
// were doing.
//
// Past the newest state, when the next is late, a player in the air falls
// as the game's gravity has them fall, until the ground they were to meet;
// one swinging keeps round the rope's sphere, at the speed heard along the
// rope, in the plane the rope and the speed make, so the arc is kept
// however late the next state is; one standing on something, or in the air
// on a line not yet swung from, goes on only a moment, then holds, rather
// than walk on over an edge that is not known.
import {GROUND,LAND,SWIM,WALL,VAULT,SWING,AIR,JUMP,LONG} from './wire.js'
import {G} from '../game/motor.js'

// Samples kept, and the fields of one.
export const K=10, F=26
const T=0,X=1,VX=4,YAW=7,MODE=8,HAND=9,DYE=10,AX=11,AGE=14,FALL=15,IMPACT=16,ROOM=17,MOVE=18,MOVEAGE=19,
  TENSION=20,QUALITY=21,FLAGS=22,WALLS=23,LINE=24

const clamp=(v,a,b)=>v<a?a:v>b?b:v
// Standing on something or holding to it, where the velocity is its own;
// anywhere else it is the air's or the line's, and carries through.
const planted=mode=>mode===GROUND||mode===LAND||mode===SWIM||mode===WALL||mode===VAULT
// Whether the later of two ages, h seconds apart, is of something begun
// since the earlier.
const restarted=(a,b,h)=>b<h+.05&&b+.08<a+h
// Seconds carried on past the newest state: in the air, and otherwise.
export const FLY=1.2, STEP=.3

export function trace(){
  return {ring:new Float64Array(K*F),n:0,head:K-1,lines:0}
}
export function clear(tr){tr.n=0;tr.head=K-1;tr.lines=0}

// The sample in ring position i (0 oldest .. n-1 newest).
const at=(tr,i)=>((tr.head-tr.n+1+i+K)%K)*F

// A state heard (wire.js), standing for local time t in ms.
export function push(tr,t,s){
  const R=tr.ring,had=tr.n>0,p=tr.head*F
  tr.head=(tr.head+1)%K
  tr.n=Math.min(K,tr.n+1)
  const o=tr.head*F
  R[o+T]=t
  R[o+X]=s.x;R[o+X+1]=s.y;R[o+X+2]=s.z;R[o+VX]=s.vx;R[o+VX+1]=s.vy;R[o+VX+2]=s.vz
  R[o+YAW]=s.yaw;R[o+MODE]=s.mode;R[o+HAND]=s.hand;R[o+DYE]=s.dye
  R[o+AGE]=s.age;R[o+FALL]=s.touchdown;R[o+IMPACT]=s.impact;R[o+ROOM]=s.clearance
  R[o+MOVE]=s.move;R[o+MOVEAGE]=s.moveAge;R[o+TENSION]=s.tension;R[o+QUALITY]=s.quality
  R[o+FLAGS]=(s.dive?1:0)|(s.windup?2:0)|(s.wet?4:0)|(s.paused?8:0)
  R[o+WALLS]=s.wall
  // A pause does not say what move it came in: the one going on before,
  // if they were still at the same thing.
  if(s.paused&&had&&R[p+MODE]===s.mode){
    R[o+MOVE]=R[p+MOVE];R[o+MOVEAGE]=R[p+MOVE]?R[p+MOVEAGE]+(t-R[p+T])/1000:0;R[o+WALLS]=R[p+WALLS]
  }
  // A line is one line for as long as the same hand holds it and nothing
  // says it was cast again; its anchor is where it was first heard to be.
  let line=0,ax=0,ay=0,az=0
  if(s.hand){
    ax=s.x+s.ax;ay=s.y+s.ay;az=s.z+s.az
    const h=had?(t-R[p+T])/1000:0
    const same=had&&R[p+LINE]>0&&R[p+HAND]===s.hand&&h<1.6&&
      (ax-R[p+AX])**2+(ay-R[p+AX+1])**2+(az-R[p+AX+2])**2<64&&
      !(s.mode===SWING&&R[p+MODE]===SWING&&restarted(R[p+AGE],s.age,h))
    if(same){line=R[p+LINE];ax=R[p+AX];ay=R[p+AX+1];az=R[p+AX+2]}
    else line=++tr.lines
  }
  R[o+LINE]=line;R[o+AX]=ax;R[o+AX+1]=ay;R[o+AX+2]=az
}

// What the state at sample c says of the moment `past` seconds after it
// (before it, if negative).
function state(R,c,past,o){
  o.mode=R[c+MODE]
  o.age=Math.max(0,R[c+AGE]+past)
  o.touchdown=Math.max(0,R[c+FALL]-past)
  o.impact=R[c+IMPACT]
  o.quality=R[c+QUALITY]
}
function held(R,c,o){
  o.hand=R[c+HAND];o.serial=R[c+LINE];o.dye=R[c+DYE]
  o.ax=R[c+AX];o.ay=R[c+AX+1];o.az=R[c+AX+2]
  const flags=R[c+FLAGS]
  o.dive=!!(flags&1);o.windup=!!(flags&2);o.wet=!!(flags&4)
}
function moving(R,c,past,o){
  o.move=R[c+MOVE];o.moveAge=Math.max(0,R[c+MOVEAGE]+past);o.wall=R[c+WALLS]
}

// A swinging player carried past their newest state: the radius heard
// (body to anchor) turns at the speed heard along the rope, in the plane
// the rope and the speed make — a rotation on the rope's sphere, which the
// straight carry leaves. Where the rope says nothing — no radius, or a
// speed that only slides along the rope — the straight carry serves, and
// that is said with false.
function swung(R,c,dt,o){
  const dx=R[c+X]-R[c+AX],dy=R[c+X+1]-R[c+AX+1],dz=R[c+X+2]-R[c+AX+2]
  const rho2=dx*dx+dy*dy+dz*dz
  let nx=dy*R[c+VX+2]-dz*R[c+VX+1],ny=dz*R[c+VX]-dx*R[c+VX+2],nz=dx*R[c+VX+1]-dy*R[c+VX]
  const n2=nx*nx+ny*ny+nz*nz
  if(rho2<1e-6||n2<1e-6)return false
  // A radian a second for every metre a second along a metre of rope.
  const spin=Math.sqrt(n2),th=spin/rho2*dt,ct=Math.cos(th),st=Math.sin(th),im=1/spin
  nx*=im;ny*=im;nz*=im
  // Rodrigues' turn: the radius and the speed both stand at right angles
  // to the axis, so nothing of the axis sticks to either.
  const rx=dx*ct+(ny*dz-nz*dy)*st,ry=dy*ct+(nz*dx-nx*dz)*st,rz=dz*ct+(nx*dy-ny*dx)*st
  const vx=R[c+VX],vy=R[c+VX+1],vz=R[c+VX+2]
  o.x=R[c+AX]+rx;o.y=R[c+AX+1]+ry;o.z=R[c+AX+2]+rz
  o.vx=vx*ct+(ny*vz-nz*vy)*st;o.vy=vy*ct+(nz*vx-nx*vz)*st;o.vz=vz*ct+(nx*vy-ny*vx)*st
  return true
}

// The player at local time r, into o: x,y,z, vx,vy,vz, yaw; mode and age;
// hand, serial (the line's number, 0 for none), ax,ay,az (its anchor) and
// dye; touchdown, impact, clearance, tension, quality; move, moveAge and
// wall; dive, windup and wet; and paused, while held where they paused.
// Returns false with nothing heard.
export function read(tr,r,o){
  const R=tr.ring,n=tr.n
  if(!n)return false
  let i=0
  while(i<n-1&&R[at(tr,i+1)+T]<=r)i++
  const a=at(tr,i)
  if(i===n-1||R[a+T]>r){
    // Before the first or past the newest: carry on a little way, then
    // hold (above); paused, hold at once.
    const paused=!!(R[a+FLAGS]&8),mode=R[a+MODE]
    const air=(mode===AIR||mode===JUMP)&&!R[a+LINE],swing=mode===SWING&&R[a+LINE]>0
    const dt=paused?0:clamp((r-R[a+T])/1000,-.2,air?Math.min(FLY,Math.max(0,R[a+FALL])):swing?FLY:STEP)
    // Falling only forwards, and only while it lasts.
    const fall=air&&dt>0?dt:0
    if(!(swing&&swung(R,a,dt,o))){
      o.x=R[a+X]+R[a+VX]*dt;o.y=R[a+X+1]+R[a+VX+1]*dt-G/2*fall*fall;o.z=R[a+X+2]+R[a+VX+2]*dt
      o.vx=R[a+VX];o.vy=R[a+VX+1]-G*fall;o.vz=R[a+VX+2]
    }
    o.yaw=R[a+YAW]
    state(R,a,dt,o);held(R,a,o);moving(R,a,dt,o)
    o.clearance=R[a+ROOM];o.tension=R[a+TENSION]
    o.paused=paused
    return true
  }
  o.paused=false
  const b=at(tr,i+1)
  const ta=R[a+T],tb=R[b+T],h=(tb-ta)/1000,u=(r-ta)/(tb-ta)
  const leap=(R[b+X]-R[a+X])**2+(R[b+X+1]-R[a+X+1])**2+(R[b+X+2]-R[a+X+2])**2
  if(h>1.6||leap>150*150){
    // Too far apart to be one movement: there, then here.
    const c=u<.5?a:b
    o.x=R[c+X];o.y=R[c+X+1];o.z=R[c+X+2];o.vx=R[c+VX];o.vy=R[c+VX+1];o.vz=R[c+VX+2]
    o.yaw=R[c+YAW]
    state(R,c,0,o);held(R,c,o);moving(R,c,0,o)
    o.clearance=R[c+ROOM];o.tension=R[c+TENSION]
    return true
  }
  // Whether what the player was doing changed between the two, and when.
  const ma=R[a+MODE],mb=R[b+MODE]
  const changed=ma!==mb||restarted(R[a+AGE],R[b+AGE],h)
  let e=ta
  if(changed)e=R[b+AGE]<LONG-.01?clamp(tb-R[b+AGE]*1000,ta,tb):(ta+tb)/2
  const late=changed&&r>=e
  const g=late?b:a
  state(R,g,(r-R[g+T])/1000,o)
  held(R,changed?g:u<.5?a:b,o)
  // A move begins within a mode, at its own instant.
  const va=R[a+MOVE],vb=R[b+MOVE]
  const moved=va!==vb||(vb>0&&restarted(R[a+MOVEAGE],R[b+MOVEAGE],h))
  let em=vb>0?clamp(tb-R[b+MOVEAGE]*1000,ta,tb):changed?e:(ta+tb)/2
  if(changed&&em<e)em=e
  if(moved?r>=em:late)moving(R,b,(r-tb)/1000,o)
  else if(late){o.move=0;o.moveAge=0;o.wall=0}
  else moving(R,a,(r-ta)/1000,o)
  if(changed){o.clearance=R[g+ROOM];o.tension=R[g+TENSION]}
  else{
    o.clearance=R[a+ROOM]+(R[b+ROOM]-R[a+ROOM])*u
    o.tension=R[a+TENSION]+(R[b+TENSION]-R[a+TENSION])*u
  }
  // The heading turns the short way round.
  let turn=R[b+YAW]-R[a+YAW]
  turn-=2*Math.PI*Math.round(turn/(2*Math.PI))
  o.yaw=R[a+YAW]+turn*u

  // Where the velocity jumps, a straight run on the planted side and one
  // steady pull (gravity, whatever it is) on the other, meeting at the
  // instant of the change.
  if(changed&&planted(ma)!==planted(mb)){
    const before=(e-ta)/1000,after=(tb-e)/1000
    const air=planted(mb)?a:b,land=planted(mb)?b:a
    // Seconds from each sample to the instant, signed forwards in time.
    const span=air===a?before:-after,run=land===a?before:-after
    let far=0
    for(let k=0;k<3;k++){
      const pe=R[land+X+k]+R[land+VX+k]*run
      far+=(pe-R[air+X+k]-R[air+VX+k]*span)**2
    }
    // A pull this hard is no pull: something was missed, so go smoothly.
    if(far<12*12){
      const onAir=air===a?r<e:r>=e
      for(let k=0;k<3;k++){
        const pe=R[land+X+k]+R[land+VX+k]*run
        if(onAir&&Math.abs(span)>.004){
          const s=(r-R[air+T])/1000,q=s/span
          const pull=pe-R[air+X+k]-R[air+VX+k]*span
          at3[k]=R[air+X+k]+R[air+VX+k]*s+pull*q*q
          at3[3+k]=R[air+VX+k]+2*pull*q/span
        }else{
          const s=(r-R[land+T])/1000
          at3[k]=R[land+X+k]+R[land+VX+k]*s
          at3[3+k]=R[land+VX+k]
        }
      }
      o.x=at3[0];o.y=at3[1];o.z=at3[2];o.vx=at3[3];o.vy=at3[4];o.vz=at3[5]
      return true
    }
  }
  const u2=u*u,u3=u2*u
  const h00=2*u3-3*u2+1,h10=u3-2*u2+u,h01=-2*u3+3*u2,h11=u3-u2
  const d00=(6*u2-6*u)/h,d10=3*u2-4*u+1,d01=(6*u-6*u2)/h,d11=3*u2-2*u
  for(let k=0;k<3;k++){
    const p0=R[a+X+k],v0=R[a+VX+k],p1=R[b+X+k],v1=R[b+VX+k]
    at3[k]=h00*p0+h10*h*v0+h01*p1+h11*h*v1
    at3[3+k]=d00*p0+d10*v0+d01*p1+d11*v1
  }
  o.x=at3[0];o.y=at3[1];o.z=at3[2];o.vx=at3[3];o.vy=at3[4];o.vz=at3[5]
  return true
}
// Where and how fast, an axis at a time, before it is written.
const at3=new Float64Array(6)
