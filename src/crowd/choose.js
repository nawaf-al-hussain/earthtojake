// Which others are drawn as the game's own character this frame, rather
// than as light figures. Pure, for the tests: given the others in view,
// nearest first, each as {d, a, full, ready} (distance in metres, how far
// faded in, 0-1, whether it was full last frame, whether its person's
// model is ready), it returns the places in that list to draw full, in
// order. Only the first `count` of the list are read. The places are
// written into `into`, which is returned, so a frame need not make a list.
//
// The nearest `most` win, within `reach` metres and fully faded in. One
// already full keeps its place while it stays within `slack` places of the
// cut and `stretch` times the reach, so two others at about the same
// distance do not swap back and forth. At most `enter` who were not full
// become full in one call; the others wait for a later frame.
const byPlace=(a,b)=>a-b
export function choose(list,most,reach,{count=list.length,slack=2,stretch=1.15,shown=.9,enter=Infinity,into=[]}={}){
  const chosen=into
  chosen.length=0
  if(most<=0||reach<=0)return chosen
  let rank=0
  // First those already full that may stay.
  for(let i=0;i<count&&chosen.length<most;i++){
    const o=list[i]
    if(!o.ready||o.a<shown*.6)continue
    const within=o.d<reach*(o.full?stretch:1)
    if(o.full&&within&&rank<most+slack)chosen.push(i)
    if(within)rank++
  }
  // Then the nearest of the rest, while there is room.
  let entered=0
  for(let i=0;i<count&&chosen.length<most;i++){
    const o=list[i]
    if(!o.ready||o.a<shown||o.d>=reach||chosen.includes(i))continue
    if(!o.full){
      if(entered>=enter)continue
      entered++
    }
    chosen.push(i)
  }
  return chosen.sort(byPlace)
}
