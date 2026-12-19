// A typed array's bytes given back the moment nothing reads it any more.
// Left to the collector they stay, dead, for seconds: a load ends holding
// every array it has sent to the card or grown out of, beside all that took
// their place. Where the browser can move an array's store (ArrayBuffer
// transfer), moving it to nothing gives the bytes back at once; where it
// cannot, nothing changes and the collector takes them as before.
const moves = typeof ArrayBuffer.prototype.transfer === 'function'

// Whether an array is the whole of its own store: a part of a larger one
// may have neighbours that are still read, and a shared store has others.
const whole = a => ArrayBuffer.isView(a) && a.buffer instanceof ArrayBuffer && a.byteOffset === 0 && a.byteLength === a.buffer.byteLength

// Let a typed array's store go now: the array is empty from here on, and
// so is any other view of the same store, so the caller must know there is
// none that is read. Returns the bytes given back (0 where nothing was).
export function free(array) {
  if (!moves || !whole(array) || array.buffer.detached) return 0
  const bytes = array.byteLength
  array.buffer.transfer(0)
  return bytes
}

// A typed array at another length, holding what it held up to there and
// zeros past it. The old one's store is let go at once (it is empty from
// here on); where a store cannot be moved, a copy, the old one left as it is.
export function resized(array,length) {
  if (moves && whole(array) && !array.buffer.detached) return new array.constructor(array.buffer.transfer(length*array.BYTES_PER_ELEMENT))
  const out = new array.constructor(length)
  out.set(array.length > length ? array.subarray(0,length) : array)
  return out
}

// For a buffer's onUpload, where its array is the whole of a store nothing
// else holds (one made for it, or come from a worker): the buffer lets the
// array go as it reaches the card, and the bytes go back with it.
export function sent() {
  const array = this.array
  this.array = null
  free(array)
}

// A geometry every array of which is the whole of a store nothing else
// holds, as one a worker sent is: whoever builds it says so here, and
// whoever lets its arrays go later (perf/chunks.js) gives them back then.
// Said of nothing whose arrays its builder, or another geometry, reads.
const lone = new WeakSet()
export const alone = geometry => { if (geometry) lone.add(geometry); return geometry }
export const isAlone = geometry => lone.has(geometry)
