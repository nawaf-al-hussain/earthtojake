import test from 'node:test'
import assert from 'node:assert/strict'
import {MathUtils} from 'three'
import {canyon,tones} from '../src/render/canyon.js'

// The shade as it was: every tower of the city read at every step.
function everyTower(shapes,own) {
  const {lead,reach,clear,rise,shade:under,slow,fast,drop,air,fade}={...tones,...own}
  const {min,max,sqrt,exp}=Math,{smoothstep}=MathUtils
  const towers=[]
  for (const s of shapes) {
    if (s.tag!=='building' || s.w*s.d<180 || s.h<10) continue
    const top=s.y+s.h*.5
    if (top<44) continue
    towers.push({x:s.x,z:s.z,top,r:min(39,sqrt(s.w*s.d)*.5)})
  }
  let print=0,fall=0
  return (p,velocity,dt)=>{
    let e=0,w=0,n=0,s=0
    const ahead=min(reach,max(0,-velocity.y)*lead)
    for (const b of towers) {
      const dx=b.x-p.x,dz=b.z-p.z,h=b.top-p.y+ahead
      if (h<0) continue
      const d2=dx*dx+dz*dz
      if (d2>22500) continue
      const d=sqrt(4+d2)
      const a=smoothstep(h,0,clear+rise*d)*(1-smoothstep(d-b.r,26,133))
      const x=dx/d,z=dz/d
      e=max(e,a*x); w=max(w,-a*x); n=max(n,a*z); s=max(s,-a*z)
    }
    const cover=smoothstep(e+w+n+s,.45,3.28)
    const draw=smoothstep(-velocity.y,slow,fast)
    fall=dt?draw+(fall-draw)*exp(-dt*(draw<fall?fade:4.5)):draw
    const key=cover*(under+drop*fall)+air*fall
    print=dt?key+(print-key)*exp(-dt*(key>print?4.3:3.25)):key
    return print
  }
}

// A seeded city of towers, some on the squares' edges, and a long fall
// and run through it: the shade reads only the towers near the body and
// gives the very same numbers, step by step.
test('the canyon shade reads the near squares only, to the same numbers', () => {
  let seed=7
  const r=()=>(seed=(seed*16807)%2147483647)/2147483647
  const shapes=[]
  for (let k=0;k<4000;k++) {
    const edge=k%10===0
    const x=edge?150*Math.round(r()*40-20):r()*6000-3000, z=edge?150*Math.round(r()*40-20)+150*r():r()*6000-3000
    const h=5+r()*400
    shapes.push({tag:k%17?'building':'trim',x,z,w:5+r()*40,d:5+r()*40,h,y:-19.2+h/2})
  }
  for (const own of [undefined,{lead:1.6,reach:160,clear:16,rise:.35,slow:30,fast:80,drop:.34,air:.3,fade:.12}]) {
    const before=everyTower(shapes,own), after=canyon(shapes,own)
    const p={x:0,y:500,z:0}, v={x:0,y:0,z:0}
    for (let k=0;k<3000;k++) {
      const t=k/60
      v.y=k<600?-Math.min(90,k/4):Math.sin(t)*20
      v.x=k<600?10:45*Math.cos(t/7); v.z=k<600?-8:45*Math.sin(t/5)
      p.x+=v.x/60; p.y=Math.max(-10,p.y+v.y/60); p.z+=v.z/60
      if (k%500===250) { p.x=150*Math.round(p.x/150); p.z=150*Math.round(p.z/150)-150 }
      assert.equal(after(p,v,k?1/60:0),before(p,v,k?1/60:0))
    }
  }
})
