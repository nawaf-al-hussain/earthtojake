// When the others may begin on a phone or a low-memory device: not while
// the city is still coming in. Such a device has little memory to spare
// and is at its busiest in its first seconds of play, with tiles and
// layers still arriving and the frame's size still finding its level. So
// the crowd waits there until the game has been drawn for a while, and
// then for a quiet stretch: nothing of the city on its way in, and every
// frame on time. Someone who never stops crossing the city has something
// arriving most of the time, so after long enough the frames alone decide.
export const calm={
  // Play drawn before anything else is asked, in ms: the first seconds,
  // when the frame's size is still finding its level.
  least:8000,
  // The quiet stretch, in ms.
  quiet:3000,
  // A frame later than this is not on time, in ms: under twenty a second.
  slow:50,
  // A gap this long is a pause, or the page out of sight: no play, and
  // the stretch begins again.
  away:250,
  // Play after which what is arriving no longer counts, in ms.
  late:20000
}

// Fed each drawn frame: the time in ms, and whether any of the city is
// still arriving. `ready` says whether the others may begin, and stays
// true once it is.
export function settled(limits=calm){
  let last=0,played=0,since=0,open=false
  return {
    get ready(){return open},
    get played(){return played},
    frame(now,arriving=false){
      if(open)return true
      const gap=last?now-last:0
      last=now
      if(!gap||gap>=limits.away){since=now;return false}
      played+=gap
      if(gap>limits.slow||(arriving&&played<limits.late))since=now
      open=played>=limits.least&&now-since>=limits.quiet
      return open
    }
  }
}
