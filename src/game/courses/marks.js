// What the maker draws in the city: every orb at its true size, as the race
// draws its checkpoints (routes/spheres.js), the start in gold and the
// finish in green; the next one where Place would put it, gold for the
// start, white for an orb, red where it cannot go. The start is not drawn
// while the figure is inside it, as in a race. Over the picture, the orbs'
// numbers and the order as a line from the start through every orb, drawn
// in 2D (overlay below).
import * as T from 'three'
import { shell } from '../routes/spheres.js'
import { RADIUS, MOST } from './code.js'
import { startOrb, colour, gold } from './start.js'

const tints = {
  gold,
  aim:{deep:[.32,.32,.42],hot:[.95,1,1.12],core:[1.35,1.35,1.42]},
  wrong:{deep:[.55,.04,.08],hot:[1.25,.28,.26],core:[1.45,.75,.72]}
}

export function marks(ctx) {
  const orbs = [], ghost = shell(ctx), start = startOrb(ctx)
  ghost.mesh.name = 'Course aim'
  const ring = p => ({x:p.x,y:p.y,z:p.z,r:RADIUS})
  const orb = i => orbs[i] ??= shell(ctx)
  let shown = -1

  // `view`: {orbs, start, next, body}. `next`: where Place would put the
  // start or the next orb, {kind:'start'|'orb', point, ok, soon}, or none.
  // `body`: the figure's feet; the orbs leave a hole for it as the race's do.
  function draw(view) {
    const {next,body} = view
    const n = view.orbs.length
    for (let i = 0; i < Math.max(n,shown); i++) {
      if (i >= n) { orbs[i].mesh.visible = false; continue }
      orb(i).show(ring(view.orbs[i]),1,.8,0,i === n-1)
    }
    shown = n
    start.show(view.start,body)
    // A shell takes the race's colours as it is shown: its own go on after.
    // None while the last one placed is still too near for another.
    const aimed = next && !next.soon
    ghost.show(aimed ? ring(next.point) : null,1,next?.ok ? .7 : .55)
    if (aimed) colour(ghost,tints[!next.ok ? 'wrong' : next.kind === 'start' ? 'gold' : 'aim'])
    for (const s of [...orbs.slice(0,n),ghost]) s.uniforms.body.value.copy(body).y += 1
  }
  function hide() {
    for (const o of [...orbs,ghost,start]) o.mesh.visible = false
    shown = 0
  }
  return {draw,hide,most:MOST}
}

