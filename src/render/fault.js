// An iPhone or iPad tells a page late that its graphics have failed: the
// browser marks the connection as the failed work ends, and the page hears
// of it only when a new drawing buffer is made, which a load does once its
// city is built. So after each big step of a load there the browser is made
// to look, and a loss is counted under the step that failed (vitals.js,
// steps). The load names each step as it begins, in whatever order they run.
// After the last look comes a change of the canvas's size that would have
// found the same losses: none is found that would not have been.
//
// A look: wait for the work to end, read any error (the newer browsers say
// when the card had no memory left for it), then have a drawing buffer made.
// Naming the buffer's colour space does that at the canvas's own size: its
// old buffers go first, then one new one comes, and nothing else is made
// again. The space is put back by the last look, before anything is shown.
const outOfMemory=0x0505

// gl: the context; report: {look(), memory(), begin(step)}. What a load calls as a
// step begins, which looks after the one before; or null where the browser
// has no such colour space to name.
export function looker(gl,report,pause=ms=>new Promise(resolve=>setTimeout(resolve,ms))){
  if(!gl||!('drawingBufferColorSpace' in gl))return null
  const own=gl.drawingBufferColorSpace,other=own==='display-p3'?'srgb':'display-p3'
  // A few at most: a lost context can go on naming errors.
  const errors=()=>{
    for(let k=0;k<8;k++){
      const error=gl.getError()
      if(!error)return
      if(error===outOfMemory)report.memory()
    }
  }
  // remake: what makes the new buffer instead, where the load has a change
  // of size of its own at that place; the colour space is the page's again.
  return async function step(name,remake=null){
    if(gl.isContextLost())return remake?.()
    report.look()
    gl.finish()
    errors()
    if(remake){
      gl.drawingBufferColorSpace=own
      remake()
    }else gl.drawingBufferColorSpace=gl.drawingBufferColorSpace===own?other:own
    // Answered only after the buffer is made, or refused; then a turn for
    // the event that says so.
    errors()
    await pause(0)
    report.begin(name)
  }
}

// The steps of a city sent a batch at a time (render/trickle.js), one a
// quarter: what to call with the share sent so far, once the first of them
// has begun. A batch counts for the quarter it began in.
export const quarters=['sent 25','sent 50','sent 75','sent 100']
export function byQuarter(step){
  let at=0
  return async share=>{
    const now=Math.min(3,Math.floor(share*4+1e-6))
    if(now<=at)return
    at=now
    await step(quarters[now])
  }
}
