// A dimmer neighbourhood under the cornices. Measure the cover of the
// largest roofs in overlapping directions so turning a corner or passing
// under a narrow antenna cannot flick a light switch.
import {MathUtils} from 'three'
const {min,max,sqrt,exp}=Math
const {smoothstep}=MathUtils

// The shade's own numbers, as this city has them: how far ahead down a
// fall it looks (lead seconds of the drop, reach metres at most), the height a tower must
// stand over the body to cover it (clear, and rise a metre away), the key
// under the cornices (shade), the falling speeds a long drop's key grows
// between (slow, fast), the more that drop adds there (drop) and anywhere
// (air), and how fast its key lets go (fade). A city of taller towers
// passes its own: see the island's.
export const tones={lead:.44,reach:45,clear:24,rise:.51,shade:.31,slow:49,fast:96,drop:.52,air:.115,fade:1.43}

const SQUARE=150

export function canyon(shapes,own){
  const {lead,reach,clear,rise,shade:under,slow,fast,drop,air,fade}={...tones,...own}
  const towers=[]
  for(const s of shapes){
    if(s.tag!=='building'||s.w*s.d<180||s.h<10)continue
    const top=s.y+s.h*.5
    if(top<44)continue
    towers.push({x:s.x,z:s.z,top,r:min(39,sqrt(s.w*s.d)*.5)})
  }
  // Only towers within 150 m count: filed by square, the shade reads the
  // nine squares round the body, not the whole city, every step.
  const squares=new Map(),file=(i,j)=>i*65536+j
  for(const b of towers){
    const k=file(Math.floor(b.x/SQUARE),Math.floor(b.z/SQUARE))
    let list=squares.get(k)
    if(!list)squares.set(k,list=[])
    list.push(b)
  }
  let print=0,fall=0
  return function shade(p,velocity,dt){
    let e=0,w=0,n=0,s=0
    const ahead=min(reach,max(0,-velocity.y)*lead)
    const i0=Math.floor((p.x-150)/SQUARE),i1=Math.floor((p.x+150)/SQUARE)
    const j0=Math.floor((p.z-150)/SQUARE),j1=Math.floor((p.z+150)/SQUARE)
    for(let si=i0;si<=i1;si++)for(let sj=j0;sj<=j1;sj++){
    const near=squares.get(file(si,sj))
    if(!near)continue
    for(let i=0;i<near.length;i++){
      const b=near[i],dx=b.x-p.x,dz=b.z-p.z
      const h=b.top-p.y+ahead
      if(h<0)continue
      const d2=dx*dx+dz*dz
      if(d2>22500)continue
      const d=sqrt(4+d2)
      const a=smoothstep(h,0,clear+rise*d)*(1-smoothstep(d-b.r,26,133))
      const x=dx/d,z=dz/d
      e=max(e,a*x)
      w=max(w,-a*x)
      n=max(n,a*z)
      s=max(s,-a*z)
    }
    }
    const cover=smoothstep(e+w+n+s,.45,3.28)
    // A long drop puts the luminous signs on the key side of the figure.
    // Hold that key a moment as the line comes tight.
    const draw=smoothstep(-velocity.y,slow,fast)
    fall=dt?draw+(fall-draw)*exp(-dt*(draw<fall?fade:4.5)):draw
    // Under the cornices the evening drops toward night, and a long drop
    // between towers takes it most of the way: light and dark by turns.
    const key=cover*(under+drop*fall)+air*fall
    print=dt?key+(print-key)*exp(-dt*(key>print?4.3:3.25)):key
    return print
  }
}
