// How this player sees the others, kept from visit to visit: whether their
// bodies are solid to the player, and whether they thin away up close.
//
// Both are the fork's oldest quarrel with the room it joined. The fork's
// own crowd drew the others as solid ghosts — walk into one and it holds
// its ground, and the player is pushed out. The room's own way is gentler:
// the others are light figures, and a light figure thins to a screen of
// dots as the camera or the player draws near, so no one blends into the
// player at arm's length. Both ways have their fans, so both stay: these
// two say which is drawn, and the Multiplayer panel flips them while
// playing. The defaults bring back the fork's own way — solid, and
// standing where they are.
//
// The crowd reads this object every frame and the panel writes it at once,
// so a change lands the moment it is asked for: nothing is built again, no
// page is reloaded.
const KEY='swing-mp-others'

export const views={solid:true,ghost:false}

// Reads what was kept, keeping whatever is whole and ignoring the rest: a
// page that never saved (or a hand-edited store) gets the defaults.
export function load(){
  try{
    const v=JSON.parse(localStorage.getItem(KEY))
    if(v&&typeof v==='object'){
      if(typeof v.solid==='boolean')views.solid=v.solid
      if(typeof v.ghost==='boolean')views.ghost=v.ghost
    }
  }catch{/* No store, or none that parses: the defaults stand. */}
  return views
}

// Keeps the two as they are now, for the next visit.
export function save(){
  try{localStorage.setItem(KEY,JSON.stringify({solid:!!views.solid,ghost:!!views.ghost}))}catch{/* Private modes, a full store: the page keeps them anyway. */}
  return views
}

load()
