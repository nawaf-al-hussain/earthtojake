// Names for those in sight, where the canvas has fewer cells than a room
// has players (a phone: crowd/index.js). A name takes a cell the first
// time its player is drawn near enough to read, and gives it up `linger`
// ms after they were last drawn so: someone who steps behind a tower and
// out again keeps theirs. `labels` is the canvas and its cells (tags.js);
// `names` the room's approved names by id.
export function sighted(labels,names,linger){
  // When each player with a cell was last drawn, by id.
  const drawn=new Map()
  return {
    // `id` is drawn this frame, near enough for a name to be read.
    shown(id,now){
      if(drawn.has(id)){drawn.set(id,now);return}
      const text=names.get(id)
      if(text&&labels.name(id,text))drawn.set(id,now)
    },
    // The room has a new name for `id`, or null for none.
    named(id,text){
      if(drawn.has(id)&&!labels.name(id,text))drawn.delete(id)
    },
    // `id` has left the room.
    gone(id){
      if(drawn.delete(id))labels.name(id,null)
    },
    // Once a frame: the cells of those long out of sight are given up.
    sweep(now){
      for(const [id,at] of drawn)if(now-at>linger){drawn.delete(id);labels.name(id,null)}
    },
    get count(){return drawn.size}
  }
}
