// The figure's shadow index, simplified off the page's thread (shade.js).
import { simpler } from './simplify.js'

// A job may name its own share and error (simplify.js); the shadow's does not.
self.onmessage = async ({data:{id,index,position,options}}) => {
  try {
    const out = await simpler(index,position,options)
    self.postMessage({id,index:out},[out.buffer])
  } catch {
    self.postMessage({id,index:null})
  }
}
