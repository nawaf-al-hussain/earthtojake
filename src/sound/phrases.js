// The score in phrases. Decoded whole, the song is eighty megabytes of
// samples held for the visit; as sixteen files, a phrase each, a browser
// decodes one a little before its turn and holds two at a time.
import { song, phrase, guard, lengths } from './scene.js'

export const count = Math.round(song/phrase)

// A file holds its phrase and, in the guard bands, the end of the phrase
// before and the start of the one after, the song's two ends meeting. Over
// the tenth of a second around each cut one file fades out as the other fades
// in, and the two add up to the song. A browser that sets one of them a sample
// early or late is not heard; with a hard cut that sample would tick.
// t: seconds from the phrase's first beat.
const clamp = x => Math.min(1,Math.max(0,x))
export const level = t => clamp(.5+t/guard)*clamp(.5+(phrase-t)/guard)

// The first of the two phrases held while the score stands at `at` seconds,
// counted from the song's first bar on through every repeat: the one sounding.
// The second is the one after it, already set on the audio clock a phrase
// ahead. The one before has ended, guard band and all. A phrase's file is its
// number's remainder by `count`.
export const held = at => Math.floor((at-guard)/phrase)
export const file = n => (n%count+count)%count

// A start this far off always reaches the audio thread before it is due.
const ahead = .05

// Where phrase n goes on the audio clock: when to start its file, and how far
// into the file if that moment has gone (the music starts anywhere in the
// song, and a decoder can be late). Nothing, once the phrase is over.
// zero: the sample frame of the song's first bar. rate: frames a second.
// Starts fall on whole frames. Between two, a browser interpolates every
// sample of the phrase, which dulls it.
export function entry(n,zero,now,rate) {
  const first = zero+Math.round((n*phrase-guard)*rate)
  const frame = Math.max(first,Math.ceil((now+ahead)*rate))
  const skip = (frame-first)/rate
  return skip<lengths.music-guard/2 ? {when:frame/rate,skip} : null
}
