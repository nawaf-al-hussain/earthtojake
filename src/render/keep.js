// Buffers that are written again during play. Their arrays stay on the CPU
// after the first upload: shed (render/trickle.js) and release
// (render/release.js) leave them alone. Marking one changes nothing else,
// not its usage hint on the card.
const kept = new WeakSet()

export function keep(...buffers) {
  for (const b of buffers) if (b) kept.add(b)
  return buffers[0]
}

export const isKept = b => kept.has(b)

// Send the part of a rewritten buffer from first to last (in items) the next
// time it is drawn. A part waiting from an earlier rewrite, not yet sent
// because nothing drew the buffer since, goes with it, up to the end of what
// is drawn now: whatever is drawn past that later is written again first.
export function resend(buffer, first, last, end = last) {
  const waiting = buffer.updateRanges[0]
  if (waiting) {
    first = Math.min(first, waiting.start)
    last = Math.min(end, Math.max(last, waiting.start + waiting.count))
  }
  buffer.clearUpdateRanges()
  buffer.addUpdateRange(first, last - first)
  buffer.needsUpdate = true
}