// The orbs' numbers and the order, over the picture: a line from the start
// through every orb, an arrow on each leg, and on each orb its number. A
// leg behind the eye is cut where it passes it, so no line flips across.
// Drawn again only when the eye or what it shows has changed.
export function overlay(host) {
  const canvas = document.createElement('canvas')
  canvas.className = 'lines'
  const labels = document.createElement('div')
  labels.className = 'labels'
  host.append(canvas,labels)
  const pen = canvas.getContext('2d')
  const tags = []
  const a = new T.Vector3(), b = new T.Vector3(), c = new T.Vector3()
  const seen = new T.Matrix4()
  let width = 0, height = 0, scale = 1, last = ''

  function tag(i) {
    if (!tags[i]) {
      const el = document.createElement('b')
      labels.append(el)
      tags[i] = {el,text:'',cls:'',at:'',shown:true}
    }
    return tags[i]
  }
  function set(t,text,cls,x,y,size) {
    if (t.text !== text) t.el.textContent = t.text = text
    if (t.cls !== cls) t.el.className = t.cls = cls
    if (!t.shown) { t.el.hidden = false; t.shown = true }
    const at = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) translate(-50%,-50%) scale(${size.toFixed(2)})`
    if (t.at !== at) t.el.style.transform = t.at = at
  }
  function off(t) { if (t?.shown) { t.el.hidden = true; t.shown = false } }

  // A point in the camera's space to the screen, or null behind the eye.
  const near = .5
  let cam
  function screen(v) {
    if (v.z > -near) return null
    const p = c.copy(v).applyMatrix4(cam.projectionMatrix)
    return [(p.x*.5+.5)*width,(.5-p.y*.5)*height]
  }
  function leg(from,to,dash,colour) {
    a.copy(from).applyMatrix4(cam.matrixWorldInverse)
    b.copy(to).applyMatrix4(cam.matrixWorldInverse)
    if (a.z > -near && b.z > -near) return
    // Cut the leg at the eye's near plane.
    if (a.z > -near) a.lerp(b,(a.z+near)/(a.z-b.z))
    else if (b.z > -near) b.lerp(a,(b.z+near)/(b.z-a.z))
    const p = screen(a), q = screen(b)
    if (!p || !q) return
    pen.setLineDash(dash ? [7*scale,7*scale] : [])
    for (const [w,col] of [[5.5*scale,'#161328c0'],[2.5*scale,colour]]) {
      pen.lineWidth = w
      pen.strokeStyle = col
      pen.beginPath()
      pen.moveTo(...p)
      pen.lineTo(...q)
      pen.stroke()
    }
    // An arrow half way, pointing on.
    const mx = (p[0]+q[0])/2, my = (p[1]+q[1])/2, len = Math.hypot(q[0]-p[0],q[1]-p[1])
    if (len < 50*scale) return
    const ux = (q[0]-p[0])/len, uy = (q[1]-p[1])/len, s = 8*scale
    pen.setLineDash([])
    pen.beginPath()
    pen.moveTo(mx+ux*s,my+uy*s)
    pen.lineTo(mx-ux*s-uy*s*.8,my-uy*s+ux*s*.8)
    pen.lineTo(mx-ux*s+uy*s*.8,my-uy*s-ux*s*.8)
    pen.closePath()
    pen.fillStyle = colour
    pen.strokeStyle = '#161328c0'
    pen.lineWidth = 2*scale
    pen.stroke()
    pen.fill()
  }

  // `view` as for the marks.
  function draw(camera,view) {
    cam = camera
    const dpr = Math.min(2,devicePixelRatio || 1)
    const w = innerWidth, h = innerHeight
    const sized = w !== width || h !== height || canvas.width !== Math.round(w*dpr)
    if (sized) {
      width = w; height = h
      canvas.width = Math.round(w*dpr)
      canvas.height = Math.round(h*dpr)
    }
    camera.updateMatrixWorld()
    const {orbs,start,next} = view
    // Nothing moved and nothing changed: the picture over it stands.
    const key = orbs.length+'|'+(start ? start.x+','+start.y+','+start.z : '')+'|'+
      (next ? next.kind+next.ok+next.soon+next.point.x.toFixed(2)+','+next.point.y.toFixed(2)+','+next.point.z.toFixed(2) : '')
    if (!sized && key === last && seen.equals(camera.matrixWorld)) return
    last = key
    seen.copy(camera.matrixWorld)
    scale = w < 500 ? .85 : 1
    pen.setTransform(dpr,0,0,dpr,0,0)
    pen.clearRect(0,0,w,h)
    // The way: the start, then each orb, then where the next would go. The
    // legs placed are whole; the one to the next is dashed, as it is not
    // there yet.
    const points = start ? [start,...orbs] : []
    for (let i = 1; i < points.length; i++) leg(points[i-1],points[i],false,'#ffedcf')
    if (next?.kind === 'orb' && points.length) leg(points.at(-1),next.point,true,next.ok || next.soon ? '#bff7ee' : '#ff8f7c')
    // The numbers, larger near to, each on its orb.
    const show = (t,p,text,cls) => {
      a.copy(p).applyMatrix4(camera.matrixWorldInverse)
      const s = screen(a)
      if (!s || s[0] < -40 || s[0] > w+40 || s[1] < -40 || s[1] > h+40) return off(t)
      const far = Math.max(1,-a.z)
      set(t,text,cls,s[0],s[1],Math.max(.7,Math.min(1.15,1.2-far/900)))
    }
    const top = p => b.set(p.x,p.y+RADIUS,p.z)
    for (let i = 0; i < Math.max(orbs.length,tags.length-2); i++) {
      if (i >= orbs.length) { off(tags[i+2]); continue }
      show(tag(i+2),orbs[i],String(i+1),i === orbs.length-1 ? 'end' : '')
    }
    if (start) show(tag(0),top(start),'Start','start')
    else off(tags[0])
    // What Place would set goes over the figure's head, as it is inside it.
    if (next && !next.soon) show(tag(1),b.set(next.point.x,next.point.y+2,next.point.z),next.kind === 'start' ? 'Players start here' : String(orbs.length+1),
      (next.kind === 'start' ? 'start ghost' : 'ghost')+(next.ok ? '' : ' wrong'))
    else off(tags[1])
  }
  function clear() {
    pen.clearRect(0,0,canvas.width,canvas.height)
    for (const t of tags) off(t)
    last = ''
  }
  return {draw,clear}
}
