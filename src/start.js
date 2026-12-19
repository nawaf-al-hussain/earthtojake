// Where Auto starts. On a desktop it starts at full and sheds over the first
// seconds of play. On a phone or tablet it starts where the device will most
// likely settle, and the governor climbs from there when frames have room:
//   climb=on    (phones and tablets) the step Auto last settled on in this
//               browser, for this city and tier, or else a short measure of
//               the first view's frames under the loading screen.
//   climb=kept  that step if there is one; otherwise at full.
//   climb=off   (desktops) at full.
import {levels} from './quality.js'

export const keep={
  key:'swing-settled',
  // A level and scale held this long in play is where Auto settled.
  settle:15,
  // An older one may be from another display or another browser build.
  days:30
}

// storage: a function giving the Storage, which may throw where there is none.
function read(storage){
  try{return JSON.parse(storage().getItem(keep.key))||{}}catch{return {}}
}

// The step kept for this place (city and tier), or null.
export function kept(storage,place,now=Date.now()){
  const k=read(storage)[place]
  if(!k||!(now-k.at>=0&&now-k.at<keep.days*864e5))return null
  if(!(k.level>=0&&k.level<levels.length&&k.scale>0&&k.scale<=1&&k.effort>=0))return null
  return {level:k.level,scale:k.scale,effort:k.effort}
}

export function store(storage,place,{level,scale,effort},now=Date.now()){
  try{
    const all=read(storage)
    all[place]={level,scale:Math.round(scale*1000)/1000,effort,at:now}
    storage().setItem(keep.key,JSON.stringify(all))
  }catch{/* Storage unavailable. */}
}

// What each level costs the card, against full, at the same pixels: fewer
// samples, plainer shadows, a smaller light-shaft buffer.
export const cost=[1,.88,.75,.65]

// The step to start from, given one frame of the first view at full scale
// (the card's milliseconds, and the main thread's to send it) and the
// quality's current level: down the governor's own ladder (the scale to a
// level's floor, then the next level) to the first step whose frame fits
// the goal, or the last step allowed. The first view, from the summit, is
// lighter than the streets: margin leaves room for them. last: the lowest
// level to start on; floorOf: each level's lowest scale.
export function startFrom(gpuMs,{cpuMs=0,level,last,floorOf,goal=50,margin=.8}){
  const target=Math.max(1,1000/goal*margin-cpuMs)
  let scale=1
  for(let l=level;l<=last;l++){
    const need=Math.sqrt(target/(gpuMs*cost[l]/cost[level]))
    if(need>=floorOf(l)||l===last)return {level:l,scale:Math.max(floorOf(l),Math.min(scale,need))}
    scale=floorOf(l)
  }
  return {level,scale:1}
}
