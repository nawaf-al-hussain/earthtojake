import * as T from 'three'

// Other players' names, all in one draw: a small label over each head,
// facing the camera at a fixed size on screen, and fading out as the player
// gets small in the distance.
//
// Every name in the room is painted once, when it arrives, into its own
// cell of one canvas, and the canvas is sent to the GPU again only then,
// and no more than a few times a second however many arrive. Showing a
// name is a row in a buffer: nothing is made, painted, sent or compiled
// when a label first appears.
//
// The canvas keeps two things apart, as red and green: the letters' dark
// edge and the letters. The shader gives them the ink and paper of the
// game's own strokes.
//
// Someone who has paused has a mark over their name, or where it would
// be: two bars as tall as its capitals, in the same ink and paper, drawn
// by the shader rather than painted, so it needs no cell.

// One name's cell, in canvas pixels, and the letters' size in it.
export const CELL_W=128, CELL_H=25, FONT=16
// The page's own text face, in the weight the page loads.
const FACE=`500 ${FONT}px Barlow,sans-serif`
// Cells across and down. As many names as the page ever holds players.
export const COLS=8, ROWS=40, HOLD=COLS*ROWS
// The canvas for so many cells, in pixels: a power of two each way.
const fitted=pixels=>2**Math.ceil(Math.log2(pixels))
export const sized=(cols=COLS,rows=ROWS)=>[fitted(cols*CELL_W),fitted(rows*CELL_H)]
// A label's letters on screen, in CSS pixels: far off, and close by.
const SMALL=10, LARGE=12.5
// The gap between a head and its label, in CSS pixels.
const LIFT=3
// The pause mark's width, and how far it is lifted over a name, in a
// cell's pixels.
export const MARK_W=20, OVER=16
// The least time between two sendings of the canvas, in ms: names that
// arrive together go together, and a busy room is not a canvas a frame.
export const EVERY=400

const smooth=(a,b,x)=>{const t=Math.min(1,Math.max(0,(x-a)/(b-a)));return t*t*(3-2*t)}
// How strongly a label shows over a player `tall` pixels high on screen:
// not at all under 7, whole from 14. Names are for the people around, and a
// far crowd is not a wall of text.
export const fade=tall=>smooth(7,14,tall)
// The label's scale from its cell: a little larger for someone near.
export const scale=tall=>(SMALL+(LARGE-SMALL)*smooth(14,90,tall))/FONT

const vertexShader=(wide,high)=>/*glsl*/`
uniform vec4 viewport;
uniform float ratio;     // drawn pixels to one CSS pixel
attribute vec3 spot;     // the top of their head
attribute vec4 cell;     // the name's corner in the canvas, fade, scale;
                         // for a pause mark, -1 and its lift instead
varying vec2 vAt;
varying float vFade;
varying float vMark;
void main(){
  vec4 p=projectionMatrix*viewMatrix*vec4(spot,1.);
  float mark=step(cell.x,-.5);
  vec2 size=vec2(mix(${CELL_W}.,${MARK_W}.,mark),${CELL_H}.);
  vec2 px=(position.xy*size+vec2(0.,mark*cell.y))*cell.w+vec2(0.,${LIFT}.);
  gl_Position=p;
  gl_Position.xy+=px*ratio*2.*p.w/viewport.zw;
  // A name's place in the canvas; a mark's, in its own pixels as a cell's
  // are laid out, from the top.
  vAt=mix(cell.xy+vec2(position.x+.5,position.y)*vec2(${CELL_W/wide},${CELL_H/high}),
    vec2(position.x*size.x,(1.-position.y)*size.y),mark);
  vFade=cell.z;
  vMark=mark;
}`
const fragmentShader=/*glsl*/`
uniform sampler2D atlas;
varying vec2 vAt;
varying float vFade;
varying float vMark;
// The pause mark at q: its edge and its bars, as the canvas has a name's.
// Two bars from a capital's top to the line the letters stand on (y 7 to
// 18), with the letters' edge of two and a half pixels around them.
vec2 mark(vec2 q){
  q=vec2(abs(q.x)-3.2,q.y-12.5);
  vec2 d=abs(q)-vec2(1.3,5.1);
  float r=length(max(d,0.))+min(max(d.x,d.y),0.)-.4;
  return vec2(1.-smoothstep(1.9,3.1,r),1.-smoothstep(-.6,.6,r));
}
void main(){
  vec4 t=texture2D(atlas,vAt);
  if(vMark>.5)t.rg=mark(vAt);
  float cover=max(t.r,t.g);
  float a=cover*vFade;
  if(a<.01)discard;
  gl_FragColor=vec4(mix(vec3(.105,.065,.218),vec3(1.,.93,.81),t.g/max(cover,.001)),a);
}`

