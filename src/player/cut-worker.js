// A person's figure, cut off the page's thread (cut.js, away()).
import { cutFrom, flat, buffers } from './cut.js'
import { looks } from './people/all.js'

self.onmessage = async ({data:{id,person,model}}) => {
  try {
    const sewn = flat(await cutFrom(model,looks[person]))
    self.postMessage({id,sewn},buffers(sewn))
  } catch {
    self.postMessage({id,sewn:null})
  }
}
