// The first view's frame, split between work of a fixed size (vertices,
// draws, passes into targets of their own size such as shadow maps, and the
// main thread's part) and work that goes with the drawing buffer's pixels.
// Under the loading screen: a few frames at the page's own buffer, then a
// few at a small one, the same view; each frame timed from the start of its
// render to the end of a one-pixel read, which waits for the card. With
// t = fixed + pixels*k at both sizes, the fixed part is
// (small - ratio*full)/(1 - ratio). The main thread's part of the frame at
// the page's buffer (the render call, which only hands work to the card
// unless the driver makes it wait) is kept apart too: of the fixed part,
// what it leaves is the card's. Measured, never acted on.
export const probe={
  // The whole measure stays within this many milliseconds: a frame that
  // would not fit is not drawn, and the rest is left out.
  most:1500,
  // Frames timed at each size, and the small buffer's share of the pixels.
  frames:3,share:1/16,
  // It takes up to that long under the loading screen, so only this share of
  // pages does it.
  pages:1/3,
  // Of those, this share takes it where Auto ends (graphics.js, bottom), and
  // goes back to its own level before the first frame is shown.
  bottom:1/2
}

// Whether this page is one of them: phones and desktops, at random. A tablet
// is short of graphics memory as it loads, and a page back from a loss has
// just run out of it, so neither makes its targets anew for this.
export const picked=({coarse,side,lost},chance=Math.random())=>
  !lost&&(!coarse||side<600)&&chance<probe.pages

// render() draws the view into the drawing buffer; resize(w, h) sets the
// buffer; w, h: the buffer the page draws at. Returns {ms, fixed}: the frame
// at the page's buffer, and the fixed part's share of it, 0 to 1, or null
// where the small frames did not fit in probe.most; cpu: the render call's
// share of the frame at the page's buffer, 0 to 1.
export function firstView(render,gl,resize,w,h,{now=()=>performance.now(),most=probe.most,start=now()}={}){
  const pixel=new Uint8Array(4)
  const read=()=>gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel)
  const calls=[]
  const frame=()=>{const a=now();render();calls.push(now()-a);read();return now()-a}
  // Whether one more frame of about this length fits.
  const fits=ms=>now()-start+ms<=most
  const median=list=>{
    const s=[...list].sort((a,b)=>a-b),m=s.length>>1
    return s.length%2?s[m]:(s[m-1]+s[m])/2
  }
  // The page's first frame is still under way: wait for it.
  read()
  const full=[frame()]
  while(full.length<probe.frames&&fits(full.at(-1)))full.push(frame())
  const ms=median(full),cpu=ms>0?Math.min(1,median(calls)/ms):null
  const f=Math.sqrt(probe.share),sw=Math.max(16,Math.round(w*f)),sh=Math.max(16,Math.round(h*f))
  // The small frames, the first of them on new targets, take no longer.
  if(!fits(2*ms))return {ms,fixed:null,cpu}
  resize(sw,sh)
  const small=[]
  try{
    let last=frame()
    while(small.length<probe.frames&&fits(last))small.push(last=frame())
  }finally{resize(w,h)}
  if(!small.length)return {ms,fixed:null,cpu}
  const ratio=sw*sh/(Math.round(w)*Math.round(h))
  const fixed=(median(small)-ratio*ms)/(1-ratio)
  return {ms,fixed:ms>0?Math.min(1,Math.max(0,fixed/ms)):null,cpu}
}

// The measure at Auto's last level and lowest scale. level(l, scale) puts
// the page there and resize(w, h) sets the buffer; w, h: the page's buffer
// now, at full scale; was: its own {level, scale}. Whatever happens, the
// page returns to both. One frame at the bottom is drawn and waited for before the
// measure, so the new targets are not timed; all of it, the switches
// included, stays within probe.most. Returns firstView's {ms, fixed, cpu},
// or null where not even that frame fits.
export function atBottom(render,gl,resize,level,w,h,bottom,was,{now=()=>performance.now(),most=probe.most}={}){
  const start=now(),pixel=new Uint8Array(4)
  try{
    level(bottom.level,bottom.scale)
    resize(w*bottom.scale,h*bottom.scale)
    render()
    gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel)
    if(now()-start>=most/2)return null
    return firstView(render,gl,resize,w*bottom.scale,h*bottom.scale,{now,most,start})
  }finally{
    level(was.level,was.scale)
    resize(w,h)
  }
}