// `most`: labels drawn at once. `canvas`: where the names are painted.
// `fonts`: the page's fonts, asked for the face. `cols` and `rows`: the
// cells the canvas has, for a page that holds fewer names at once and
// wants a smaller canvas. The mesh is the caller's to add to the scene.
export function tags(ctx,most=50,canvas=document.createElement('canvas'),fonts=globalThis.document?.fonts,{cols=COLS,rows=ROWS}={}){
  const hold=cols*rows,[wide,high]=sized(cols,rows)
  canvas.width=wide;canvas.height=high
  const pen=canvas.getContext('2d')
  pen.fillStyle='#000'
  pen.fillRect(0,0,wide,high)
  pen.font=FACE
  pen.textAlign='center'
  pen.textBaseline='alphabetic'
  pen.lineJoin='round'
  // The dark edge, a pixel and a half of the screen around small letters:
  // enough to read a pale name against a bright sky or a lit wall.
  pen.lineWidth=5
  const atlas=new T.CanvasTexture(canvas)
  atlas.colorSpace=T.NoColorSpace
  atlas.generateMipmaps=false
  atlas.minFilter=atlas.magFilter=T.LinearFilter
  // On the GPU from the start, not when the first label is drawn.
  ctx?.renderer?.initTexture?.(atlas)

  const geometry=new T.InstancedBufferGeometry()
  geometry.setAttribute('position',new T.BufferAttribute(new Float32Array([-.5,0,0,.5,0,0,-.5,1,0,.5,1,0]),3))
  geometry.setIndex([0,1,2,2,1,3])
  const stride=7
  // A row for each name, and one for each pause mark.
  const data=new Float32Array(2*most*stride)
  const buffer=new T.InstancedInterleavedBuffer(data,stride).setUsage(T.DynamicDrawUsage)
  geometry.setAttribute('spot',new T.InterleavedBufferAttribute(buffer,3,0))
  geometry.setAttribute('cell',new T.InterleavedBufferAttribute(buffer,4,3))
  geometry.instanceCount=0
  const viewport=new T.Vector4(),ratio={value:1}
  const material=new T.ShaderMaterial({name:'Crowd names',vertexShader:vertexShader(wide,high),fragmentShader,
    uniforms:{viewport:{value:viewport},ratio,atlas:{value:atlas}},
    transparent:true,depthTest:true,depthWrite:false})
  const mesh=new T.Mesh(geometry,material)
  mesh.name='Crowd names'
  mesh.frustumCulled=false
  mesh.visible=false
  mesh.renderOrder=13
  mesh.onBeforeRender=renderer=>{
    renderer.getCurrentViewport(viewport)
    ratio.value=viewport.w/Math.max(1,innerHeight)
  }

  // Whose name is in which cell, the text each cell holds, and the cells
  // no one has: the last one given up is the first taken again.
  const cells=new Map(),texts=new Array(hold).fill(''),spare=[]
  for(let i=hold-1;i>=0;i--)spare.push(i)
  // Cells painted with a new name since the canvas was last sent: on the
  // GPU they still hold what was there before, so they are not drawn yet.
  const waiting=new Uint8Array(hold)
  let dirty=false,sent=-Infinity

  function paint(cell,text,fresh=true){
    const x=cell%cols*CELL_W,y=Math.floor(cell/cols)*CELL_H
    pen.globalCompositeOperation='source-over'
    pen.fillStyle='#000'
    pen.fillRect(x,y,CELL_W,CELL_H)
    // The edge in red and the letters in green, each on its own.
    pen.globalCompositeOperation='lighter'
    pen.strokeStyle='#f00'
    pen.strokeText(text,x+CELL_W/2,y+18,CELL_W-8)
    pen.fillStyle='#0f0'
    pen.fillText(text,x+CELL_W/2,y+18,CELL_W-8)
    texts[cell]=text
    if(fresh)waiting[cell]=1
    dirty=true
  }

  // A name painted before the face had loaded is in the browser's own
  // sans-serif: once it has, those are painted again, once, and shown as
  // they were until the canvas is sent.
  if(fonts?.load)Promise.resolve(fonts.load(FACE)).then(()=>{
    for(const cell of cells.values())paint(cell,texts[cell],false)
  },()=>{})

  let n=0,names=0
  function row(x,y,z,u,v,shown,size){
    const j=n++*stride
    data[j]=x;data[j+1]=y;data[j+2]=z
    data[j+3]=u;data[j+4]=v;data[j+5]=shown;data[j+6]=size
  }
  return {mesh,data,stride,
    // The name `id` shows from now on, or null for none. Says whether it
    // has a label: with every cell taken, a new name has none.
    name(id,text){
      let cell=cells.get(id)
      if(!text){
        if(cell!==undefined){cells.delete(id);spare.push(cell)}
        return false
      }
      if(cell===undefined){
        if(!spare.length)return false
        cell=spare.pop()
        cells.set(id,cell)
      }
      if(texts[cell]!==text)paint(cell,text)
      return true
    },
    // The cell `id`'s name is in, or -1.
    cell(id){return cells.get(id)??-1},
    // One frame's labels: begin, put each, flush. Every frame, with or
    // without labels: flush is also what sends new names to the GPU.
    begin(){n=names=0},
    // A label over the head at x,y,z of a player `tall` pixels high on
    // screen, as strong as the player is drawn (`alpha`, 0 to 1). Says
    // whether one is drawn: not for a player without a name or whose name
    // is not on the GPU yet, one too small to read or not showing, or past
    // the most drawn at once. One who has `paused` has the pause mark over
    // their name, or alone where a name would be, as strong.
    put(id,x,y,z,tall,alpha=1,paused=false){
      const cell=cells.get(id)
      const shown=fade(tall)*Math.min(1,Math.max(0,alpha))
      if(shown<=0)return false
      const named=cell!==undefined&&!waiting[cell]&&names<most
      if(named){
        names++
        row(x,y,z,cell%cols*CELL_W/wide,1-(Math.floor(cell/cols)+1)*CELL_H/high,shown,scale(tall))
      }
      if(!paused||n>=2*most)return named
      row(x,y,z,-1,named?OVER:0,shown,scale(tall))
      return true
    },
    flush(now=performance.now()){
      // The names painted since the canvas was last sent go with it now,
      // here and not as the first of them is drawn, and show from the
      // frame after.
      if(dirty&&now-sent>=EVERY){
        dirty=false
        sent=now
        waiting.fill(0)
        atlas.needsUpdate=true
        ctx?.renderer?.initTexture?.(atlas)
      }
      geometry.instanceCount=n
      mesh.visible=n>0
      if(!n)return
      buffer.clearUpdateRanges()
      buffer.addUpdateRange(0,n*stride)
      buffer.needsUpdate=true
    },
    get count(){return n},
    // How many names it holds at once.
    hold,
    dispose(){geometry.dispose();material.dispose();atlas.dispose()}}
}
