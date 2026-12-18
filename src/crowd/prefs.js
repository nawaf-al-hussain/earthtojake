// The fork's multiplayer preferences (crowd/prefs.js), kept in this browser:
// how everyone else shows and plays with the player. The defaults are the
// fork's own, as its city played before the upstream code arrived: everyone
// fully shown however close they stand, solid to bump into, and every line
// drawn as the player's own is. Turning one off gives the upstream room's
// behaviour instead: those near fade out, no one is solid, and the lines
// fall back to the room's cheaper strokes. Pure: no DOM, no page — `storage`
// stands in for localStorage, so this can be tested without one.

const KEY='swing-mp-prefs'

export const MP_DEFAULTS={near:true,solid:true,webs:true}

// The names the panel shows each pref by (crowd/card.js).
export const MP_LABELS={
  near:{label:'Fully shown up close',hint:'No one fades out next to you'},
  solid:{label:'Solid to bump into',hint:'Walk into someone and you are pushed out'},
  webs:{label:'Real webs on everyone',hint:'Everyone’s line drawn as the player’s own'}
}

function make(keep){
  const held={...MP_DEFAULTS}
  try{
    const saved=JSON.parse(keep?.getItem(KEY)??'')
    if(saved&&typeof saved==='object')
      for(const k of Object.keys(MP_DEFAULTS))if(typeof saved[k]==='boolean')held[k]=saved[k]
  }catch{/* Nothing kept, or something unreadable: the defaults stand. */}
  const listeners=new Set()
  return {
    get near(){return held.near},
    get solid(){return held.solid},
    get webs(){return held.webs},
    all:()=>({...held}),
    // Flips a switch, keeps it, and tells whoever watches. Nothing for a
    // name that is not one, or a value it already holds.
    set(name,on){
      if(typeof held[name]!=='boolean'||held[name]===!!on)return
      held[name]=!!on
      try{keep?.setItem(KEY,JSON.stringify(held))}catch{/* This browser keeps nothing: the choice stands for the page. */}
      for(const listener of listeners)listener(name,held[name])
    },
    on(listener){listeners.add(listener);return()=>listeners.delete(listener)}
  }
}

// One instance for the page: the panel and the crowd read and write the same
// switches. Given a `storage`, a fresh one is made of it, as the tests ask.
let one=null
export function prefs(storage=null){
  return storage?make(storage):(one??=make(globalThis.localStorage))
}
