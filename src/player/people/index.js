// Who can play. Rook is built in, from the scene pack. Each other person is
// a module and a model of their own (see scripts/person.py), fetched only
// when chosen, so the game loads no more for Rook than before. `picture` is
// their portrait, painted by the game itself (head and shoulders, in their
// own outfit), for the Character panel and its menu entry. `outfit` is the
// one they wear until the player picks another.
export const people = [
  {id:'rook', picture:new URL('../../../art/people/rook.webp',import.meta.url).href, name:'Rook', outfit:'tide'},
  {id:'tam', picture:new URL('../../../art/people/tam.webp',import.meta.url).href, name:'Tam', outfit:'tide', look:()=>import('./tam.js').then(m=>m.look)},
  {id:'nia', picture:new URL('../../../art/people/nia.webp',import.meta.url).href, name:'Nia', outfit:'chalk', look:()=>import('./nia.js').then(m=>m.look)},
  {id:'kai', picture:new URL('../../../art/people/kai.webp',import.meta.url).href, name:'Kai', outfit:'moss', look:()=>import('./kai.js').then(m=>m.look)},
  // The native spider characters (docs/NATIVE-MODELS.md): their whole body
  // is their pack, so like Rook they carry no look module of their own, and
<<<<<<< HEAD
  // no painted portrait yet — the panel shows their name alone. `native`
  // marks the pack-borne body: no look to fetch, nothing for the cutter.
  {id:'gwen', name:'Spider-Gwen', outfit:'tide', native:true},
  {id:'miles', name:'Miles Morales', outfit:'tide', native:true},
=======
  // no painted portrait yet — the panel shows their name alone.
  {id:'gwen', name:'Spider-Gwen', outfit:'tide'},
  {id:'miles', name:'Miles Morales', outfit:'tide'},
  {id:'miles-fn', name:'Miles (Fortnite)', outfit:'tide'},
>>>>>>> fe06dee (miles-fn — the Fortnite Miles plays: native-from-gltf unposes an A-pose source onto the standard tree, specGloss atlas, roster entry, pipeline-wired; probes + testing record)
]
export const rook = people[0]
export const person = id => people.find(p => p.id === id)
