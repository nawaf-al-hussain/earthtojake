// Opening the graphics context. A browser can hand out a context that is
// already lost. On iPads and iPhones one GPU error is enough: WebKit keeps
// a shared GPU connection per power preference, and once it has failed every
// new context on it starts lost, after a reload too, until the browser is
// closed (https://bugs.webkit.org/show_bug.cgi?id=328185). A context asked
// for with the other preference has a connection of its own. Both name the
// same GPU on a phone or tablet.
//
// So a context lost at birth is asked for again, on a fresh canvas, as a
// canvas only ever has one context: with the other preference at once, then
// with each once more after a pause, in case the browser is restarting its
// GPU process. A first context that is alive takes no extra step.
//
// A context from a later try can still be of no use: iOS may turn away all
// work from a browser whose graphics have failed, and WebKit tells the page
// only when the canvas next changes size. So it does a little work first.
export const tries=[
  {power:'high-performance',wait:0},
  {power:'default',wait:0},
  {power:'high-performance',wait:1000},
  {power:'default',wait:2000}
]
// No try starts later than this: each one can itself hang for seconds.
export const limit=8000

const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms))

// Whether this canvas's context exists and is lost.
export function stillborn(canvas){
  try{return !!canvas.getContext('webgl2')?.isContextLost()}catch{return false}
}

// Whether a context does what it is asked: some work, waited for, and a new
// size, after which the browser has a moment to say that it was lost.
export async function works(canvas,sleep=pause){
  const gl=canvas.getContext('webgl2'),{width}=canvas,pixel=new Uint8Array(4)
  for(const w of [width+1,width]){
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel)
    canvas.width=w
    await sleep(50)
    if(gl.isContextLost())return false
  }
  return true
}

// A flat field (the walls' bay, house and coat) gives a face the value at
// one of its corners: the last, unless the page says the first. A card
// that takes the first has its browser move that corner for it, by writing
// the index of every such draw again and keeping the copy; on an Apple
// card, a copy for each range of an index a draw has started at
// (island/perf/runs.js, splitMode). Every face here has the same value at
// all its corners, so either corner draws the same picture, and where the
// browser lets the page choose it says the first: no index is written
// again. Returns whether it could.
export function first(gl){
  const corner=gl.getExtension('WEBGL_provoking_vertex')
  corner?.provokingVertexWEBGL(corner.FIRST_VERTEX_CONVENTION_WEBGL)
  return !!corner
}

// make(canvas,power) builds the renderer and throws when it cannot.
// replace(canvas) puts a fresh canvas in its place and returns it. Resolves
// to the renderer and the number of the try that gave it. A failure that is
// not a lost context, or the last try's, is thrown as it came.
export async function openContext(canvas,make,replace,{now=()=>performance.now(),sleep=pause,test=works}={}){
  const begun=now()
  for(let i=0;;i++){
    try{
      const renderer=make(canvas,tries[i].power)
      if(i&&!await test(canvas,sleep))throw new Error('A graphics context lost at its first work')
      return {renderer,tried:i+1}
    }catch(error){
      const next=tries[i+1]
      if(!next||!stillborn(canvas)||now()-begun+next.wait>limit)throw error
      canvas=replace(canvas)
      if(next.wait)await sleep(next.wait)
    }
  }
}
